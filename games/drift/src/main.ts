import {
  ACESFilmicToneMapping,
  Matrix4,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

import { Soundscape } from "./audio/soundscape.ts";
import { devPlacement } from "./dev-placement.ts";
import { courseTo, nextWanderTarget } from "./flight/autopilot.ts";
import { obstacleOf, offsetOf, viewingDistance } from "./flight/reach.ts";
import {
  clampSpeedForRegime,
  CRUISE_DEFAULT,
  type ManualRegime,
  nextManualRegime,
  ORBITAL_DEFAULT,
  ORBITAL_MIN,
  regimeForSpeed,
  stepThrottle,
  type TravelRegime,
} from "./flight/regimes.ts";
import { moveShip, type Ship } from "./flight/ship.ts";
import { stepSteering, ZERO_ANGULAR_VELOCITY } from "./flight/steering.ts";
import { bodiesInSight, carriage, nearestToAim, obstaclesAround } from "./flight/surroundings.ts";
import { blackHoleDread, pullOf } from "./flight/tides.ts";
import { MIN_WARP_DISTANCE, WarpDrive } from "./flight/warp.ts";
import { Hud, type Mode } from "./hud.ts";
import { Input } from "./input.ts";
import { lightOnShip, type ShipLight, type ShipPlanetBody } from "./render/ship-light.ts";
import { ShipView } from "./render/ship.ts";
import { SpaceView } from "./render/view.ts";
import { parseSeed, randomSeed } from "./seed.ts";
import type { BlackHole, Star } from "./universe/bodies.ts";
import type { Body } from "./universe/describe.ts";
import { offsetTo, positionAt, translate, type Vec3 } from "./universe/position.ts";
import { createRandom } from "./universe/random.ts";
import { ASTRONOMICAL_UNIT, LIGHT_YEAR } from "./universe/units.ts";
import { Universe } from "./universe/universe.ts";

const FIELD_OF_VIEW = 68;
const NEAR = 1;
const FAR = 1e27;
const MAX_PIXEL_RATIO = 2;
// The longest a frame may advance the simulation, in seconds, so a stalled tab does not leap ahead.
const MAX_FRAME = 0.1;
// Radians, the cone T looks in for a target.
const AIM_CONE = 0.2;
// Seconds wander mode stays at a sight before moving on, and how often the nearest body is looked up.
const LINGER = 45;
const SURVEY_INTERVAL = 0.25;
// Rate per second the autopilot turns the view toward its course.
const AUTOPILOT_TURN = 1.6;
// Camera shake near a black hole scales strongly with proximity dread.
const MAX_SHAKE_ANGLE = 0.018;
const HINT_SECONDS = 12;

// A random seed per visit, unless the link names one; the address then names it, so a reload or a shared
// link opens the same universe.
function chooseSeed(): number {
  const url = new URL(window.location.href);
  const seed = parseSeed(url.searchParams.get("seed")) ?? randomSeed(Math.random);
  url.searchParams.set("seed", String(seed));
  window.history.replaceState(null, "", url);
  return seed;
}

// Starts above the planetary system of a star near the origin, looking at the star.
function startingPoint(universe: Universe): { ship: Ship; facing: Vec3 } {
  const origin = positionAt([0.5, 0.5, 0.5]);
  universe.update(origin);
  const byDistance = (star: Star): number => Math.hypot(...offsetTo(origin, star.ly));
  const near = [...universe.stars].sort((a, b) => byDistance(a) - byDistance(b)).slice(0, 40);
  const home = near.find((star) => star.stage === "main-sequence" && universe.planetsOf(star).length > 2) ?? near[0];
  if (!home) {
    return { ship: { position: origin, velocity: [0, 0, 0] }, facing: [0, 0, -1] };
  }
  const planets = universe.planetsOf(home);
  const outermost = planets.at(-1)?.orbit ?? 10 * ASTRONOMICAL_UNIT;
  const direction: Vec3 = [0.36, 0.48, 0.8];
  const distance = 1.6 * outermost;
  const position = translate(positionAt(home.ly), [
    direction[0] * distance,
    direction[1] * distance,
    direction[2] * distance,
  ]);
  return { ship: { position, velocity: [0, 0, 0] }, facing: [-direction[0], -direction[1], -direction[2]] };
}

function lookRotation(look: Vec3, up: Vector3): Quaternion {
  const matrix = new Matrix4().lookAt(new Vector3(0, 0, 0), new Vector3(...look), up);
  return new Quaternion().setFromRotationMatrix(matrix);
}

const now = (): number => Date.now() / 1000;

function main(): void {
  const canvas = document.getElementById("view");
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error("The page is missing the #view canvas.");
  }
  const seed = chooseSeed();
  const universe = new Universe(seed);
  const wanderRandom = createRandom(seed ^ 0x5eed);
  const home = startingPoint(universe);
  const placed = import.meta.env.DEV
    ? devPlacement(universe, home.ship.position, now(), new URL(window.location.href).searchParams.get("place"))
    : null;
  const start = placed ?? home;
  const ship = start.ship;

  const renderer = new WebGLRenderer({ canvas, logarithmicDepthBuffer: true, powerPreference: "high-performance" });
  renderer.toneMapping = ACESFilmicToneMapping;
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, NEAR, FAR);
  camera.quaternion.copy(lookRotation(start.facing, new Vector3(0, 1, 0)));
  const scene = new Scene();
  const view = new SpaceView(scene, seed, NEAR, FAR);
  const composer = new EffectComposer(renderer);
  // Tight HDR bloom keeps pinpoint stars crisp while flaring blazing suns and black-hole photon rings.
  const starBloom = { strength: 0.38, radius: 0.3, threshold: 1.35 };
  const lensBloom = { strength: 0.45, radius: 0.14, threshold: 1.15 };
  const bloom = new UnrealBloomPass(new Vector2(1, 1), starBloom.strength, starBloom.radius, starBloom.threshold);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(view.lens.pass);
  // The ship is drawn over the bent image, since the lens treats everything it receives as far away.
  const shipView = new ShipView();
  void (async () => {
    try {
      await shipView.loadModel(`${import.meta.env.BASE_URL}ship/spaceship.glb`);
    } catch (error) {
      // The stand-in hull keeps flying; the browser's console still shows why the model did not load.
      reportError(error);
    }
  })();
  const shipPass = new RenderPass(shipView.scene, camera);
  shipPass.clear = false;
  shipPass.clearDepth = true;
  composer.addPass(shipPass);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const resize = (): void => {
    const ratio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
    renderer.setPixelRatio(ratio);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    composer.setPixelRatio(ratio);
    composer.setSize(window.innerWidth, window.innerHeight);
    view.setPixelRatio(ratio);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener("resize", resize);
  resize();

  const input = new Input(canvas);
  const hud = new Hud(seed);
  const soundscape = new Soundscape();
  const warp = new WarpDrive();

  let mode: Mode = placed ? "manual" : "wander";
  let manualRegime: ManualRegime = placed ? "orbital" : "cruise";
  let pull = true;
  let setting = placed ? 0 : ORBITAL_DEFAULT;
  let angularVelocity = ZERO_ANGULAR_VELOCITY;
  let angularSpeed = 0;
  let target: Body | null = null;
  let arrivedFor = 0;
  const visited = new Set<number>();
  let nearest: { body: Body; distance: number } | null = null;
  let nearestHole: { body: BlackHole; radii: number } | null = null;
  let systemPlanets: readonly ShipPlanetBody[] = [];
  let maxAngularRadius = 0;
  let light: ShipLight | null = null;
  let sinceSurvey = Infinity;
  let clock = 0;
  let last = performance.now();
  let lastTime = now();
  const dev = { paused: false };
  const orientation = camera.quaternion.clone();
  const turn = new Quaternion();
  const shake = new Quaternion();
  const forwardVector = new Vector3();
  const upVector = new Vector3();

  const pixelAngle = (): number =>
    (2 * Math.tan((camera.fov * Math.PI) / 360)) / renderer.getDrawingBufferSize(new Vector2()).y;

  const forward = (): Vec3 => {
    forwardVector.set(0, 0, -1).applyQuaternion(orientation);
    return [forwardVector.x, forwardVector.y, forwardVector.z];
  };

  const pickWanderTarget = (): void => {
    target = nextWanderTarget({
      position: ship.position,
      current: target,
      visited,
      stars: universe.stars,
      blackHoles: universe.blackHoles,
      planetsOf: (star) => universe.planetsOf(star),
      random: wanderRandom,
    });
    if (target) {
      visited.add(target.id);
    }
    arrivedFor = 0;
  };

  const tryEngageWarp = (time: number): boolean => {
    if (!target || warp.active) {
      return false;
    }
    return warp.start(ship.position, target, time);
  };

  const handleActions = (time: number): void => {
    for (const action of input.takeActions()) {
      switch (action) {
        case "target": {
          const sightings = bodiesInSight(universe, ship.position, time, pixelAngle());
          target = nearestToAim(sightings, forward(), AIM_CONE)?.body ?? target;
          break;
        }
        case "target-black-hole": {
          const holes = universe.blackHoles.map((hole) => ({
            hole,
            distance: Math.hypot(...offsetTo(ship.position, hole.ly)),
          }));
          holes.sort((a, b) => a.distance - b.distance);
          target = holes[0]?.hole ?? target;
          break;
        }
        case "fly":
          if (target) {
            mode = "autopilot";
          }
          break;
        case "warp":
          if (warp.active) {
            warp.cancel();
          } else if (tryEngageWarp(time)) {
            mode = "autopilot";
          }
          break;
        case "wander":
          warp.cancel();
          mode = mode === "wander" ? "manual" : "wander";
          if (mode === "wander") {
            pickWanderTarget();
          }
          break;
        case "stop":
          warp.cancel();
          mode = "manual";
          setting = 0;
          break;
        case "toggle-regime":
          manualRegime = nextManualRegime(manualRegime);
          setting =
            manualRegime === "cruise"
              ? Math.max(setting, CRUISE_DEFAULT * 0.05)
              : clampSpeedForRegime(setting, "orbital");
          break;
        case "toggle-orbit": {
          const nextLock = !input.isOrbitLocked;
          input.setOrbitLock(nextLock);
          shipView.setOrbitMode(nextLock);
          break;
        }
        case "recenter-camera":
          input.setOrbitLock(false);
          shipView.recenter();
          break;
        case "toggle-mute":
          soundscape.toggleMute();
          break;
        case "toggle-hud":
          hud.toggle();
          break;
        case "toggle-help":
          input.setUiBlocked(hud.toggleHelp());
          break;
        case "toggle-view":
          shipView.toggleCockpit();
          break;
        case "toggle-pull":
          pull = !pull;
          break;
      }
    }
  };

  const survey = (): void => {
    nearest = null;
    for (const star of universe.stars) {
      const distance = Math.hypot(...offsetTo(ship.position, star.ly));
      if (!nearest || distance < nearest.distance) {
        nearest = { body: star, distance };
      }
    }
    nearestHole = null;
    for (const hole of universe.blackHoles) {
      const radii = Math.hypot(...offsetTo(ship.position, hole.ly)) / hole.radius;
      if (!nearestHole || radii < nearestHole.radii) {
        nearestHole = { body: hole, radii };
      }
    }
  };

  const frame = (): void => {
    const timestamp = performance.now();
    if (dev.paused) {
      last = timestamp;
      requestAnimationFrame(frame);
      return;
    }
    const dt = Math.min((timestamp - last) / 1000, MAX_FRAME);
    last = timestamp;
    clock += dt;
    const time = now();
    if (clock > HINT_SECONDS) {
      hud.setHint(false);
    }
    if (input.consumeGesture()) {
      soundscape.unlock();
    }

    handleActions(time);
    const steering = input.takeSteering(dt);
    if (steering.touched && mode !== "manual") {
      warp.cancel();
      mode = "manual";
      const currentSpeed = Math.hypot(...ship.velocity);
      setting = Math.max(ORBITAL_MIN, currentSpeed);
      manualRegime = regimeForSpeed(setting);
      setting = clampSpeedForRegime(setting, manualRegime);
    }

    if (mode === "manual" && !warp.active) {
      const step = stepSteering(
        angularVelocity,
        {
          mouseYaw: steering.mouseYaw,
          mousePitch: steering.mousePitch,
          keyYaw: steering.keyYaw,
          keyPitch: steering.keyPitch,
          keyRoll: steering.keyRoll,
        },
        dt,
      );
      angularVelocity = step.velocity;
      angularSpeed = step.angularSpeed;
      turn.setFromAxisAngle(new Vector3(0, 1, 0), step.yaw);
      orientation.multiply(turn);
      turn.setFromAxisAngle(new Vector3(1, 0, 0), step.pitch);
      orientation.multiply(turn);
      turn.setFromAxisAngle(new Vector3(0, 0, 1), step.roll);
      orientation.multiply(turn).normalize();
      if (steering.throttle !== 1) {
        const throttled = stepThrottle(setting, manualRegime, steering.throttle);
        setting = throttled.setting;
        manualRegime = throttled.regime;
      }
    } else {
      angularVelocity = ZERO_ANGULAR_VELOCITY;
      angularSpeed = 0;
    }

    if (mode === "wander" && !target && !warp.active) {
      pickWanderTarget();
    }
    if (mode !== "manual" && target && !warp.active) {
      const targetDist = Math.hypot(...offsetOf(target, ship.position, time));
      if (targetDist >= MIN_WARP_DISTANCE) {
        tryEngageWarp(time);
      }
    }

    const warpStep = warp.step(dt, ship.position);
    let intent = { direction: forward(), speed: setting };
    let limit = Infinity;

    if (warpStep.active) {
      if (warpStep.look) {
        upVector.set(0, 1, 0).applyQuaternion(orientation);
        orientation.slerp(lookRotation(warpStep.look, upVector), 1 - Math.exp(-3.2 * dt));
      }
      if (warpStep.position) {
        ship.position = warpStep.position;
        ship.velocity = [0, 0, 0];
      }
      intent = { direction: forward(), speed: warpStep.phase === "exit" ? CRUISE_DEFAULT * 0.01 : 0 };
      if (warpStep.phase === "exit") {
        manualRegime = "orbital";
        setting = ORBITAL_DEFAULT;
      }
    } else {
      if (mode !== "manual" && target) {
        const offset = offsetOf(target, ship.position, time);
        const course = courseTo(offset, viewingDistance(target), forward());
        upVector.set(0, 1, 0).applyQuaternion(orientation);
        orientation.slerp(lookRotation(course.look, upVector), 1 - Math.exp(-AUTOPILOT_TURN * dt));
        intent = { direction: course.direction, speed: course.speed };
        manualRegime = regimeForSpeed(course.speed);
        if (mode === "wander" && course.arrived) {
          arrivedFor += dt;
          if (arrivedFor > LINGER) {
            pickWanderTarget();
          }
        }
      }
      const speed = Math.hypot(...ship.velocity);
      const obstacles = obstaclesAround(universe, ship.position, time, Math.max(speed, intent.speed) * dt);
      limit = moveShip(ship, intent, obstacles, dt);
      // By the planets' own clock, which runs on through a stalled frame that `dt` is capped for.
      ship.position = translate(ship.position, carriage(universe, ship.position, time, time - lastTime));
      if (pull && nearestHole) {
        const hole = nearestHole.body;
        const offset = offsetTo(ship.position, hole.ly);
        const drift = pullOf(offset, hole.radius, obstacleOf(hole, offset).safeRadius);
        ship.position = translate(ship.position, [drift[0] * dt, drift[1] * dt, drift[2] * dt]);
      }
    }

    lastTime = time;
    universe.update(ship.position);

    sinceSurvey += dt;
    if (sinceSurvey > SURVEY_INTERVAL) {
      survey();
      sinceSurvey = 0;
    }
    light = lightOnShip(ship.position, universe.stars, universe.blackHoles, systemPlanets);

    const hole = nearestHole;
    const dread = hole ? blackHoleDread(hole.radii) : 0;
    const tremor = MAX_SHAKE_ANGLE * dread * dread;
    shake.setFromAxisAngle(
      new Vector3(Math.sin(clock * 13.1), Math.sin(clock * 17.3 + 1), Math.sin(clock * 7.7 + 2)).normalize(),
      tremor * Math.sin(clock * 27.0) * Math.sin(clock * 4.3),
    );

    const speed = Math.hypot(...ship.velocity);
    const gathering = intent.speed > speed * 1.05 ? 1 : 0;
    const thrust = warpStep.active ? 1 : intent.speed > 0 ? 0.3 + 0.7 * gathering : 0;
    shipView.update({
      heading: orientation,
      dt,
      thrust,
      light,
      maxAngularRadius,
      warpStretch: warpStep.stretch,
      orbitYaw: steering.orbitYaw,
      orbitPitch: steering.orbitPitch,
      cameraZoom: steering.cameraZoom,
      orbiting: steering.orbiting,
    });
    if (Math.abs(camera.fov - shipView.fov) > 0.02) {
      camera.fov = shipView.fov;
      camera.updateProjectionMatrix();
    }
    camera.quaternion.copy(shipView.cameraRotation).multiply(shake);
    camera.updateMatrixWorld();

    const frameView = view.draw({
      renderer,
      camera,
      universe,
      position: ship.position,
      time,
      clock,
      pixelAngle: pixelAngle(),
      warpStretch: warpStep.stretch,
      warpDirection: warpStep.look ?? forward(),
    });
    maxAngularRadius = frameView.maxAngularRadius;
    systemPlanets = frameView.systemPlanets;

    shipView.updateEnvironment(renderer, light, dt);
    Object.assign(bloom, view.lens.pass.enabled ? lensBloom : starBloom);
    composer.render(dt);

    const activeRegime: TravelRegime = warpStep.active ? "warp" : manualRegime;
    const inEclipse = light !== null && light.eclipse < 0.25 && !light.broad;
    soundscape.update({
      maxAngularRadius,
      blackHoleRadii: hole ? hole.radii : null,
      speed,
      thrust,
      angularSpeed,
      warpPhase: warpStep.phase,
      warpProgress: warpStep.progress,
      inEclipse,
    });

    hud.update(
      {
        speed,
        setting,
        limited: limit < intent.speed * 0.99,
        mode,
        regime: activeRegime,
        cameraMode: shipView.mode,
        orbitLocked: input.isOrbitLocked,
        inEclipse,
        muted: soundscape.isMuted,
        warpPhase: warpStep.phase,
        target: target ? { body: target, offset: offsetOf(target, ship.position, time) } : null,
        nearest: nearest && nearest.distance < LIGHT_YEAR * 1e4 ? nearest : null,
        blackHole: hole,
        pull,
      },
      camera,
    );
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  if (import.meta.env.DEV) {
    const pixel = new Uint8Array(4);
    const finish = (): void => {
      renderer.setRenderTarget(null);
      const gl = renderer.getContext();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    };
    const bench = (frames = 60): number => {
      composer.render(0);
      finish();
      const start = performance.now();
      for (let i = 0; i < frames; i++) {
        composer.render(0);
        finish();
      }
      return (performance.now() - start) / frames;
    };
    const profile = (frames = 40): Record<string, number> => {
      const costs: Record<string, number> = {};
      const total = bench(frames);
      costs["frame"] = total;
      for (const [i, pass] of composer.passes.entries()) {
        if (i === 0 || i === composer.passes.length - 1 || !pass.enabled) {
          continue;
        }
        pass.enabled = false;
        costs[`${i}:${pass.constructor.name}`] = total - bench(frames);
        pass.enabled = true;
      }
      return costs;
    };
    Object.assign(window, {
      drift: { bench, profile, composer, renderer, scene, pause: (paused = true) => (dev.paused = paused) },
    });
  }
}

main();
