// Development only: `?place=` starts the ship next to something to look at, so a change to how it is drawn
// can be checked without flying there. main.ts reads it only under `import.meta.env.DEV`, so production
// builds leave it out.
//
//   ?place=hole:12          12 horizon radii from the nearest black hole with a disk, a little above it
//   ?place=hole:12:0.05     the same, with the disk seen nearly edge-on (0) or from above (2 or more)
//   ?place=bare-hole:12     the nearest black hole without a disk
//   ?place=planet:gas-giant:1.05   1.05 radii from the nearest planet of that type, on its day side
//   ?place=star:3           3 radii from the nearest star
//   ?place=nebula           at the outer edge of a volumetric nebula looking into its filaments

import type { Ship } from "./flight/ship.ts";
import { type Planet, planetOffset, type PlanetType } from "./universe/planets.ts";
import { offsetTo, type Position, positionAt, translate, type Vec3 } from "./universe/position.ts";
import type { UniverseSource } from "./universe/source.ts";
import { nearestStars } from "./universe/star-search.ts";

const PLANET_TYPES: readonly PlanetType[] = ["rocky", "lava", "ocean", "ice", "gas-giant", "ice-giant"];
// Stars searched, nearest first, for a planet of the asked type.
const PLANET_SEARCH = 400;

export interface Placement {
  readonly ship: Ship;
  readonly facing: Vec3;
  readonly up?: Vec3;
}

function normalized(vector: Vec3): Vec3 {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  return [vector[0] / length, vector[1] / length, vector[2] / length];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function rotateAroundAxis(v: Vec3, axis: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = cross(axis, v);
  const d = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2];
  return normalized([
    v[0] * c + k[0] * s + axis[0] * d * (1 - c),
    v[1] * c + k[1] * s + axis[1] * d * (1 - c),
    v[2] * c + k[2] * s + axis[2] * d * (1 - c),
  ]);
}

function at(centre: Position, direction: Vec3, distance: number, up?: Vec3): Placement {
  const unit = normalized(direction);
  const position = translate(centre, [unit[0] * distance, unit[1] * distance, unit[2] * distance]);
  return { ship: { position, velocity: [0, 0, 0] }, facing: [-unit[0], -unit[1], -unit[2]], up };
}

function positiveNumber(text: string | undefined, fallback: number): number {
  const value = Number(text);
  return text !== undefined && Number.isFinite(value) && value > 0 ? value : fallback;
}

function nearestBy<T>(items: readonly T[], distance: (item: T) => number): T | undefined {
  let best: T | undefined;
  let bestDistance = Infinity;
  for (const item of items) {
    const d = distance(item);
    if (d < bestDistance) {
      bestDistance = d;
      best = item;
    }
  }
  return best;
}

// The placement `?place=` asks for, or null when it asks for none. Throws when it names something unknown or
// out of reach, which shows on the developer's console.
export function devPlacement(
  universe: UniverseSource,
  from: Position,
  time: number,
  query: string | null,
): Placement | null {
  if (!query) {
    return null;
  }
  const [kind, first, second] = query.split(":");
  const distanceTo = (ly: Vec3): number => Math.hypot(...offsetTo(from, ly));

  if (kind === "hole" || kind === "bare-hole") {
    const holes = universe.blackHoles.filter((hole) => (kind === "hole") === (hole.disk !== null));
    const hole = nearestBy(holes, (candidate) => distanceTo(candidate.ly));
    if (!hole) {
      throw new Error(`place: no ${kind === "hole" ? "black hole with a disk" : "bare black hole"} in reach`);
    }
    const tilt = positiveNumber(second, 0.023);
    const normal = normalized(hole.disk?.normal ?? [0, 1, 0]);
    // A direction strictly orthogonal in the disk plane, then lifted toward the normal by `tilt`.
    const ref: Vec3 = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const side = normalized(cross(normal, ref));
    const direction: Vec3 = [side[0] + normal[0] * tilt, side[1] + normal[1] * tilt, side[2] + normal[2] * tilt];
    const look = normalized([-direction[0], -direction[1], -direction[2]]);
    const camSide = normalized(cross(look, normal));
    const camUp = normalized(cross(camSide, look));
    return at(
      positionAt(hole.ly),
      direction,
      positiveNumber(first, 10) * hole.radius,
      rotateAroundAxis(camUp, look, 0.017),
    );
  }

  if (kind === "star") {
    const star = nearestBy(universe.stars, (candidate) => distanceTo(candidate.ly));
    if (!star) {
      throw new Error("place: no star in reach");
    }
    return at(positionAt(star.ly), [0.3, 0.4, 0.87], positiveNumber(first, 3) * star.radius);
  }

  if (kind === "nebula") {
    const star = nearestBy(universe.stars, (candidate) => distanceTo(candidate.ly));
    if (!star) {
      throw new Error("place: no star in reach for nebula placement");
    }
    const nebula = universe.ensureNebula(star)[0]!;
    const centre = translate(positionAt(star.ly), nebula.localOffset);
    const direction = normalized([0.4, 0.25, 0.88]);
    return at(centre, direction, positiveNumber(first, 1.05) * nebula.radius);
  }

  if (kind === "planet") {
    const type = PLANET_TYPES.find((candidate) => candidate === first);
    if (!type) {
      throw new Error(`place: planet type must be one of ${PLANET_TYPES.join(", ")}`);
    }
    const stars = nearestStars(universe.stars, { from, limit: PLANET_SEARCH });
    let planet: Planet | undefined;
    for (const star of stars) {
      planet = universe.planetsOf(star).find((candidate) => candidate.type === type);
      if (planet) {
        break;
      }
    }
    if (!planet) {
      throw new Error(`place: no ${type} planet around the ${PLANET_SEARCH} nearest stars`);
    }
    // Planet positions move with time; place relative to where it is now, on the side facing its star.
    const centre = translate(positionAt(planet.star.ly), planetOffset(planet, time));
    const orbit = planetOffset(planet, time);
    const toStar = normalized([-orbit[0], -orbit[1], -orbit[2]]);
    const refUp: Vec3 = Math.abs(toStar[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const side = normalized(cross(toStar, refUp));
    const up = normalized(cross(side, toStar));
    const direction = normalized([
      0.45 * toStar[0] + 0.85 * side[0] + 0.25 * up[0],
      0.45 * toStar[1] + 0.85 * side[1] + 0.25 * up[1],
      0.45 * toStar[2] + 0.85 * side[2] + 0.25 * up[2],
    ]);
    return at(centre, direction, positiveNumber(second, 1.45) * planet.radius);
  }

  throw new Error(`place: unknown kind "${kind}"; use hole, bare-hole, planet, star, or nebula`);
}
