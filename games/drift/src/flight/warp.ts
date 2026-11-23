import type { Body } from "../universe/describe.ts";
import { offsetTo, type Position, translate, type Vec3 } from "../universe/position.ts";
import { LIGHT_YEAR } from "../universe/units.ts";
import { offsetOf, viewingDistance } from "./reach.ts";

export type WarpPhase = "idle" | "charge" | "transit" | "exit";

export const CHARGE_SECONDS = 2.1;
export const TRANSIT_SECONDS = 1.65;
export const EXIT_SECONDS = 1.7;
export const MIN_WARP_DISTANCE = 0.02 * LIGHT_YEAR;

export interface WarpStep {
  readonly phase: WarpPhase;
  readonly active: boolean;
  readonly position: Position | null;
  readonly look: Vec3 | null;
  readonly progress: number;
  // Visual/FOV stretch factor in [0, 1].
  readonly stretch: number;
  // Instantaneous visual travel speed in metres per second.
  readonly speed: number;
  readonly justLaunched: boolean;
  readonly justExitedTransit: boolean;
  readonly finished: boolean;
}

const IDLE_STEP: WarpStep = {
  phase: "idle",
  active: false,
  position: null,
  look: null,
  progress: 0,
  stretch: 0,
  speed: 0,
  justLaunched: false,
  justExitedTransit: false,
  finished: false,
};

function normalized(vector: Vec3): Vec3 {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  return length === 0 ? [0, 0, -1] : [vector[0] / length, vector[1] / length, vector[2] / length];
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function smoothstep(x: number): number {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}

function deltaBetween(from: Position, to: Position): Vec3 {
  return offsetTo(from, [
    to.cell[0] + to.local[0] / LIGHT_YEAR,
    to.cell[1] + to.local[1] / LIGHT_YEAR,
    to.cell[2] + to.local[2] / LIGHT_YEAR,
  ]);
}

function standoffFor(target: Body): number {
  if (target.kind === "black-hole") {
    return 25 * target.radius;
  }
  if (target.kind === "nebula") {
    return 1.2 * target.radius;
  }
  if (target.kind === "star") {
    return Math.max(viewingDistance(target), 6 * target.radius);
  }
  return viewingDistance(target);
}

function exitStandoffFor(target: Body, finalStandoff: number, totalDistance: number): number {
  const cap = totalDistance * 0.92;
  switch (target.kind) {
    case "star":
      return Math.min(cap, finalStandoff * 6);
    case "planet":
      return Math.min(cap, finalStandoff * 9);
    case "black-hole":
      return Math.min(cap, 85 * target.radius);
    case "nebula":
      return Math.min(cap, finalStandoff * 3);
  }
}

// Computes the arrival point in the outskirts of `target` along the incoming line of flight from `start`.
export function warpDestination(start: Position, target: Body, time: number): Position | null {
  const offset = offsetOf(target, start, time);
  const distance = Math.hypot(offset[0], offset[1], offset[2]);
  if (distance < MIN_WARP_DISTANCE) {
    return null;
  }
  const direction = normalized(offset);
  const travel = distance - standoffFor(target);
  if (travel <= 0) {
    return null;
  }
  return translate(start, [direction[0] * travel, direction[1] * travel, direction[2] * travel]);
}

interface ActiveWarp {
  phase: Exclude<WarpPhase, "idle">;
  elapsed: number;
  start: Position;
  transitStart: Position;
  exitStart: Position;
  exitEntry: Position;
  destination: Position;
  lastPosition: Position;
  deltaTransit: Vec3;
  deltaExit: Vec3;
  direction: Vec3;
  readonly target: Body;
}

// State machine governing interstellar star-to-star warp jumps across floating-origin coordinates.
export class WarpDrive {
  #state: ActiveWarp | null = null;

  get phase(): WarpPhase {
    return this.#state?.phase ?? "idle";
  }

  get active(): boolean {
    return this.#state !== null;
  }

  get target(): Body | null {
    return this.#state?.target ?? null;
  }

  start(start: Position, target: Body, time: number): boolean {
    const destination = warpDestination(start, target, time);
    if (!destination) {
      return false;
    }
    const offset = offsetOf(target, start, time);
    const totalDistance = Math.hypot(offset[0], offset[1], offset[2]);
    const finalStandoff = standoffFor(target);
    const exitStandoff = Math.max(finalStandoff, exitStandoffFor(target, finalStandoff, totalDistance));
    const exitTravel = Math.max(0, totalDistance - exitStandoff);
    const direction = normalized(deltaBetween(start, destination));
    const exitEntry = translate(start, [
      direction[0] * exitTravel,
      direction[1] * exitTravel,
      direction[2] * exitTravel,
    ]);

    this.#state = {
      phase: "charge",
      elapsed: 0,
      start,
      transitStart: start,
      exitStart: exitEntry,
      exitEntry,
      destination,
      lastPosition: start,
      deltaTransit: deltaBetween(start, exitEntry),
      deltaExit: deltaBetween(exitEntry, destination),
      direction,
      target,
    };
    return true;
  }

  cancel(): void {
    const s = this.#state;
    if (!s) {
      return;
    }
    if (s.phase === "charge") {
      this.#state = null;
    } else if (s.phase === "transit") {
      s.phase = "exit";
      s.elapsed = 0;
      s.exitStart = s.lastPosition;
      s.destination = s.lastPosition;
      s.deltaExit = [0, 0, 0];
    }
  }

  step(dt: number, currentPosition: Position, speedMultiplier = 1): WarpStep {
    const s = this.#state;
    if (!s) {
      return IDLE_STEP;
    }
    const rate = Math.max(0.5, speedMultiplier);
    s.elapsed += dt * rate;
    s.lastPosition = currentPosition;

    if (s.phase === "charge") {
      if (s.elapsed >= CHARGE_SECONDS) {
        s.phase = "transit";
        s.elapsed = 0;
        s.transitStart = currentPosition;
        s.deltaTransit = deltaBetween(s.transitStart, s.exitEntry);
        s.direction = normalized(s.deltaTransit);
        return {
          phase: "transit",
          active: true,
          position: s.transitStart,
          look: s.direction,
          progress: 0,
          stretch: 1.0,
          speed: 0,
          justLaunched: true,
          justExitedTransit: false,
          finished: false,
        };
      }
      const progress = clamp01(s.elapsed / CHARGE_SECONDS);
      return {
        phase: "charge",
        active: true,
        position: null,
        look: s.direction,
        progress,
        stretch: 0.06 * progress * progress,
        speed: 0,
        justLaunched: false,
        justExitedTransit: false,
        finished: false,
      };
    }

    if (s.phase === "transit") {
      const progress = clamp01(s.elapsed / TRANSIT_SECONDS);
      const inv = 1 - progress;
      const eased = 1 - inv ** 2.4;
      const position = translate(s.transitStart, [
        s.deltaTransit[0] * eased,
        s.deltaTransit[1] * eased,
        s.deltaTransit[2] * eased,
      ]);
      s.lastPosition = position;
      if (progress >= 1) {
        s.phase = "exit";
        s.elapsed = 0;
        s.exitStart = s.exitEntry;
        s.deltaExit = deltaBetween(s.exitStart, s.destination);
        const totalExit = Math.hypot(...s.deltaExit);
        return {
          phase: "exit",
          active: true,
          position: s.exitEntry,
          look: s.direction,
          progress: 0,
          stretch: 0.62,
          speed: ((3 * totalExit) / EXIT_SECONDS) * rate,
          justLaunched: false,
          justExitedTransit: true,
          finished: false,
        };
      }
      const totalTransit = Math.hypot(...s.deltaTransit);
      const deriv = 2.4 * inv ** 1.4;
      const speed = ((totalTransit * deriv) / TRANSIT_SECONDS) * rate;
      return {
        phase: "transit",
        active: true,
        position,
        look: s.direction,
        progress,
        stretch: 0.62 + 0.38 * inv ** 0.7,
        speed,
        justLaunched: false,
        justExitedTransit: false,
        finished: false,
      };
    }

    const progress = clamp01(s.elapsed / EXIT_SECONDS);
    const inv = 1 - progress;
    const eased = 1 - inv * inv * inv;
    const position = translate(s.exitStart, [s.deltaExit[0] * eased, s.deltaExit[1] * eased, s.deltaExit[2] * eased]);
    s.lastPosition = position;
    const stretch = 0.62 * (1 - smoothstep(progress));
    const totalExit = Math.hypot(...s.deltaExit);
    const speed = ((3 * totalExit * inv * inv) / EXIT_SECONDS) * rate;
    if (progress >= 1) {
      const direction = s.direction;
      const finalPos = s.destination;
      this.#state = null;
      return {
        phase: "idle",
        active: false,
        position: finalPos,
        look: direction,
        progress: 1,
        stretch: 0,
        speed: 0,
        justLaunched: false,
        justExitedTransit: false,
        finished: true,
      };
    }
    return {
      phase: "exit",
      active: true,
      position,
      look: s.direction,
      progress,
      stretch,
      speed,
      justLaunched: false,
      justExitedTransit: false,
      finished: false,
    };
  }
}
