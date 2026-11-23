import type { Body } from "../universe/describe.ts";
import { offsetTo, type Position, translate, type Vec3 } from "../universe/position.ts";
import { LIGHT_YEAR } from "../universe/units.ts";
import { offsetOf, viewingDistance } from "./reach.ts";

export type WarpPhase = "idle" | "charge" | "transit" | "exit";

export const CHARGE_SECONDS = 1.6;
export const TRANSIT_SECONDS = 2.8;
export const EXIT_SECONDS = 1.2;
export const MIN_WARP_DISTANCE = 0.02 * LIGHT_YEAR;

export interface WarpStep {
  readonly phase: WarpPhase;
  readonly active: boolean;
  readonly position: Position | null;
  readonly look: Vec3 | null;
  readonly progress: number;
  // Visual/FOV stretch factor in [0, 1].
  readonly stretch: number;
  readonly finished: boolean;
}

function normalized(vector: Vec3): Vec3 {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  return length === 0 ? [0, 0, -1] : [vector[0] / length, vector[1] / length, vector[2] / length];
}

function smoothstep(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

// Computes the arrival point in the outskirts of `target` along the incoming line of flight from `start`.
export function warpDestination(start: Position, target: Body, time: number): Position | null {
  const offset = offsetOf(target, start, time);
  const distance = Math.hypot(offset[0], offset[1], offset[2]);
  if (distance < MIN_WARP_DISTANCE) {
    return null;
  }
  const direction = normalized(offset);
  const standoff =
    target.kind === "black-hole"
      ? 25 * target.radius
      : target.kind === "nebula"
        ? 1.2 * target.radius
        : target.kind === "star"
          ? Math.max(viewingDistance(target), 6 * target.radius)
          : viewingDistance(target);
  const travel = distance - standoff;
  if (travel <= 0) {
    return null;
  }
  return translate(start, [direction[0] * travel, direction[1] * travel, direction[2] * travel]);
}

interface ActiveWarp {
  phase: Exclude<WarpPhase, "idle">;
  elapsed: number;
  start: Position;
  destination: Position;
  deltaLy: Vec3;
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
    const deltaMetres = offsetTo(start, [
      destination.cell[0] + destination.local[0] / LIGHT_YEAR,
      destination.cell[1] + destination.local[1] / LIGHT_YEAR,
      destination.cell[2] + destination.local[2] / LIGHT_YEAR,
    ]);
    this.#state = {
      phase: "charge",
      elapsed: 0,
      start,
      destination,
      deltaLy: deltaMetres,
      direction: normalized(deltaMetres),
      target,
    };
    return true;
  }

  cancel(): void {
    if (!this.#state) {
      return;
    }
    if (this.#state.phase === "charge") {
      this.#state = null;
    } else if (this.#state.phase === "transit") {
      this.#state.phase = "exit";
      this.#state.elapsed = 0;
    }
  }

  step(dt: number, currentPosition: Position, speedMultiplier = 1): WarpStep {
    const s = this.#state;
    if (!s) {
      return { phase: "idle", active: false, position: null, look: null, progress: 0, stretch: 0, finished: false };
    }
    s.elapsed += dt * Math.max(0.5, speedMultiplier);

    if (s.phase === "charge") {
      if (s.elapsed >= CHARGE_SECONDS) {
        s.phase = "transit";
        s.elapsed = 0;
        s.start = currentPosition;
        const deltaMetres = offsetTo(s.start, [
          s.destination.cell[0] + s.destination.local[0] / LIGHT_YEAR,
          s.destination.cell[1] + s.destination.local[1] / LIGHT_YEAR,
          s.destination.cell[2] + s.destination.local[2] / LIGHT_YEAR,
        ]);
        s.deltaLy = deltaMetres;
        s.direction = normalized(deltaMetres);
      } else {
        const progress = Math.min(1, s.elapsed / CHARGE_SECONDS);
        return {
          phase: "charge",
          active: true,
          position: null,
          look: s.direction,
          progress,
          stretch: 0.25 * progress * progress,
          finished: false,
        };
      }
    }

    if (s.phase === "transit") {
      const progress = Math.min(1, s.elapsed / TRANSIT_SECONDS);
      const eased = smoothstep(progress);
      const position = translate(s.start, [s.deltaLy[0] * eased, s.deltaLy[1] * eased, s.deltaLy[2] * eased]);
      const bell = Math.sin(progress * Math.PI);
      const stretch = 0.25 + 0.75 * bell;
      if (progress >= 1) {
        s.phase = "exit";
        s.elapsed = 0;
        return {
          phase: "exit",
          active: true,
          position: s.destination,
          look: s.direction,
          progress: 0,
          stretch: 0.35,
          finished: false,
        };
      }
      return {
        phase: "transit",
        active: true,
        position,
        look: s.direction,
        progress,
        stretch,
        finished: false,
      };
    }

    const progress = Math.min(1, s.elapsed / EXIT_SECONDS);
    const stretch = 0.35 * (1 - smoothstep(progress));
    if (progress >= 1) {
      const direction = s.direction;
      this.#state = null;
      return {
        phase: "idle",
        active: false,
        position: null,
        look: direction,
        progress: 1,
        stretch: 0,
        finished: true,
      };
    }
    return {
      phase: "exit",
      active: true,
      position: null,
      look: s.direction,
      progress,
      stretch,
      finished: false,
    };
  }
}
