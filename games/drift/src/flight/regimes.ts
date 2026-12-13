import { LIGHT_YEAR } from "../universe/units.ts";

// Three-gear altitude-scaled spacecraft drive: Normal, Pulse Drive (+ deep-space Supercruise), and Hyperdrive.

export type ManualGear = "normal" | "pulse";
export type FlightGear = ManualGear | "hyperdrive";

export interface DriveOptions {
  // Normalized throttle in [0, 1].
  readonly throttle: number;
  readonly gear: ManualGear;
  readonly boost: boolean;
  // Clearance in metres from the ship to the nearest body surface (Infinity in open space).
  readonly nearestClearance: number;
  // Optional continuous envelope levels in [0, 1] for smooth acceleration and deceleration.
  readonly boostLevel?: number;
  readonly pulseLevel?: number;
  readonly supercruiseLevel?: number;
}

export interface DriveEnvelope {
  readonly boostLevel: number;
  readonly pulseLevel: number;
  readonly supercruiseLevel: number;
  readonly supercruiseTime: number;
}

export interface DriveEnvelopeInput {
  readonly gear: ManualGear;
  readonly throttle: number;
  readonly boost: boolean;
  readonly nearestClearance: number;
  readonly active: boolean;
}

export const INITIAL_DRIVE_ENVELOPE: DriveEnvelope = {
  boostLevel: 0,
  pulseLevel: 0,
  supercruiseLevel: 0,
  supercruiseTime: 0,
};

const NORMAL_MIN_CAP = 1_500;
const NORMAL_MAX_CAP = 8e7;
const NORMAL_CLEARANCE_FACTOR = 0.32;
const BOOST_MULTIPLIER = 2.6;

const PULSE_MIN_CAP = 2e5;
const PULSE_MAX_CAP = 1.8e9;
const PULSE_CLEARANCE_FACTOR = 0.85;

// Above this clearance (~35M km), sustained Pulse Drive escalates smoothly into interstellar Supercruise.
export const SUPERCRUISE_CLEARANCE = 3.5e10;
const SUPERCRUISE_MAX_CAP = 2.5 * LIGHT_YEAR;
const SUPERCRUISE_APPROACH_RATE = 0.65;
const SUPERCRUISE_RAMP_SECONDS = 6.5;
const SUPERCRUISE_DECAY_SECONDS = 2.2;

const BOOST_UP_RATE = 3.0;
const BOOST_DOWN_RATE = 4.2;
const PULSE_UP_RATE = 0.95;
const PULSE_DOWN_RATE = 2.4;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function smoothstep(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

function moveToward(current: number, target: number, rate: number, dt: number): number {
  const step = rate * Math.max(0, dt);
  if (Math.abs(target - current) <= step) {
    return target;
  }
  return current + Math.sign(target - current) * step;
}

export function nextManualGear(gear: ManualGear): ManualGear {
  return gear === "normal" ? "pulse" : "normal";
}

export function stepThrottlePercent(current: number, delta: number): number {
  return clamp(current + delta, 0, 1);
}

// Advances boost, pulse ignition, and deep-space Supercruise envelopes smoothly over `dt` seconds.
export function stepDriveEnvelope(state: DriveEnvelope, input: DriveEnvelopeInput, dt: number): DriveEnvelope {
  const boostTarget = input.active && input.gear === "normal" && input.throttle > 0 && input.boost ? 1 : 0;
  const pulseTarget = input.active && input.gear === "pulse" && input.throttle > 0 ? 1 : 0;
  const boostLevel = moveToward(
    state.boostLevel,
    boostTarget,
    boostTarget > state.boostLevel ? BOOST_UP_RATE : BOOST_DOWN_RATE,
    dt,
  );
  const pulseLevel = moveToward(
    state.pulseLevel,
    pulseTarget,
    pulseTarget > state.pulseLevel ? PULSE_UP_RATE : PULSE_DOWN_RATE,
    dt,
  );

  const deepSpace =
    pulseTarget > 0 && input.throttle > 0.25 && pulseLevel > 0.6 && input.nearestClearance > SUPERCRUISE_CLEARANCE;

  const supercruiseTime = deepSpace
    ? Math.min(SUPERCRUISE_RAMP_SECONDS, state.supercruiseTime + dt)
    : Math.max(0, state.supercruiseTime - dt * (SUPERCRUISE_RAMP_SECONDS / SUPERCRUISE_DECAY_SECONDS));
  const supercruiseLevel = smoothstep(supercruiseTime / SUPERCRUISE_RAMP_SECONDS);

  return { boostLevel, pulseLevel, supercruiseLevel, supercruiseTime };
}

// Commanded speed in metres per second: automatically scales to clearance from the nearest gravity well
// so low-orbit flight feels weighty and monumental while sustained open-space Pulse escalates into Supercruise.
export function driveSpeed(options: DriveOptions): number {
  const throttle = clamp(options.throttle, 0, 1);
  if (throttle <= 0) {
    return 0;
  }
  const clearance = Number.isFinite(options.nearestClearance) ? Math.max(1_000, options.nearestClearance) : 1e16;
  const boostLevel = clamp(options.boostLevel ?? (options.boost ? 1 : 0), 0, 1);
  const pulseLevel = clamp(options.pulseLevel ?? (options.gear === "pulse" ? 1 : 0), 0, 1);
  const supercruiseLevel = clamp(options.supercruiseLevel ?? 0, 0, 1);

  const baseCap = clamp(NORMAL_CLEARANCE_FACTOR * clearance, NORMAL_MIN_CAP, NORMAL_MAX_CAP);
  const normalSpeed = throttle * baseCap * (1 + (BOOST_MULTIPLIER - 1) * boostLevel);

  const pulseSystemCap = clamp(PULSE_CLEARANCE_FACTOR * clearance, PULSE_MIN_CAP, PULSE_MAX_CAP);
  let pulseCap = pulseSystemCap;
  if (supercruiseLevel > 0 && clearance > SUPERCRUISE_CLEARANCE) {
    // Reserve braking distance even while the ignition envelope is still at full power.
    const room = options.nearestClearance - SUPERCRUISE_CLEARANCE;
    const maxCap = Math.min(
      SUPERCRUISE_MAX_CAP,
      pulseSystemCap + SUPERCRUISE_APPROACH_RATE * room * smoothstep(room / SUPERCRUISE_CLEARANCE),
    );
    pulseCap = Math.exp(
      Math.log(pulseSystemCap) + (Math.log(maxCap) - Math.log(pulseSystemCap)) * smoothstep(supercruiseLevel),
    );
  }
  const pulseSpeed = throttle * pulseCap;

  if (pulseLevel <= 0.001) {
    return normalSpeed;
  }
  if (pulseLevel >= 0.999) {
    return pulseSpeed;
  }
  const logNormal = Math.log(Math.max(1, normalSpeed));
  const logPulse = Math.log(Math.max(1, pulseSpeed));
  return Math.exp(logNormal + (logPulse - logNormal) * smoothstep(pulseLevel));
}
