import { ASTRONOMICAL_UNIT, LIGHT_YEAR, SPEED_OF_LIGHT, STANDARD_GRAVITY } from "./universe/units.ts";

const GROUPED = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const LARGE_UNITS: readonly [number, string][] = [
  [1e15, "quadrillion"],
  [1e12, "trillion"],
  [1e9, "billion"],
  [1e6, "million"],
];

// A positive number for the HUD with about three significant figures, in words past a million.
export function formatQuantity(value: number): string {
  for (const [size, word] of LARGE_UNITS) {
    if (value >= size) {
      const scaled = value / size;
      return `${scaled < 10 ? scaled.toFixed(1) : GROUPED.format(scaled)} ${word}`;
    }
  }
  if (value < 10) {
    return value.toFixed(2);
  }
  if (value < 100) {
    return value.toFixed(1);
  }
  return GROUPED.format(value);
}

export function formatDistance(metres: number): string {
  if (metres < 1000) {
    return `${Math.round(metres)} m`;
  }
  if (metres < 0.1 * ASTRONOMICAL_UNIT) {
    return `${formatQuantity(metres / 1000)} km`;
  }
  if (metres < 0.1 * LIGHT_YEAR) {
    return `${formatQuantity(metres / ASTRONOMICAL_UNIT)} AU`;
  }
  return `${formatQuantity(metres / LIGHT_YEAR)} ly`;
}

// An acceleration in metres per second squared, in multiples of Earth's gravity.
export function formatAcceleration(metresPerSecondSquared: number): string {
  const g = metresPerSecondSquared / STANDARD_GRAVITY;
  return g < 0.01 ? "under 0.01 g" : `${formatQuantity(g)} g`;
}

export function formatSpeed(metresPerSecond: number): string {
  if (metresPerSecond < 1000) {
    return `${Math.round(metresPerSecond)} m/s`;
  }
  if (metresPerSecond < 0.01 * SPEED_OF_LIGHT) {
    return `${formatQuantity(metresPerSecond / 1000)} km/s`;
  }
  if (metresPerSecond < 1e6 * SPEED_OF_LIGHT) {
    return `${formatQuantity(metresPerSecond / SPEED_OF_LIGHT)} c`;
  }
  return `${formatQuantity(metresPerSecond / LIGHT_YEAR)} ly/s`;
}
