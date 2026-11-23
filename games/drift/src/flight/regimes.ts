// Three-gear altitude-scaled spacecraft drive: Normal, Pulse Drive, and Hyperdrive.

export type ManualGear = "normal" | "pulse";
export type FlightGear = ManualGear | "hyperdrive";

export interface DriveOptions {
  // Normalized throttle in [0, 1].
  readonly throttle: number;
  readonly gear: ManualGear;
  readonly boost: boolean;
  // Clearance in metres from the ship to the nearest body surface (Infinity in open space).
  readonly nearestClearance: number;
}

const NORMAL_MIN_CAP = 1_500;
const NORMAL_MAX_CAP = 8e7;
const NORMAL_CLEARANCE_FACTOR = 0.32;
const BOOST_MULTIPLIER = 2.6;

const PULSE_MIN_CAP = 2e5;
const PULSE_MAX_CAP = 1.8e9;
const PULSE_CLEARANCE_FACTOR = 0.85;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function nextManualGear(gear: ManualGear): ManualGear {
  return gear === "normal" ? "pulse" : "normal";
}

export function stepThrottlePercent(current: number, delta: number): number {
  return clamp(current + delta, 0, 1);
}

// Commanded speed in metres per second: automatically scales to clearance from the nearest gravity well
// so low-orbit flight feels weighty and monumental while open-system transit stays brisk.
export function driveSpeed(options: DriveOptions): number {
  const throttle = clamp(options.throttle, 0, 1);
  if (throttle <= 0) {
    return 0;
  }
  const clearance = Number.isFinite(options.nearestClearance) ? Math.max(1_000, options.nearestClearance) : 1e12;
  if (options.gear === "pulse") {
    const cap = clamp(PULSE_CLEARANCE_FACTOR * clearance, PULSE_MIN_CAP, PULSE_MAX_CAP);
    return throttle * cap;
  }
  const baseCap = clamp(NORMAL_CLEARANCE_FACTOR * clearance, NORMAL_MIN_CAP, NORMAL_MAX_CAP);
  return throttle * baseCap * (options.boost ? BOOST_MULTIPLIER : 1);
}
