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

import { devPlacement } from "./dev-placement.ts";
import { courseTo, nextWanderTarget } from "./flight/autopilot.ts";
import { obstacleOf, offsetOf, viewingDistance } from "./flight/reach.ts";
import { moveShip, type Ship } from "./flight/ship.ts";
import { bodiesInSight, carriage, nearestToAim, obstaclesAround } from "./flight/surroundings.ts";
import { pullOf } from "./flight/tides.ts";
import { Hud, type Mode } from "./hud.ts";
import { Input } from "./input.ts";
import { lightOnShip, type ShipLight } from "./render/ship-light.ts";
import { ShipView } from "./render/ship.ts";
import { SpaceView } from "./render/view.ts";
import { parseSeed, randomSeed } from "./seed.ts";
import type { BlackHole, Star } from "./universe/bodies.ts";
import type { Body } from "./universe/describe.ts";
import { offsetTo, positionAt, translate, type Vec3 } from "./universe/position.ts";
import { createRandom } from "./universe/random.ts";
import { ASTRONOMICAL_UNIT, LIGHT_YEAR } from "./universe/units.ts";
import { Universe } from "./universe/universe.ts";

const FIELD_OF_VIEW = 70;
const NEAR = 1;
const FAR = 1e27;
const MAX_PIXEL_RATIO = 2;
// The longest a frame may advance the simulation, in seconds, so a stalled tab does not leap ahead.
const MAX_FRAME = 0.1;
// The pilot's speed setting, in metres per second.
const MIN_SETTING = 100;
const MAX_SETTING = 1e20;
const START_SETTING = 3e4;
// Radians, the cone T looks in for a target.
const AIM_CONE = 0.2;
// Seconds wander mode stays at a sight before moving on, and how often the nearest body is looked up.
const LINGER = 45;
const SURVEY_INTERVAL = 0.25;
// Rate per second the autopilot turns the view toward its course.
const AUTOPILOT_TURN = 1.6;
// Camera shake near a black hole: at most this many radians, felt from this many horizon radii in.
const SHAKE_ANGLE = 0.006;
const SHAKE_RADII = 3000;
const HINT_SECONDS = 12;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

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
  // A wide, low-threshold bloom gives stars their glare; around a black hole it would wash disk light over
  // the shadow, so the lens gets a tight one that only catches the hottest gas.
  const starBloom = { strength: 0.55, radius: 0.45, threshold: 0.8 };
  const lensBloom = { strength: 0.4, radius: 0.1, threshold: 1.2 };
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
  let mode: Mode = placed ? "manual" : "wander";
  // Whether black holes pull on the ship; off until the pilot asks for it.
  let pull = false;
  let setting = placed ? 0 : START_SETTING;
  let target: Body | null = null;
  let arrivedFor = 0;
  const visited = new Set<number>();
  let nearest: { body: Body; distance: number } | null = null;
  let nearestHole: { body: BlackHole; radii: number } | null = null;
  let light: ShipLight | null = null;
  let sinceSurvey = Infinity;
  let clock = 0;
  let last = performance.now();
  let lastTime = now();
  // Development only: holds the frame still for `drift.bench`.
  const dev = { paused: false };
  const orientation = camera.quaternion.clone();
  const turn = new Quaternion();
  const shake = new Quaternion();
  const forwardVector = new Vector3();
  const upVector = new Vector3();

  const pixelAngle = (): number =>
    (2 * Math.tan((FIELD_OF_VIEW * Math.PI) / 360)) / renderer.getDrawingBufferSize(new Vector2()).y;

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

  const handleActions = (): void => {
    for (const action of input.takeActions()) {
      switch (action) {
        case "target": {
          const sightings = bodiesInSight(universe, ship.position, now(), pixelAngle());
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
        case "wander":
          mode = mode === "wander" ? "manual" : "wander";
          if (mode === "wander") {
            pickWanderTarget();
          }
          break;
        case "stop":
          mode = "manual";
          setting = 0;
          break;
        case "toggle-hud":
          hud.toggle();
          break;
        case "toggle-help":
          hud.toggleHelp();
          break;
        case "toggle-view":
          shipView.toggleMode();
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
    light = lightOnShip(ship.position, universe.stars, universe.blackHoles);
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

    handleActions();
    const steering = input.takeSteering(dt);
    if (steering.touched && mode !== "manual") {
      mode = "manual";
      setting = Math.max(MIN_SETTING, Math.hypot(...ship.velocity));
    }
    if (mode === "manual") {
      turn.setFromAxisAngle(new Vector3(0, 1, 0), steering.yaw);
      orientation.multiply(turn);
      turn.setFromAxisAngle(new Vector3(1, 0, 0), steering.pitch);
      orientation.multiply(turn);
      turn.setFromAxisAngle(new Vector3(0, 0, 1), steering.roll);
      orientation.multiply(turn).normalize();
      if (steering.throttle !== 1) {
        setting = Math.min(MAX_SETTING, Math.max(MIN_SETTING, Math.max(setting, MIN_SETTING) * steering.throttle));
      }
    }

    let intent = { direction: forward(), speed: setting };
    if (mode === "wander" && !target) {
      pickWanderTarget();
    }
    if (mode !== "manual" && target) {
      const offset = offsetOf(target, ship.position, time);
      const course = courseTo(offset, viewingDistance(target), forward());
      upVector.set(0, 1, 0).applyQuaternion(orientation);
      orientation.slerp(lookRotation(course.look, upVector), 1 - Math.exp(-AUTOPILOT_TURN * dt));
      intent = { direction: course.direction, speed: course.speed };
      if (mode === "wander" && course.arrived) {
        arrivedFor += dt;
        if (arrivedFor > LINGER) {
          pickWanderTarget();
        }
      }
    }

    const speed = Math.hypot(...ship.velocity);
    const obstacles = obstaclesAround(universe, ship.position, time, Math.max(speed, intent.speed) * dt);
    const limit = moveShip(ship, intent, obstacles, dt);
    // By the planets' own clock, which runs on through a stalled frame that `dt` is capped for.
    ship.position = translate(ship.position, carriage(universe, ship.position, time, time - lastTime));
    lastTime = time;
    if (pull && nearestHole) {
      const hole = nearestHole.body;
      const offset = offsetTo(ship.position, hole.ly);
      const drift = pullOf(offset, hole.radius, obstacleOf(hole, offset).safeRadius);
      ship.position = translate(ship.position, [drift[0] * dt, drift[1] * dt, drift[2] * dt]);
    }
    universe.update(ship.position);

    sinceSurvey += dt;
    if (sinceSurvey > SURVEY_INTERVAL) {
      survey();
      sinceSurvey = 0;
    }

    // A black hole close by shakes the view; the ship's heading itself stays steady.
    const hole = nearestHole;
    const tremor = hole ? SHAKE_ANGLE * smoothstep(SHAKE_RADII, 4, hole.radii) : 0;
    shake.setFromAxisAngle(
      new Vector3(Math.sin(clock * 13.1), Math.sin(clock * 17.3 + 1), Math.sin(clock * 7.7 + 2)).normalize(),
      tremor * Math.sin(clock * 23.0) * Math.sin(clock * 3.1),
    );
    // Engines push while the ship gathers speed toward what it is asked for, and idle once there.
    const gathering = intent.speed > speed * 1.05 ? 1 : 0;
    shipView.update({ heading: orientation, dt, thrust: intent.speed > 0 ? 0.3 + 0.7 * gathering : 0, light });
    camera.quaternion.copy(shipView.cameraRotation).multiply(shake);
    camera.updateMatrixWorld();

    view.draw({ renderer, camera, universe, position: ship.position, time, clock, pixelAngle: pixelAngle() });
    Object.assign(bloom, view.lens.pass.enabled ? lensBloom : starBloom);
    composer.render(dt);

    hud.update(
      {
        speed: Math.hypot(...ship.velocity),
        setting,
        limited: limit < intent.speed * 0.99,
        mode,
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
    // `drift.bench(frames)` in the console redraws the last frame that many times, waiting for the GPU after
    // each, and returns the milliseconds per frame. It runs in a hidden tab, where animation frames stall.
    // `drift.composer.passes[i].enabled` turns a pass off to see what it costs, and `drift.pause(true)` stops
    // the world so successive runs draw the same frame.
    const pixel = new Uint8Array(4);
    // Reading a pixel back from the screen waits for the GPU to finish the frame.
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
    // The whole frame and what each pass between the first and the last adds to it, in milliseconds.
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
