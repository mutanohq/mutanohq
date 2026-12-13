import type { Body } from "../universe/describe.ts";
import { planetOffset } from "../universe/planets.ts";
import { type Position, positionAt, translate, type Vec3 } from "../universe/position.ts";
import { LIGHT_YEAR } from "../universe/units.ts";
import { offsetOf, viewingDistance } from "./reach.ts";

export type WarpPhase = "idle" | "charge" | "transit" | "exit";

export const CHARGE_SECONDS = 2.1;
export const TRANSIT_SECONDS = 3.3;
export const EXIT_SECONDS = 3.9;
export const BLACK_HOLE_EXIT_SECONDS = 6.6;
const CANCEL_EXIT_SECONDS = 0.8;
export const MIN_WARP_DISTANCE = 0.02 * LIGHT_YEAR;

export interface WarpStep {
  readonly shroud?: { readonly fog: number; readonly clear: number };
  readonly phase: WarpPhase;
  readonly active: boolean;
  readonly position: Position | null;
  readonly look: Vec3 | null;
  readonly up: Vec3 | null;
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
  up: null,
  progress: 0,
  stretch: 0,
  speed: 0,
  justLaunched: false,
  justExitedTransit: false,
  finished: false,
};

function offsetBetween(from: Position, to: Position): Vec3 {
  return [
    (to.cell[0] - from.cell[0]) * LIGHT_YEAR + (to.local[0] - from.local[0]),
    (to.cell[1] - from.cell[1]) * LIGHT_YEAR + (to.local[1] - from.local[1]),
    (to.cell[2] - from.cell[2]) * LIGHT_YEAR + (to.local[2] - from.local[2]),
  ];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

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

// Rodrigues' rotation of unit vector `v` around unit `axis` by `angle` radians.
function rotateAroundAxis(v: Vec3, axis: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = cross(axis, v);
  const d = dot(axis, v);
  return normalized([
    v[0] * c + k[0] * s + axis[0] * d * (1 - c),
    v[1] * c + k[1] * s + axis[1] * d * (1 - c),
    v[2] * c + k[2] * s + axis[2] * d * (1 - c),
  ]);
}

function slerpDirection(from: Vec3, to: Vec3, t: number): Vec3 {
  const s = clamp01(t);
  const cosTheta = Math.min(1, Math.max(-1, dot(from, to)));
  if (cosTheta > 0.99995) {
    return normalized([
      from[0] + (to[0] - from[0]) * s,
      from[1] + (to[1] - from[1]) * s,
      from[2] + (to[2] - from[2]) * s,
    ]);
  }
  if (cosTheta < -0.9999) {
    const ref: Vec3 = Math.abs(from[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const ortho = normalized(cross(from, ref));
    return rotateAroundAxis(from, ortho, Math.PI * s);
  }
  const theta = Math.acos(cosTheta);
  const sinTheta = Math.sin(theta);
  const a = Math.sin((1 - s) * theta) / sinTheta;
  const b = Math.sin(s * theta) / sinTheta;
  return normalized([from[0] * a + to[0] * b, from[1] * a + to[1] * b, from[2] * a + to[2] * b]);
}

function standoffFor(target: Body): number {
  if (target.kind === "nebula") {
    return 1.2 * target.radius;
  }
  return viewingDistance(target);
}

function visualScaleFor(target: Body): number {
  switch (target.kind) {
    case "star":
      return target.radius;
    case "planet":
      return (target.ring ? target.ring.outer : 1) * target.radius;
    case "black-hole":
      return (target.disk?.outer ?? 6) * target.radius;
    case "nebula":
      return target.radius;
  }
}

// Handoff radius where transit yields cleanly to long-glide deceleration while the target is already visible.
function dropDistanceFor(target: Body, finalStandoff: number, totalDistance: number): number {
  const scale = visualScaleFor(target);
  let raw: number;
  switch (target.kind) {
    case "star":
      raw = 28 * scale;
      break;
    case "planet":
      raw = 18 * scale;
      break;
    case "black-hole":
      raw = 48 * target.radius;
      break;
    case "nebula":
      raw = Math.max(finalStandoff * 6, 12 * scale);
      break;
  }
  return Math.min(totalDistance * 0.85, Math.max(finalStandoff * 1.5, raw));
}

function arrivalFrame(target: Body, startAxis: Vec3): { readonly finalAxis: Vec3; readonly arrivalUp: Vec3 | null } {
  if (target.kind === "black-hole" && target.disk) {
    const normal = normalized(target.disk.normal);
    const along = dot(startAxis, normal);
    let proj: Vec3 = [
      startAxis[0] - normal[0] * along,
      startAxis[1] - normal[1] * along,
      startAxis[2] - normal[2] * along,
    ];
    if (Math.hypot(...proj) < 1e-4) {
      const ref: Vec3 = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      proj = cross(normal, ref);
    }
    const horiz = normalized(proj);
    const finalAxis = normalized([
      horiz[0] + normal[0] * 0.023,
      horiz[1] + normal[1] * 0.023,
      horiz[2] + normal[2] * 0.023,
    ]);
    const look: Vec3 = [-finalAxis[0], -finalAxis[1], -finalAxis[2]];
    const side = normalized(cross(look, normal));
    const camUp = normalized(cross(side, look));
    return {
      finalAxis,
      arrivalUp: rotateAroundAxis(camUp, look, 0.017),
    };
  }
  return { finalAxis: startAxis, arrivalUp: null };
}

// Reconstruct the centre locally. Adding an interstellar offset loses kilometres at stellar-mass holes.
function centreOf(target: Body, time: number): Position {
  if (target.kind === "planet") {
    return translate(positionAt(target.star.ly), planetOffset(target, time));
  }
  const centre = positionAt(target.ly);
  return target.kind === "nebula" ? translate(centre, target.localOffset) : centre;
}

export function warpDestination(start: Position, target: Body, time: number): Position | null {
  const offset = offsetOf(target, start, time);
  const distance = Math.hypot(offset[0], offset[1], offset[2]);
  if (distance < MIN_WARP_DISTANCE) {
    return null;
  }
  const finalStandoff = standoffFor(target);
  if (distance <= finalStandoff) {
    return null;
  }
  const startAxis = normalized([-offset[0], -offset[1], -offset[2]]);
  const { finalAxis } = arrivalFrame(target, startAxis);
  const targetCenter = centreOf(target, time);
  return translate(targetCenter, [
    finalAxis[0] * finalStandoff,
    finalAxis[1] * finalStandoff,
    finalAxis[2] * finalStandoff,
  ]);
}

function transitStretch(progress: number): number {
  return 0.16 + 0.84 * smoothstep(progress / 0.28) - 0.42 * smoothstep((progress - 0.3) / 0.7);
}

interface ActiveWarp {
  phase: Exclude<WarpPhase, "idle">;
  elapsed: number;
  cancelledAt: number | null;
  targetCenter: Position;
  startAxis: Vec3;
  finalAxis: Vec3;
  arrivalUp: Vec3 | null;
  logStart: number;
  logDrop: number;
  logFinal: number;
  finalStandoff: number;
  exitDuration: number;
  lastPosition: Position;
  readonly target: Body;
}

// State machine governing interstellar warp jumps with continuous log-space arrival glides.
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
    const offset = offsetOf(target, start, time);
    const totalDistance = Math.hypot(offset[0], offset[1], offset[2]);
    const finalStandoff = standoffFor(target);
    if (totalDistance < MIN_WARP_DISTANCE || totalDistance <= finalStandoff) {
      return false;
    }
    const targetCenter = centreOf(target, time);
    const startAxis = normalized([-offset[0], -offset[1], -offset[2]]);
    const { finalAxis, arrivalUp } = arrivalFrame(target, startAxis);
    const dropDistance = dropDistanceFor(target, finalStandoff, totalDistance);

    this.#state = {
      phase: "charge",
      elapsed: 0,
      cancelledAt: null,
      targetCenter,
      startAxis,
      finalAxis,
      arrivalUp,
      logStart: Math.log(totalDistance),
      logDrop: Math.log(dropDistance),
      logFinal: Math.log(finalStandoff),
      finalStandoff,
      exitDuration: target.kind === "black-hole" ? BLACK_HOLE_EXIT_SECONDS : EXIT_SECONDS,
      lastPosition: start,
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
      s.cancelledAt = s.elapsed / TRANSIT_SECONDS;
      s.phase = "exit";
      s.elapsed = 0;
    }
  }

  step(
    currentPosition: Position,
    {
      dt,
      time,
      speedMultiplier = 1,
    }: {
      dt: number;
      time: number;
      speedMultiplier?: number;
    },
  ): WarpStep {
    const s = this.#state;
    if (!s) {
      return IDLE_STEP;
    }
    const rate = Math.max(0.5, speedMultiplier);
    const approachingHole = s.target.kind === "black-hole";
    if (s.target.kind === "planet") {
      s.targetCenter = centreOf(s.target, time);
    }
    s.elapsed += dt * rate;
    s.lastPosition = currentPosition;

    const initialLook: Vec3 = [-s.startAxis[0], -s.startAxis[1], -s.startAxis[2]];
    const finalLook: Vec3 = [-s.finalAxis[0], -s.finalAxis[1], -s.finalAxis[2]];

    if (s.phase === "charge") {
      if (s.elapsed >= CHARGE_SECONDS) {
        const offset = offsetBetween(currentPosition, s.targetCenter);
        const currentDist = Math.hypot(offset[0], offset[1], offset[2]);
        if (currentDist > s.finalStandoff) {
          s.logStart = Math.log(currentDist);
          s.startAxis = normalized([-offset[0], -offset[1], -offset[2]]);
        }
        s.phase = "transit";
        s.elapsed = 0;
        return {
          phase: "transit",
          active: true,
          position: currentPosition,
          look: initialLook,
          up: null,
          progress: 0,
          stretch: 0.16,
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
        look: initialLook,
        up: null,
        progress,
        stretch: 0.16 * smoothstep(progress),
        speed: 0,
        justLaunched: false,
        justExitedTransit: false,
        finished: false,
      };
    }

    if (s.phase === "transit") {
      const progress = clamp01(s.elapsed / TRANSIT_SECONDS);
      const inv = 1 - progress;
      // Cubic Hermite in log distance. Launch at rest and match the exit
      // glide's incoming speed instead of coming to a second stop.
      const span = s.logStart - s.logDrop;
      const endSlope = Math.min(3 * span, ((s.logDrop - s.logFinal) * 2.5 * TRANSIT_SECONDS) / s.exitDuration);
      const d = Math.exp(s.logStart - span * smoothstep(progress) + endSlope * progress * progress * inv);
      const axis = slerpDirection(s.startAxis, s.finalAxis, smoothstep(progress / 0.65));
      const look: Vec3 = [-axis[0], -axis[1], -axis[2]];
      const up = progress > 0.25 ? s.arrivalUp : null;
      const position = translate(s.targetCenter, [axis[0] * d, axis[1] * d, axis[2] * d]);
      s.lastPosition = position;

      if (progress >= 1) {
        s.phase = "exit";
        s.elapsed = 0;
        const dLogDt = ((s.logDrop - s.logFinal) * 2.5) / s.exitDuration;
        return {
          phase: "exit",
          active: true,
          position,
          look: finalLook,
          up: s.arrivalUp,
          progress: 0,
          stretch: 0.58,
          speed: d * dLogDt * rate,
          justLaunched: false,
          justExitedTransit: true,
          shroud: approachingHole ? { fog: 1, clear: 0 } : undefined,
          finished: false,
        };
      }

      const dLogDt = (6 * span * progress * inv + endSlope * progress * (3 * progress - 2)) / TRANSIT_SECONDS;
      return {
        phase: "transit",
        active: true,
        position,
        look,
        up,
        progress,
        stretch: transitStretch(progress),
        shroud: approachingHole ? { fog: smoothstep(progress), clear: 0 } : undefined,
        speed: d * dLogDt * rate,
        justLaunched: false,
        justExitedTransit: false,
        finished: false,
      };
    }

    if (s.cancelledAt !== null) {
      const progress = clamp01(s.elapsed / CANCEL_EXIT_SECONDS);
      const fade = 1 - smoothstep(progress);
      if (progress >= 1) {
        const stoppedAt = s.lastPosition;
        this.#state = null;
        return {
          phase: "idle",
          active: false,
          position: stoppedAt,
          look: finalLook,
          up: null,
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
        position: s.lastPosition,
        look: finalLook,
        up: null,
        progress,
        stretch: transitStretch(s.cancelledAt) * fade,
        shroud: approachingHole ? { fog: smoothstep(s.cancelledAt) * fade, clear: 0 } : undefined,
        speed: 0,
        justLaunched: false,
        justExitedTransit: false,
        finished: false,
      };
    }

    const progress = clamp01(s.elapsed / s.exitDuration);
    const inv = 1 - progress;
    const eased = 1 - inv ** 2.5;
    const d = Math.exp(s.logDrop + (s.logFinal - s.logDrop) * eased);
    const position = translate(s.targetCenter, [s.finalAxis[0] * d, s.finalAxis[1] * d, s.finalAxis[2] * d]);
    s.lastPosition = position;
    const stretch = 0.58 * (1 - smoothstep(progress / 0.42));
    const dLogDt = ((s.logDrop - s.logFinal) * 2.5 * inv ** 1.5) / s.exitDuration;
    const speed = d * dLogDt * rate;

    if (progress >= 1) {
      const finalPos = translate(s.targetCenter, [
        s.finalAxis[0] * s.finalStandoff,
        s.finalAxis[1] * s.finalStandoff,
        s.finalAxis[2] * s.finalStandoff,
      ]);
      const up = s.arrivalUp;
      this.#state = null;
      return {
        phase: "idle",
        active: false,
        position: finalPos,
        look: finalLook,
        up,
        progress: 1,
        stretch: 0,
        speed: 0,
        justLaunched: false,
        justExitedTransit: false,
        finished: true,
      };
    }

    const clear = smoothstep((progress - 0.4) / 0.6);
    return {
      phase: "exit",
      active: true,
      position,
      shroud: approachingHole ? { fog: 1 - clear, clear } : undefined,
      look: finalLook,
      up: s.arrivalUp,
      progress,
      stretch,
      speed,
      justLaunched: false,
      justExitedTransit: false,
      finished: false,
    };
  }
}
