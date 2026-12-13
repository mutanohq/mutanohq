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
import { FXAAPass } from "three/examples/jsm/postprocessing/FXAAPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

import { Soundscape } from "./audio/soundscape.ts";
import { devPlacement } from "./dev-placement.ts";
import { courseTo, nextWanderTarget } from "./flight/autopilot.ts";
import { obstacleOf, offsetOf, viewingDistance } from "./flight/reach.ts";
import {
  type DriveEnvelope,
  driveSpeed,
  type FlightGear,
  INITIAL_DRIVE_ENVELOPE,
  type ManualGear,
  nextManualGear,
  stepDriveEnvelope,
  stepThrottlePercent,
} from "./flight/regimes.ts";
import { moveShip, type Ship } from "./flight/ship.ts";
import { stepSteering, ZERO_ANGULAR_VELOCITY } from "./flight/steering.ts";
import {
  bodiesInSight,
  carriage,
  driveClearance,
  isOccluded,
  obstaclesAround,
  pulseGuide,
  targetAtAim,
} from "./flight/surroundings.ts";
import { blackHoleDread, PULL_CUTOFF_RADII, pullOf } from "./flight/tides.ts";
import { MIN_WARP_DISTANCE, WarpDrive } from "./flight/warp.ts";
import { type CodexEntry, extractCodexEntry } from "./game/codex.ts";
import { evaluateMilestones, type UpgradeBonuses } from "./game/milestones.ts";
import { Scanner, type ScanState } from "./game/scanner.ts";
import {
  createWorld,
  deleteWorld,
  findWorldBySeed,
  loadSettings,
  loadWorlds,
  mostRecentWorld,
  renameWorld,
  saveSettings,
  type Settings,
  upsertWorld,
  type WorldSave,
} from "./game/storage.ts";
import { Hud, type HudSignal, type Mode } from "./hud.ts";
import { Input } from "./input.ts";
import { ScenePrograms } from "./render/scene-programs.ts";
import { lightOnShip, type ShipLight, type ShipPlanetBody } from "./render/ship-light.ts";
import { ShipView } from "./render/ship.ts";
import { SpaceView } from "./render/view.ts";
import { parseSeed, randomSeed } from "./seed.ts";
import { Overlays } from "./ui/overlays.ts";
import type { BlackHole, Star } from "./universe/bodies.ts";
import type { Body } from "./universe/describe.ts";
import { planetOffset } from "./universe/planets.ts";
import { offsetTo, type Position, positionAt, translate, type Vec3 } from "./universe/position.ts";
import { createRandom } from "./universe/random.ts";
import type { UniverseSource } from "./universe/source.ts";
import { localStars, nearestStars } from "./universe/star-search.ts";
import { LIGHT_YEAR } from "./universe/units.ts";
import { SYSTEM_RANGE, Universe } from "./universe/universe.ts";

const NEAR = 1;
const FAR = 1e27;
const MAX_FRAME = 0.1;
const AIM_CONE = 0.2;
const LINGER = 45;
const SURVEY_INTERVAL = 0.25;
const AUTOPILOT_TURN = 1.6;
const MAX_SHAKE_ANGLE = 0.018;
const HINT_SECONDS = 16;
const AUTOSAVE_INTERVAL = 5;
const SCAN_COSINE_LIMIT = Math.cos(0.42);
const IDLE_SCAN: ScanState = { status: "idle", progress: 0, range: 0, justCompleted: false };

function setUrlSeed(seed: number): void {
  const url = new URL(window.location.href);
  url.searchParams.set("seed", String(seed));
  window.history.replaceState(null, "", url);
}

function normalized(vector: Vec3): Vec3 {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  return length === 0 ? [0, 0, -1] : [vector[0] / length, vector[1] / length, vector[2] / length];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

// Orthonormal offset off `toStar` so a planet is framed across its lit crescent and terminator shadow.
function terminatorDirection(toStar: Vec3): Vec3 {
  const refUp: Vec3 = Math.abs(toStar[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const side = normalized(cross(toStar, refUp));
  const up = normalized(cross(side, toStar));
  return normalized([
    0.45 * toStar[0] + 0.85 * side[0] + 0.25 * up[0],
    0.45 * toStar[1] + 0.85 * side[1] + 0.25 * up[1],
    0.45 * toStar[2] + 0.85 * side[2] + 0.25 * up[2],
  ]);
}

function startingPoint(universe: UniverseSource, time: number): { ship: Ship; facing: Vec3 } {
  const origin = positionAt([0.5, 0.5, 0.5]);
  universe.update(origin);
  const near = nearestStars(universe.stars, { from: origin, limit: 40 });
  const home = near.find((star) => star.stage === "main-sequence" && universe.planetsOf(star).length > 2) ?? near[0];
  if (!home) {
    return { ship: { position: origin, velocity: [0, 0, 0] }, facing: [0, 0, -1] };
  }
  universe.ensureNebula(home);
  const planets = universe.planetsOf(home);
  const featured =
    planets.find((planet) => planet.ring !== null) ??
    planets.find((planet) => planet.type === "ocean" || planet.type === "rocky") ??
    planets[0];
  if (featured) {
    const orbit = planetOffset(featured, time);
    const toStar = normalized([-orbit[0], -orbit[1], -orbit[2]]);
    const direction = terminatorDirection(toStar);
    const distance = 1.58 * featured.radius;
    const centre = translate(positionAt(home.ly), orbit);
    const position = translate(centre, [direction[0] * distance, direction[1] * distance, direction[2] * distance]);
    return { ship: { position, velocity: [0, 0, 0] }, facing: [-direction[0], -direction[1], -direction[2]] };
  }
  const direction: Vec3 = [0.36, 0.48, 0.8];
  const distance = 6e9;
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

function collectHudSignals(
  universe: UniverseSource,
  position: Position,
  time: number,
  nearestStar: { readonly body: Body; readonly distance: number } | null,
  nearestHole: { readonly body: BlackHole; readonly radii: number } | null,
  scannedIds: ReadonlySet<number>,
  nearbyStars: readonly Star[],
  forward: Vec3,
): HudSignal[] {
  const signals: HudSignal[] = [];
  if (nearestStar && nearestStar.distance < SYSTEM_RANGE * LIGHT_YEAR && nearestStar.body.kind === "star") {
    const star = nearestStar.body;
    const starOffset = offsetTo(position, star.ly);
    signals.push({
      id: star.id,
      body: star,
      offset: starOffset,
      distance: Math.hypot(...starOffset),
      scanned: scannedIds.has(star.id),
    });
    for (const planet of universe.planetsOf(star)) {
      const offset = offsetOf(planet, position, time);
      const distance = Math.hypot(offset[0], offset[1], offset[2]);
      signals.push({ id: planet.id, body: planet, offset, distance, scanned: scannedIds.has(planet.id) });
    }
    for (const nebula of universe.nebulaeOf(star)) {
      const offset = offsetOf(nebula, position, time);
      const distance = Math.hypot(offset[0], offset[1], offset[2]);
      signals.push({ id: nebula.id, body: nebula, offset, distance, scanned: scannedIds.has(nebula.id) });
    }
  }

  if (nearestHole && nearestHole.radii > 35) {
    const offset = offsetTo(position, nearestHole.body.ly);
    const distance = Math.hypot(offset[0], offset[1], offset[2]);
    if (distance < 45 * LIGHT_YEAR) {
      signals.push({
        id: nearestHole.body.id,
        body: nearestHole.body,
        offset,
        distance,
        scanned: scannedIds.has(nearestHole.body.id),
      });
    }
  }

  // Rank by bearing before spending marker slots. The two nearest stars
  // can both be behind the ship while a reachable one is straight ahead.
  const alignment = ({ offset, distance }: HudSignal): number =>
    (offset[0] * forward[0] + offset[1] * forward[1] + offset[2] * forward[2]) / Math.max(1, distance);
  signals.sort((a, b) => alignment(b) - alignment(a));
  const distant: HudSignal[] = [];
  for (const star of nearbyStars) {
    const offset = offsetTo(position, star.ly);
    const distance = Math.hypot(...offset);
    if (distance > SYSTEM_RANGE * LIGHT_YEAR && distance < 25 * LIGHT_YEAR) {
      distant.push({ id: star.id, body: star, offset, distance, scanned: scannedIds.has(star.id) });
    }
  }
  distant.sort((a, b) => alignment(b) - alignment(a));
  signals.push(...distant.slice(0, 3));
  return signals.filter((signal) => !isOccluded(signal, signals));
}

const now = (): number => Date.now() / 1000;

function qualityPixelRatio(settings: Settings): number {
  const dpr = window.devicePixelRatio || 1;
  switch (settings.quality) {
    case "low":
      return Math.min(dpr, 1);
    case "medium":
      return Math.min(dpr, 1.5);
    case "high":
      return Math.min(dpr, 2);
  }
}

function main(): void {
  const canvas = document.getElementById("view");
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error("The page is missing the #view canvas.");
  }

  let settings = loadSettings();
  let worlds = loadWorlds();
  const url = new URL(window.location.href);
  const urlSeed = parseSeed(url.searchParams.get("seed"));
  const placeQuery = import.meta.env.DEV ? url.searchParams.get("place") : null;

  let currentWorld: WorldSave;
  if (urlSeed !== null) {
    currentWorld = findWorldBySeed(worlds, urlSeed) ?? createWorld({ seed: urlSeed });
  } else {
    currentWorld = mostRecentWorld(worlds) ?? createWorld({ seed: randomSeed(Math.random) });
  }
  worlds = upsertWorld(worlds, currentWorld);
  setUrlSeed(currentWorld.seed);

  let universe: UniverseSource = new Universe(currentWorld.seed);
  let wanderRandom = createRandom(currentWorld.seed ^ 0x5eed);
  const startTime = now();

  const home = startingPoint(universe, startTime);
  const placed = placeQuery ? devPlacement(universe, home.ship.position, startTime, placeQuery) : null;
  const initialStart = placed
    ? placed
    : currentWorld.shipPosition
      ? { ship: { position: currentWorld.shipPosition, velocity: [0, 0, 0] as Vec3 }, facing: home.facing }
      : home;
  const ship: Ship = { position: initialStart.ship.position, velocity: [...initialStart.ship.velocity] };
  universe.update(ship.position);

  const renderer = new WebGLRenderer({ canvas, logarithmicDepthBuffer: true, powerPreference: "high-performance" });
  renderer.toneMapping = ACESFilmicToneMapping;
  const camera = new PerspectiveCamera(settings.fov, 1, NEAR, FAR);
  if (!placed && currentWorld.shipOrientation) {
    camera.quaternion.set(...currentWorld.shipOrientation);
  } else {
    const startUp = placed?.up ? new Vector3(...placed.up) : new Vector3(0, 1, 0);
    camera.quaternion.copy(lookRotation(initialStart.facing, startUp));
  }

  const scene = new Scene();
  const view = new SpaceView(scene, currentWorld.seed, NEAR, FAR);
  const composer = new EffectComposer(renderer);
  const programs = renderer.extensions.has("KHR_parallel_shader_compile")
    ? new ScenePrograms(view.lens.pass.material)
    : null;
  const starBloom = { strength: 0.32, radius: 0.22, threshold: 1.85 };
  const lensBloom = { strength: 0.34, radius: 0.15, threshold: 1.4 };
  const bloom = new UnrealBloomPass(new Vector2(1, 1), starBloom.strength, starBloom.radius, starBloom.threshold);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(view.lens.pass);

  const shipView = new ShipView();
  // Local metres at the pilot's eye. Zooming the sky must not magnify the controls.
  const cockpitCamera = new PerspectiveCamera(66, 1, 0.015, 5);
  const shipPass = new RenderPass(shipView.scene, camera);
  shipPass.clear = false;
  shipPass.clearDepth = true;
  composer.addPass(shipPass);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const antialias = new FXAAPass();
  composer.addPass(antialias);

  const resize = (): void => {
    const ratio = qualityPixelRatio(settings);
    renderer.setPixelRatio(ratio);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    composer.setPixelRatio(ratio);
    composer.setSize(window.innerWidth, window.innerHeight);
    view.setPixelRatio(ratio);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    cockpitCamera.aspect = camera.aspect;
    cockpitCamera.updateProjectionMatrix();
  };
  window.addEventListener("resize", resize);
  resize();

  const input = new Input(canvas);
  const hud = new Hud(currentWorld.seed);
  hud.setSeed(currentWorld.seed, currentWorld.name);
  const soundscape = new Soundscape();
  const warp = new WarpDrive();
  const scanner = new Scanner();

  let mode: Mode = "manual";
  let manualGear: ManualGear = "normal";
  let prevGear: ManualGear = "normal";
  let driveEnv: DriveEnvelope = INITIAL_DRIVE_ENVELOPE;
  let wasBoosting = false;
  let prevSpeed = 0;
  let warpShock = 0;
  const REVEAL_SECONDS = 7.2;
  let blackHoleReveal = { active: false, elapsed: 0 };
  let throttle = 0;
  let hudHidden = false;
  let angularVelocity = ZERO_ANGULAR_VELOCITY;
  let angularSpeed = 0;
  let target: Body | null = null;
  let arrivedFor = 0;
  let arrived = false;
  let visited = new Set<number>(currentWorld.visitedStarIds);
  let nearest: { body: Body; distance: number; offset: Vec3 } | null = null;
  let nearestHole: { body: BlackHole; radii: number } | null = null;
  let systemPlanets: readonly ShipPlanetBody[] = [];
  let maxAngularRadius = 0;
  let light: ShipLight | null = null;
  let sinceSurvey = Infinity;
  let nearbyStars: Star[] = [];
  let signals: HudSignal[] = [];
  let sinceAutosave = 0;
  let clock = 0;
  let last = performance.now();
  let lastTime = startTime;
  const dev = { paused: false };
  const orientation = camera.quaternion.clone();
  const turn = new Quaternion();
  const shake = new Quaternion();
  const forwardVector = new Vector3();
  const upVector = new Vector3();

  let scannedIds = new Set<number>(currentWorld.entries.map((e) => e.id));
  let bonuses: UpgradeBonuses = evaluateMilestones(currentWorld.entries).bonuses;
  let unlockedMilestones = new Set<string>();
  let lastScanState: ScanState = IDLE_SCAN;

  const refreshProgression = (): void => {
    scannedIds = new Set(currentWorld.entries.map((e) => e.id));
    const evaluation = evaluateMilestones(currentWorld.entries);
    bonuses = evaluation.bonuses;
    unlockedMilestones = new Set(evaluation.milestones.filter((m) => m.unlocked).map((m) => m.id));
    shipView.setMaxOrbitZoom(bonuses.orbitMaxZoom);
  };
  refreshProgression();

  const persistCurrentWorld = (): void => {
    currentWorld = {
      ...currentWorld,
      updatedAt: Date.now(),
      shipPosition: ship.position,
      shipOrientation: [orientation.x, orientation.y, orientation.z, orientation.w],
      visitedStarIds: [...visited],
    };
    worlds = upsertWorld(worlds, currentWorld);
  };

  const applySettings = (next: Settings): void => {
    settings = saveSettings(next);
    shipView.setBaseFov(settings.fov);
    input.setSensitivity(settings.mouseSensitivity);
    input.setInvertY(settings.invertY);
    soundscape.setMasterVolume(settings.masterVolume);
    bloom.enabled = settings.quality !== "low";
    antialias.enabled = settings.quality !== "low";
    resize();
  };
  applySettings(settings);

  const pixelAngle = (): number =>
    (2 * Math.tan((camera.fov * Math.PI) / 360)) / renderer.getDrawingBufferSize(new Vector2()).y;

  const forward = (): Vec3 => {
    forwardVector.set(0, 0, -1).applyQuaternion(orientation);
    return [forwardVector.x, forwardVector.y, forwardVector.z];
  };

  const tryEngageWarp = (time: number): boolean => {
    if (!target || warp.active) {
      return false;
    }
    const started = warp.start(ship.position, target, time);
    if (started) {
      blackHoleReveal = { active: false, elapsed: 0 };
    }
    return started;
  };

  const plotBody = (body: Body, action: "plot" | "fly" | "jump"): void => {
    target = body;
    arrived = false;
    scanner.reset();
    if (action === "jump") {
      if (tryEngageWarp(now())) {
        mode = "autopilot";
      }
    } else if (action === "fly") {
      mode = "autopilot";
    }
  };

  const resolveCodexTarget = (entry: CodexEntry): Body | null => {
    if (entry.kind === "black-hole") {
      return universe.blackHoles.find((hole) => hole.id === entry.id) ?? null;
    }
    if (entry.kind === "star") {
      return universe.stars.find((star) => star.id === entry.id) ?? null;
    }
    if (entry.kind === "planet" && entry.starId !== undefined) {
      const host = universe.stars.find((star) => star.id === entry.starId);
      if (!host) {
        return null;
      }
      return universe.planetsOf(host).find((planet) => planet.id === entry.id) ?? null;
    }
    if (entry.kind === "nebula") {
      for (const star of universe.stars) {
        const found = universe.nebulaeOf(star).find((nebula) => nebula.id === entry.id);
        if (found) {
          return found;
        }
      }
    }
    return null;
  };

  const activateWorld = (nextWorld: WorldSave, persistPrevious = true): void => {
    if (persistPrevious) {
      persistCurrentWorld();
    }
    currentWorld = nextWorld;
    worlds = upsertWorld(worlds, currentWorld);
    setUrlSeed(currentWorld.seed);

    universe = new Universe(currentWorld.seed);
    wanderRandom = createRandom(currentWorld.seed ^ 0x5eed);
    warp.cancel();
    blackHoleReveal = { active: false, elapsed: 0 };
    scanner.reset();
    mode = "manual";
    manualGear = "normal";
    throttle = 0;
    target = null;
    arrived = false;
    visited = new Set<number>(currentWorld.visitedStarIds);

    const time = now();
    if (currentWorld.shipPosition) {
      ship.position = currentWorld.shipPosition;
      ship.velocity = [0, 0, 0];
      if (currentWorld.shipOrientation) {
        orientation.set(...currentWorld.shipOrientation);
      }
    } else {
      const fresh = startingPoint(universe, time);
      ship.position = fresh.ship.position;
      ship.velocity = [0, 0, 0];
      orientation.copy(lookRotation(fresh.facing, new Vector3(0, 1, 0)));
    }
    universe.update(ship.position);
    shipView.recenter();
    input.setOrbitLock(false);
    hud.setSeed(currentWorld.seed, currentWorld.name);
    refreshProgression();
    sinceSurvey = Infinity;
    nearbyStars = [];
    signals = [];
    persistCurrentWorld();
  };

  const overlays = new Overlays({
    getWorld: () => currentWorld,
    getWorlds: () => worlds,
    getSettings: () => settings,
    isMuted: () => soundscape.isMuted,
    getMapContext: () => ({
      universe,
      position: ship.position,
      time: now(),
      currentTarget: target,
      scannedIds,
      visitedStarIds: visited,
      mapRangeMultiplier: bonuses.mapRangeMultiplier,
    }),
    onOverlayChange: (open) => {
      const blocking = open !== "none";
      input.setUiBlocked(blocking);
      hud.setVisible(!blocking && !hudHidden);
      if (blocking) {
        persistCurrentWorld();
      }
    },
    onSelectWorld: (world) => activateWorld(world),
    onCreateWorld: ({ name, seed, mode: worldMode }) => {
      const created = createWorld({ seed, name, mode: worldMode });
      activateWorld(created);
    },
    onRenameWorld: (id, name) => {
      worlds = renameWorld(worlds, id, name);
      if (currentWorld.id === id) {
        currentWorld = { ...currentWorld, name };
        hud.setSeed(currentWorld.seed, currentWorld.name);
      }
    },
    onDeleteWorld: (id) => {
      if (worlds.length <= 1) {
        return;
      }
      const deleted = worlds.find((item) => item.id === id);
      if (!deleted) {
        return;
      }
      worlds = deleteWorld(worlds, id);
      if (currentWorld.id === id) {
        const fallback = mostRecentWorld(worlds)!;
        activateWorld(fallback, false);
      }
      hud.showToast(
        `Deleted ${deleted.name}`,
        `Seed ${deleted.seed} removed from saved worlds`,
        {
          label: "Undo",
          onClick: () => {
            worlds = upsertWorld(worlds, deleted);
            overlays.refreshIfOpen();
          },
        },
        6000,
      );
    },
    onShareSeed: (seed) => {
      const share = new URL(window.location.href);
      share.searchParams.delete("place");
      share.searchParams.set("seed", String(seed));
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(share.toString());
        hud.showToast("Seed link copied", `Universe ${seed} ready to share`);
      } else {
        hud.showToast(`Universe ${seed}`, share.toString());
      }
    },
    onToggleMute: () => {
      soundscape.toggleMute();
      overlays.refreshIfOpen();
    },
    onToggleBookmark: (entryId) => {
      currentWorld.entries = currentWorld.entries.map((entry) =>
        entry.id === entryId ? { ...entry, bookmarked: !entry.bookmarked } : entry,
      );
      persistCurrentWorld();
    },
    onUpdateNote: (entryId, note) => {
      currentWorld.entries = currentWorld.entries.map((entry) => (entry.id === entryId ? { ...entry, note } : entry));
      persistCurrentWorld();
    },
    onPlotCodexEntry: (entry, fly) => {
      const resolved = resolveCodexTarget(entry);
      if (!resolved) {
        hud.showToast("Target out of active sector reach", "Travel closer in sector space before locking");
        return;
      }
      plotBody(resolved, fly ? "fly" : "plot");
    },
    onPlotBody: (body, action) => plotBody(body, action),
    onSettingsChange: (next) => applySettings(next),
  });

  overlays.open(placed ? "none" : "title");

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
    arrived = false;
  };

  const handleActions = (time: number): void => {
    for (const action of input.takeActions()) {
      switch (action) {
        case "escape":
          overlays.handleEscape();
          break;
        case "toggle-map":
          overlays.toggle("map");
          break;
        case "toggle-codex":
          overlays.toggle("codex");
          break;
        case "toggle-pause":
          overlays.toggle("pause");
          break;
        case "toggle-help":
          overlays.toggle("help");
          break;
        case "target": {
          const sightings = bodiesInSight(universe, ship.position, time, pixelAngle());
          target = targetAtAim(sightings, forward(), AIM_CONE)?.body ?? target;
          arrived = false;
          break;
        }
        case "target-black-hole": {
          const holes = universe.blackHoles.map((hole) => ({
            hole,
            distance: Math.hypot(...offsetTo(ship.position, hole.ly)),
          }));
          holes.sort((a, b) => a.distance - b.distance);
          target = holes[0]?.hole ?? target;
          arrived = false;
          break;
        }
        case "fly":
          if (target) {
            mode = "autopilot";
            arrived = false;
          }
          break;
        case "warp":
          if (warp.active) {
            warp.cancel();
          } else if (tryEngageWarp(time)) {
            mode = "autopilot";
            arrived = false;
          }
          break;
        case "wander":
          warp.cancel();
          mode = mode === "wander" ? "manual" : "wander";
          arrived = false;
          if (mode === "wander") {
            pickWanderTarget();
          }
          break;
        case "stop":
          warp.cancel();
          mode = "manual";
          manualGear = "normal";
          throttle = 0;
          arrived = false;
          break;
        case "toggle-pulse":
          if (mode !== "manual") {
            warp.cancel();
            mode = "manual";
            arrived = false;
          }
          manualGear = nextManualGear(manualGear);
          if (manualGear === "pulse") {
            throttle = Math.max(throttle, 0.75);
          }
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
          overlays.refreshIfOpen();
          break;
        case "toggle-hud":
          hudHidden = !hudHidden;
          hud.setVisible(!hudHidden && !overlays.isBlocking);
          break;
        case "toggle-view":
          shipView.toggleCockpit();
          break;
        case "toggle-pull":
          applySettings({ ...settings, blackHolePull: !settings.blackHolePull });
          overlays.refreshIfOpen();
          break;
      }
    }
  };

  const survey = (): void => {
    // Pad the 25 ly marker range for travel between surveys.
    nearbyStars = universe.stars.filter((star) => Math.hypot(...offsetTo(ship.position, star.ly)) < 26 * LIGHT_YEAR);
    nearest = null;
    for (const star of localStars(universe.stars, ship.position)) {
      const offset = offsetTo(ship.position, star.ly);
      const distance = Math.hypot(offset[0], offset[1], offset[2]);
      if (!nearest || distance < nearest.distance) {
        nearest = { body: star, distance, offset };
      }
    }
    if (nearest && nearest.distance < 0.08 * LIGHT_YEAR) {
      visited.add(nearest.body.id);
    }
    nearestHole = null;
    for (const hole of universe.blackHoles) {
      const radii = Math.hypot(...offsetTo(ship.position, hole.ly)) / hole.radius;
      if (!nearestHole || radii < nearestHole.radii) {
        nearestHole = { body: hole, radii };
      }
    }
  };

  // The menu can switch worlds while the GPU compiles. Start the next frame
  // from the current world without applying the wait as a large flight step.
  const resumeAfterPreparation = async (ready: Promise<unknown>): Promise<void> => {
    canvas.setAttribute("aria-busy", "true");
    await ready;
    canvas.removeAttribute("aria-busy");
    last = performance.now();
    requestAnimationFrame(frame);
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
    if (!overlays.isBlocking && clock > HINT_SECONDS) {
      hud.setHint(false);
    }
    if (input.consumeGesture()) {
      soundscape.unlock();
    }

    handleActions(time);
    const steering = input.takeSteering(dt);
    if (!overlays.isBlocking && steering.touched && mode !== "manual") {
      warp.cancel();
      mode = "manual";
      arrived = false;
      manualGear = "normal";
      throttle = Math.hypot(...ship.velocity) > 500 ? 0.5 : 0;
    }

    if (!overlays.isBlocking && mode === "manual" && !warp.active) {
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
      if (steering.throttleDelta !== 0) {
        throttle = stepThrottlePercent(throttle, steering.throttleDelta);
      }
      if (manualGear === "pulse" && target && target.kind === "planet") {
        const targetDist = Math.hypot(...offsetOf(target, ship.position, time));
        if (targetDist < 1.35 * target.radius) {
          manualGear = "normal";
          throttle = Math.min(throttle, 0.25);
        }
      }
    } else {
      angularVelocity = ZERO_ANGULAR_VELOCITY;
      angularSpeed = 0;
    }

    if (!overlays.isBlocking && mode === "wander" && !target && !warp.active) {
      pickWanderTarget();
    }
    if (!overlays.isBlocking && mode !== "manual" && target && !warp.active) {
      const targetDist = Math.hypot(...offsetOf(target, ship.position, time));
      if (targetDist >= MIN_WARP_DISTANCE) {
        tryEngageWarp(time);
      }
    }

    const warpTargetKind = warp.target?.kind ?? null;
    const warpStep = overlays.isBlocking
      ? {
          phase: warp.phase,
          active: false,
          position: null,
          look: null,
          up: null,
          progress: 0,
          stretch: 0,
          speed: 0,
          justLaunched: false,
          justExitedTransit: false,
          finished: false,
        }
      : warp.step(dt, ship.position, bonuses.warpSpeedMultiplier);
    const nearestClearance = driveClearance(
      universe,
      ship.position,
      time,
      manualGear === "normal" ? forward() : undefined,
    );
    if (!overlays.isBlocking) {
      const boostingNow =
        mode === "manual" && !warpStep.active && manualGear === "normal" && steering.boost && throttle > 0;
      if (boostingNow && !wasBoosting) {
        soundscape.playBoostIgnition();
      }
      wasBoosting = boostingNow;
      if (manualGear !== prevGear) {
        soundscape.playPulseCue(manualGear === "pulse");
        prevGear = manualGear;
      }
      if (warpStep.justLaunched) {
        soundscape.playWarpLaunch();
        warpShock = 1;
      }
      if (warpStep.justExitedTransit) {
        soundscape.playWarpBoom();
        if (warpTargetKind === "black-hole") {
          blackHoleReveal = { active: true, elapsed: 0 };
        }
      }
    }
    let revealState: { readonly fog: number; readonly clear: number } | undefined;
    if (!overlays.isBlocking) {
      if (
        warpStep.active &&
        warpTargetKind === "black-hole" &&
        warpStep.phase === "transit" &&
        warpStep.progress > 0.58
      ) {
        const u = Math.min(1, Math.max(0, (warpStep.progress - 0.58) / 0.42));
        revealState = { fog: u * u * (3 - 2 * u), clear: 0 };
      } else if (blackHoleReveal.active) {
        if (!warpStep.justExitedTransit) {
          blackHoleReveal.elapsed += dt;
        }
        const u = Math.min(1, blackHoleReveal.elapsed / REVEAL_SECONDS);
        const clear = u * u * (3 - 2 * u);
        const fade = Math.min(1, Math.max(0, (u - 0.72) / 0.28));
        const fog = 1 - fade * fade * (3 - 2 * fade);
        revealState = { fog, clear };
        if (blackHoleReveal.elapsed >= REVEAL_SECONDS) {
          blackHoleReveal.active = false;
        }
      }
    }
    warpShock = Math.max(0, warpShock - dt / 0.38);
    driveEnv = overlays.isBlocking
      ? driveEnv
      : stepDriveEnvelope(
          driveEnv,
          {
            gear: manualGear,
            throttle,
            boost: steering.boost,
            nearestClearance,
            active: mode === "manual" && !warpStep.active,
          },
          dt,
        );
    const commandedSpeed = overlays.isBlocking
      ? 0
      : driveSpeed({
          throttle,
          gear: manualGear,
          boost: steering.boost,
          nearestClearance,
          boostLevel: driveEnv.boostLevel,
          pulseLevel: driveEnv.pulseLevel,
          supercruiseLevel: driveEnv.supercruiseLevel,
        });
    // Use the same sightings the pilot saw last frame. Throttle changes
    // can continue through a correction, but any steering takes precedence.
    const guiding =
      mode === "manual" &&
      manualGear === "pulse" &&
      commandedSpeed > 0 &&
      !warpStep.active &&
      !warpStep.finished &&
      !steering.mouseYaw &&
      !steering.mousePitch &&
      !steering.keyYaw &&
      !steering.keyPitch &&
      !steering.keyRoll
        ? pulseGuide(signals, forward(), angularSpeed)
        : null;
    if (guiding) {
      upVector.set(0, 1, 0).applyQuaternion(orientation);
      orientation.slerp(lookRotation(normalized(guiding.offset), upVector), 1 - Math.exp(-2.8 * dt));
    }
    let intent = { direction: forward(), speed: commandedSpeed };
    let limit = Infinity;

    if (!overlays.isBlocking) {
      if (warpStep.active || warpStep.finished) {
        arrived = false;
        if (warpStep.look && warpStep.active) {
          if (warpStep.up) {
            upVector.set(warpStep.up[0], warpStep.up[1], warpStep.up[2]);
          } else {
            upVector.set(0, 1, 0).applyQuaternion(orientation);
          }
          orientation.slerp(lookRotation(warpStep.look, upVector), 1 - Math.exp(-3.2 * dt));
        }
        if (warpStep.position) {
          ship.position = warpStep.position;
          ship.velocity = [0, 0, 0];
        }
        intent = { direction: forward(), speed: warpStep.speed };
        if (warpStep.phase === "exit" || warpStep.finished) {
          manualGear = "normal";
          prevGear = "normal";
          throttle = 0;
        }
      } else {
        arrived = false;
        if (mode !== "manual" && target) {
          const offset = offsetOf(target, ship.position, time);
          const course = courseTo({ offset, viewing: viewingDistance(target), forward: forward(), kind: target.kind });
          upVector.set(0, 1, 0).applyQuaternion(orientation);
          orientation.slerp(lookRotation(course.look, upVector), 1 - Math.exp(-AUTOPILOT_TURN * dt));
          intent = { direction: course.direction, speed: course.speed };
          arrived = course.arrived;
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
        ship.position = translate(ship.position, carriage(universe, ship.position, time, time - lastTime));
        if (
          settings.blackHolePull &&
          nearestHole &&
          nearestHole.radii < PULL_CUTOFF_RADII &&
          !(mode === "autopilot" && arrived)
        ) {
          const hole = nearestHole.body;
          const offset = offsetTo(ship.position, hole.ly);
          const drift = pullOf(offset, hole.radius, obstacleOf(hole, offset).safeRadius);
          ship.position = translate(ship.position, [drift[0] * dt, drift[1] * dt, drift[2] * dt]);
        }
      }
      if (warpStep.finished) {
        persistCurrentWorld();
      }
    }

    lastTime = time;
    universe.update(ship.position);

    sinceSurvey += dt;
    if (sinceSurvey > SURVEY_INTERVAL) {
      survey();
      sinceSurvey = 0;
    }
    light = lightOnShip(ship.position, localStars(universe.stars, ship.position), universe.blackHoles, systemPlanets);

    const hole = nearestHole;
    if (hole) {
      hole.radii = Math.hypot(...offsetTo(ship.position, hole.body.ly)) / hole.body.radius;
    }
    const dread = hole ? blackHoleDread(hole.radii) : 0;
    const tremor = overlays.isBlocking ? 0 : MAX_SHAKE_ANGLE * Math.min(1, dread * dread + warpShock * 0.45);
    shake.setFromAxisAngle(
      new Vector3(Math.sin(clock * 13.1), Math.sin(clock * 17.3 + 1), Math.sin(clock * 7.7 + 2)).normalize(),
      tremor * Math.sin(clock * 27.0) * Math.sin(clock * 4.3),
    );

    const speed = warpStep.active ? warpStep.speed : Math.hypot(...ship.velocity);
    const accelSurge = prevSpeed > 1 && speed > prevSpeed ? Math.min(1, Math.log10(speed / prevSpeed) * 4) : 0;
    prevSpeed = speed;
    const pulseActive = mode === "manual" && manualGear === "pulse" && throttle > 0;
    const gathering = Math.min(1, Math.max(0, (intent.speed - speed) / Math.max(intent.speed, 1)));
    const thrust = warpStep.active
      ? warpStep.phase === "exit"
        ? (1 - warpStep.progress) ** 3
        : 1
      : intent.speed > 0
        ? 0.3 + 0.7 * gathering
        : 0;
    shipView.update({
      holeRadii: hole?.radii ?? Infinity,
      heading: orientation,
      dt,
      clock,
      thrust,
      boostLevel: driveEnv.boostLevel,
      pulseLevel: driveEnv.pulseLevel,
      supercruiseLevel: driveEnv.supercruiseLevel,
      light,
      boost: mode === "manual" && steering.boost && throttle > 0,
      pulse: pulseActive,
      warpPhase: warpStep.phase,
      warpProgress: warpStep.progress,
      warpStretch: warpStep.stretch,
      orbitYaw: overlays.isBlocking ? 0 : steering.orbitYaw,
      orbitPitch: overlays.isBlocking ? 0 : steering.orbitPitch,
      cameraZoom: overlays.isBlocking ? 1 : steering.cameraZoom,
      orbiting: overlays.isBlocking ? false : steering.orbiting,
    });
    if (Math.abs(camera.fov - shipView.fov) > 0.02) {
      camera.fov = shipView.fov;
      camera.updateProjectionMatrix();
    }
    camera.quaternion.copy(shipView.cameraRotation).multiply(shake);
    camera.updateMatrixWorld();
    shipPass.camera = shipView.mode === "cockpit" ? cockpitCamera : camera;
    cockpitCamera.quaternion.copy(camera.quaternion);

    const frameView = view.draw({
      renderer,
      camera,
      universe,
      position: ship.position,
      velocity: ship.velocity,
      dt,
      time,
      clock,
      pixelAngle: pixelAngle(),
      boostLevel: driveEnv.boostLevel,
      pulseLevel: driveEnv.pulseLevel,
      supercruiseLevel: driveEnv.supercruiseLevel,
      warpStretch: warpStep.stretch,
      warpDirection: warpStep.look ?? forward(),
      warpSpeed: warpStep.speed,
      blackHoleReveal: revealState,
    });
    maxAngularRadius = frameView.maxAngularRadius;
    systemPlanets = frameView.systemPlanets;

    shipView.updateEnvironment(renderer, light, dt);
    const preparing = programs?.prepare({ renderer, camera, scene, ship: shipView.scene, target: composer.readBuffer });
    if (preparing) {
      void resumeAfterPreparation(preparing);
      return;
    }
    Object.assign(bloom, view.lens.pass.enabled ? lensBloom : starBloom);
    composer.render(dt);

    const activeGear: FlightGear = warpStep.active ? "hyperdrive" : manualGear;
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
      throttle,
      boostLevel: driveEnv.boostLevel,
      pulseLevel: driveEnv.pulseLevel,
      supercruiseLevel: driveEnv.supercruiseLevel,
      accelSurge,
    });

    const targetOffset = target ? offsetOf(target, ship.position, time) : null;
    const targetDistance = targetOffset ? Math.hypot(...targetOffset) : 0;
    const fwd = forward();
    const targetCosine =
      targetOffset && targetDistance > 0
        ? (targetOffset[0] * fwd[0] + targetOffset[1] * fwd[1] + targetOffset[2] * fwd[2]) / targetDistance
        : 0;
    const aligned = target !== null && (targetCosine >= SCAN_COSINE_LIMIT || targetDistance <= 2.2 * target.radius);

    if (!overlays.isBlocking && !warpStep.active) {
      lastScanState = scanner.step({
        target,
        distance: targetDistance,
        aligned,
        dt,
        alreadyScanned: target !== null && scannedIds.has(target.id),
        rangeMultiplier: bonuses.scanRangeMultiplier,
        speedMultiplier: bonuses.scanSpeedMultiplier,
      });
      if (lastScanState.justCompleted && target && !scannedIds.has(target.id)) {
        const entry = extractCodexEntry(target, { inEclipse, nowMs: Date.now() });
        const previousUnlocked = new Set(unlockedMilestones);
        currentWorld.entries.push(entry);
        refreshProgression();
        const newlyUnlocked = evaluateMilestones(currentWorld.entries).milestones.find(
          (m) => m.unlocked && !previousUnlocked.has(m.id),
        );
        soundscape.playScanChime(newlyUnlocked !== undefined);
        if (newlyUnlocked) {
          hud.showBanner({
            eyebrow: "Upgrade unlocked",
            title: newlyUnlocked.title,
            subtitle: `${entry.name} cataloged · ${newlyUnlocked.reward}`,
            tone: "milestone",
          });
        } else {
          hud.showBanner({
            eyebrow: "Discovery logged",
            title: entry.name,
            subtitle: entry.summary,
            tone: "survey",
          });
        }
        persistCurrentWorld();
      }
    } else if (!target) {
      lastScanState = IDLE_SCAN;
    }

    if (!overlays.isBlocking) {
      sinceAutosave += dt;
      if (sinceAutosave >= AUTOSAVE_INTERVAL) {
        sinceAutosave = 0;
        persistCurrentWorld();
      }
    }

    const closingSpeed =
      targetOffset && targetDistance > 0
        ? (ship.velocity[0] * targetOffset[0] +
            ship.velocity[1] * targetOffset[1] +
            ship.velocity[2] * targetOffset[2]) /
          targetDistance
        : 0;

    signals =
      overlays.isBlocking || warpStep.active
        ? []
        : collectHudSignals(universe, ship.position, time, nearest, hole, scannedIds, nearbyStars, forward());

    hud.update(
      {
        speed,
        throttle,
        boost: mode === "manual" && steering.boost && throttle > 0,
        limited: limit < intent.speed * 0.99,
        mode,
        arrived,
        closingSpeed,
        interstellarTarget: targetDistance >= MIN_WARP_DISTANCE,
        gear: activeGear,
        cameraMode: shipView.mode,
        orbitLocked: input.isOrbitLocked,
        inEclipse,
        muted: soundscape.isMuted,
        warpPhase: warpStep.phase,
        target: target && targetOffset ? { body: target, offset: targetOffset } : null,
        nearest: nearest && nearest.distance < LIGHT_YEAR * 1e4 ? nearest : null,
        blackHole: hole,
        pull: settings.blackHolePull,
        scan: lastScanState,
        signals,
        guidingId: guiding?.body.id ?? null,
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
