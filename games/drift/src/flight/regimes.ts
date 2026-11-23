// Travel regimes separating local orbital maneuvering, interplanetary cruise, and interstellar warp.

export type ManualRegime = "orbital" | "cruise";
export type TravelRegime = ManualRegime | "warp";

export const ORBITAL_MIN = 25;
export const ORBITAL_MAX = 5e5;
export const ORBITAL_DEFAULT = 2e4;

export const CRUISE_MIN = 5e5;
export const CRUISE_MAX = 5e12;
export const CRUISE_DEFAULT = 2e9;

export function initialManualSpeed(regime: ManualRegime): number {
  return regime === "orbital" ? 500 : 5e8;
}

export function regimeForSpeed(speed: number): ManualRegime {
  return speed > ORBITAL_MAX ? "cruise" : "orbital";
}

export function clampSpeedForRegime(speed: number, regime: ManualRegime): number {
  const min = regime === "orbital" ? ORBITAL_MIN : CRUISE_MIN;
  const max = regime === "orbital" ? ORBITAL_MAX : CRUISE_MAX;
  return Math.min(max, Math.max(min, speed));
}

export function nextManualRegime(regime: ManualRegime): ManualRegime {
  return regime === "orbital" ? "cruise" : "orbital";
}

// Adjusts speed setting by `factor`, jumping immediately to a responsive speed when starting from 0 and
// automatically bridging between orbital and cruise at their boundary.
export function stepThrottle(
  setting: number,
  regime: ManualRegime,
  factor: number,
): { readonly setting: number; readonly regime: ManualRegime } {
  if (factor === 1) {
    return { setting: clampSpeedForRegime(setting, regime), regime };
  }
  if (setting <= 0) {
    if (factor > 1) {
      return { setting: initialManualSpeed(regime), regime };
    }
    return { setting: 0, regime };
  }
  const base = Math.max(ORBITAL_MIN, setting);
  const next = Math.min(CRUISE_MAX, Math.max(ORBITAL_MIN, base * factor));
  if (regime === "orbital" && next > ORBITAL_MAX) {
    return { setting: next, regime: "cruise" };
  }
  if (regime === "cruise" && next < CRUISE_MIN) {
    return { setting: next, regime: "orbital" };
  }
  return { setting: clampSpeedForRegime(next, regime), regime };
}
