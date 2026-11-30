import type { Vec3 } from "../universe/position.ts";
import { SPEED_OF_LIGHT } from "../universe/units.ts";

// Head to foot, in metres, for the stretch a person would feel.
const BODY_LENGTH = 2;
// The optional pull moves the ship toward a hole by at most this fraction of its clearance per second, well
// under what the governor lets the ship fly away with, so the pilot can always leave.
const PULL_RATE = 0.15;
// Within this many horizon radii the pull is at full strength; farther out it fades with the square of the
// distance, the way gravity does, then tapers to zero cleanly past the cutoff so distant supermassive holes
// never drag ships across interstellar space.
const PULL_REACH = 20;
export const PULL_FADE_START_RADII = 250;
export const PULL_CUTOFF_RADII = 500;
export const MAX_PULL_SPEED = 4e7;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export interface Feel {
  // The thrust needed to hover in place, in metres per second squared.
  readonly gravity: number;
  // How much harder the tide pulls on a person's feet than on their head, in metres per second squared.
  readonly stretch: number;
}

// What hovering `distance` metres from the centre of a black hole with horizon radius `radius` would feel
// like. Both follow the Schwarzschild metric for an observer holding still: hovering takes GM / (r² √(1 −
// r_s / r)), which runs to infinity at the horizon, and the radial tide is exactly 2GM / r³.
export function hoverFeel(radius: number, distance: number): Feel {
  const gm = (radius * SPEED_OF_LIGHT * SPEED_OF_LIGHT) / 2;
  const redshift = 1 - radius / distance;
  return {
    gravity: redshift > 0 ? gm / (distance * distance * Math.sqrt(redshift)) : Infinity,
    stretch: (2 * gm * BODY_LENGTH) / distance ** 3,
  };
}

// A gentle drift, in metres per second, toward a hole `offset` metres away: far gentler than real gravity,
// but it grows as the ship closes in and dies away at the hole's safe radius, so it never pulls the ship in.
export function pullOf(offset: Vec3, radius: number, safeRadius: number): Vec3 {
  const distance = Math.hypot(offset[0], offset[1], offset[2]);
  const clearance = distance - safeRadius;
  const radii = distance / radius;
  if (clearance <= 0 || radii >= PULL_CUTOFF_RADII) {
    return [0, 0, 0];
  }
  const reach = Math.min(1, (PULL_REACH * radius) / distance);
  const fade = radii <= PULL_FADE_START_RADII ? 1 : smoothstep(PULL_CUTOFF_RADII, PULL_FADE_START_RADII, radii);
  const speed = Math.min(PULL_RATE * clearance * reach * reach * fade, MAX_PULL_SPEED);
  return [(offset[0] / distance) * speed, (offset[1] / distance) * speed, (offset[2] / distance) * speed];
}

// Normalized proximity dread [0, 1] rising logarithmically from 300 horizon radii down to 2.8.
export function blackHoleDread(radii: number): number {
  if (radii >= 300) {
    return 0;
  }
  if (radii <= 2.8) {
    return 1;
  }
  const t = (Math.log10(300) - Math.log10(radii)) / (Math.log10(300) - Math.log10(2.8));
  return t * t * (3 - 2 * t);
}
