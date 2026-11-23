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

export interface ShipPlanetBody {
  // Vector from the ship to the planet's centre, in metres.
  readonly offset: Vec3;
  readonly radius: number;
  readonly color: Vec3;
  // Unit vector from the planet toward its host star.
  readonly starDirection: Vec3;
}

export interface PlanetShine {
  // Unit vector from the ship toward the planet casting reflected light.
  readonly direction: Vec3;
  readonly color: Vec3;
  // From 0 to 1.
  readonly strength: number;
}

export interface ShipLight {
  // Unit vector from the ship toward the primary light source.
  readonly direction: Vec3;
  readonly color: Vec3;
  // From 0 to 1.
  readonly strength: number;
  // Whether the source spans enough sky to light the ship softly from its whole side.
  readonly broad: boolean;
  // Direct starlight factor after planetary eclipse occlusion: 0 in full umbra, 1 unoccluded.
  readonly eclipse: number;
  // Reflected planet-shine from the most prominent lit world nearby, if noticeable.
  readonly planetShine: PlanetShine | null;
}

interface Source {
  readonly ly: Vec3;
  readonly luminosity: number;
  readonly color: Vec3;
  // Radius in metres.
  readonly extent: number;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function eclipseFactor(
  sourceDir: Vec3,
  sourceDist: number,
  sourceExtent: number,
  planets: readonly ShipPlanetBody[],
): number {
  const starAngular = Math.max(1e-5, Math.min(0.5, sourceExtent / Math.max(sourceDist, 1)));
  let eclipse = 1;
  for (const planet of planets) {
    const [px, py, pz] = planet.offset;
    const distance = Math.hypot(px, py, pz);
    if (distance <= 0 || distance >= sourceDist) {
      continue;
    }
    const along = px * sourceDir[0] + py * sourceDir[1] + pz * sourceDir[2];
    if (along <= 0) {
      continue;
    }
    const missSq = Math.max(0, distance * distance - along * along);
    const theta = Math.atan2(Math.sqrt(missSq), along);
    const planetAngular = Math.asin(Math.min(1, planet.radius / distance));
    const inner = planetAngular - starAngular;
    const outer = planetAngular + starAngular;
    if (theta <= inner) {
      return 0;
    }
    if (theta < outer) {
      eclipse = Math.min(eclipse, smoothstep(inner, outer, theta));
    }
  }
  return eclipse;
}

function dominantPlanetShine(planets: readonly ShipPlanetBody[]): PlanetShine | null {
  let best: PlanetShine | null = null;
  for (const planet of planets) {
    const [px, py, pz] = planet.offset;
    const distance = Math.hypot(px, py, pz);
    if (distance <= 0) {
      continue;
    }
    const toPlanet: Vec3 = [px / distance, py / distance, pz / distance];
    // Vector from planet toward ship is `-toPlanet`.
    const phase =
      (1 -
        (toPlanet[0] * planet.starDirection[0] +
          toPlanet[1] * planet.starDirection[1] +
          toPlanet[2] * planet.starDirection[2])) *
      0.5;
    const solid = Math.min(1, (planet.radius / Math.max(distance, planet.radius)) ** 2);
    const strength = Math.min(0.65, solid * phase * 0.9);
    if (strength > 0.005 && (!best || strength > best.strength)) {
      best = { direction: toPlanet, color: planet.color, strength };
    }
  }
  return best;
}

// The light the ship is lit by: the source giving it the most flux, planetary eclipse occlusion, and nearby
// planet-shine bounce light. Null when nothing shines.
export function lightOnShip(
  position: Position,
  stars: readonly Star[],
  holes: readonly BlackHole[],
  planets: readonly ShipPlanetBody[] = [],
): ShipLight | null {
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
  const direction: Vec3 = [found.offset[0] / length, found.offset[1] / length, found.offset[2] / length];
  const t = (Math.log10(found.flux) - Math.log10(DARK_FLUX)) / (Math.log10(FULL_FLUX) - Math.log10(DARK_FLUX));
  const eclipse = eclipseFactor(direction, length, found.source.extent, planets);
  return {
    direction,
    color: found.source.color,
    strength: Math.min(1, Math.max(0, t)),
    broad: found.source.extent / length > BROAD_ANGLE,
    eclipse,
    planetShine: dominantPlanetShine(planets),
  };
}
