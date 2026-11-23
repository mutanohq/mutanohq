import type { BlackHole, Star } from "../universe/bodies.ts";
import { offsetTo, type Position, type Vec3 } from "../universe/position.ts";
import { LIGHT_YEAR } from "../universe/units.ts";

// Flux, in solar luminosities per square light-year, at which the ship starts to catch light, and at which
// it is fully lit. The eye adapts, so a ship in a planetary system is lit the same around any star, while
// between stars it is a silhouette with a glint on one side.
const DARK_FLUX = 1e-3;
const FULL_FLUX = 1e4;
// Radians of sky a source must span to light the ship as a broad glow rather than a point. A disk wrapped
// around the ship lit as a point gives the hull a pinpoint glint that the bloom swells into a blob.
const BROAD_ANGLE = 0.15;

export interface ShipLight {
  // Unit vector from the ship toward the source.
  readonly direction: Vec3;
  readonly color: Vec3;
  // From 0 to 1.
  readonly strength: number;
  // Whether the source spans enough sky to light the ship softly from its whole side.
  readonly broad: boolean;
}

interface Source {
  readonly ly: Vec3;
  readonly luminosity: number;
  readonly color: Vec3;
  // Radius in metres.
  readonly extent: number;
}

// The light the ship is lit by: the source giving it the most flux, stars and glowing black-hole disks
// alike. Null when nothing shines.
export function lightOnShip(position: Position, stars: readonly Star[], holes: readonly BlackHole[]): ShipLight | null {
  const sources: Source[] = stars.map((star) => ({
    ly: star.ly,
    luminosity: star.luminosity,
    color: star.color,
    extent: star.radius,
  }));
  for (const hole of holes) {
    if (hole.disk) {
      sources.push({
        ly: hole.ly,
        luminosity: hole.disk.luminosity,
        color: hole.color,
        extent: hole.disk.outer * hole.radius,
      });
    }
  }
  let found: { offset: Vec3; flux: number; source: Source } | null = null;
  for (const source of sources) {
    const offset = offsetTo(position, source.ly);
    const distanceLy = Math.hypot(offset[0], offset[1], offset[2]) / LIGHT_YEAR;
    const flux = source.luminosity / (distanceLy * distanceLy);
    if (flux > 0 && (!found || flux > found.flux)) {
      found = { offset, flux, source };
    }
  }
  if (!found) {
    return null;
  }
  const length = Math.hypot(found.offset[0], found.offset[1], found.offset[2]);
  const t = (Math.log10(found.flux) - Math.log10(DARK_FLUX)) / (Math.log10(FULL_FLUX) - Math.log10(DARK_FLUX));
  return {
    direction: [found.offset[0] / length, found.offset[1] / length, found.offset[2] / length],
    color: found.source.color,
    strength: Math.min(1, Math.max(0, t)),
    broad: found.source.extent / length > BROAD_ANGLE,
  };
}
