import type { Body } from "../universe/describe.ts";
import { type Planet, planetOffset } from "../universe/planets.ts";
import { offsetTo, type Position, type Vec3 } from "../universe/position.ts";
import type { UniverseSource } from "../universe/source.ts";
import { VISIBLE_FLUX } from "../universe/stars.ts";
import { LIGHT_YEAR } from "../universe/units.ts";
import { SYSTEM_RANGE } from "../universe/universe.ts";
import type { Obstacle } from "./governor.ts";
import { obstacleOf, offsetOf } from "./reach.ts";

// Stars are always checked out to this many light-years, more when the ship would cover more in a frame.
const STAR_RANGE = 0.5;

export interface Sighting {
  readonly body: Body;
  // From the ship to the body, in metres.
  readonly offset: Vec3;
}

// The bodies the ship must keep clear of this frame: stars it could reach within the frame or soon after,
// the planets around stars it is near, and every black hole in reach.
export function obstaclesAround(
  universe: UniverseSource,
  position: Position,
  time: number,
  travel: number,
): Obstacle[] {
  const range = Math.max(STAR_RANGE * LIGHT_YEAR, 2 * travel);
  const obstacles: Obstacle[] = [];
  for (const star of universe.stars) {
    const offset = offsetTo(position, star.ly);
    const distance = Math.hypot(offset[0], offset[1], offset[2]);
    if (distance > range) {
      continue;
    }
    obstacles.push(obstacleOf(star, offset));
    if (distance < SYSTEM_RANGE * LIGHT_YEAR) {
      for (const planet of universe.planetsOf(star)) {
        obstacles.push(obstacleOf(planet, offsetOf(planet, position, time)));
      }
    }
  }
  for (const hole of universe.blackHoles) {
    obstacles.push(obstacleOf(hole, offsetTo(position, hole.ly)));
  }
  return obstacles;
}

// How far the ship is carried in the `dt` seconds up to `time`, in metres: inside a planet's influence it
// moves with the planet along its orbit, as a ship orbiting the planet would, rather than holding still while
// the ground sweeps into it at tens of kilometres a second.
export function carriage(universe: UniverseSource, position: Position, time: number, dt: number): Vec3 {
  let carrier: Planet | null = null;
  let nearest = 1;
  for (const star of universe.stars) {
    if (Math.hypot(...offsetTo(position, star.ly)) > SYSTEM_RANGE * LIGHT_YEAR) {
      continue;
    }
    for (const planet of universe.planetsOf(star)) {
      const offset = offsetOf(planet, position, time);
      // How far into the planet's influence the ship is, from 0 at its centre to 1 at the edge.
      const depth = Math.hypot(...offset) / obstacleOf(planet, offset).influenceRadius;
      if (depth < nearest) {
        nearest = depth;
        carrier = planet;
      }
    }
  }
  if (!carrier) {
    return [0, 0, 0];
  }
  const before = planetOffset(carrier, time - dt);
  const after = planetOffset(carrier, time);
  return [after[0] - before[0], after[1] - before[1], after[2] - before[2]];
}

// Every body that can be seen from `position`: stars and planets bright enough to show, black holes that
// shine or bend the sky visibly. `pixelAngle` is the angle one pixel spans, in radians.
export function bodiesInSight(
  universe: UniverseSource,
  position: Position,
  time: number,
  pixelAngle: number,
): Sighting[] {
  const sightings: Sighting[] = [];
  const isVisible = (luminosity: number, radius: number, offset: Vec3): boolean => {
    const distance = Math.hypot(offset[0], offset[1], offset[2]);
    const distanceLy = distance / LIGHT_YEAR;
    return luminosity / (distanceLy * distanceLy) > VISIBLE_FLUX || radius / distance > pixelAngle;
  };
  for (const star of universe.stars) {
    const offset = offsetTo(position, star.ly);
    if (isVisible(star.luminosity, star.radius, offset)) {
      sightings.push({ body: star, offset });
    }
    if (Math.hypot(...offset) < SYSTEM_RANGE * LIGHT_YEAR) {
      for (const planet of universe.planetsOf(star)) {
        const planetOffset = offsetOf(planet, position, time);
        const reflected = (star.luminosity * planet.albedo * planet.radius ** 2) / (4 * planet.orbit ** 2);
        if (isVisible(reflected, planet.radius, planetOffset)) {
          sightings.push({ body: planet, offset: planetOffset });
        }
      }
      for (const nebula of universe.nebulaeOf(star)) {
        const nebulaOffset = offsetOf(nebula, position, time);
        const distance = Math.hypot(nebulaOffset[0], nebulaOffset[1], nebulaOffset[2]);
        if (distance > 0 && nebula.radius / distance > 0.008) {
          sightings.push({ body: nebula, offset: nebulaOffset });
        }
      }
    }
  }
  for (const hole of universe.blackHoles) {
    const offset = offsetTo(position, hole.ly);
    const einstein = Math.sqrt((2 * hole.radius) / Math.hypot(...offset));
    if (isVisible(hole.disk?.luminosity ?? 0, hole.radius, offset) || einstein > pixelAngle) {
      sightings.push({ body: hole, offset });
    }
  }
  return sightings;
}

// Minimum surface clearance in metres to the nearest star, planet, or black hole, for altitude-scaled drive.
export function nearestSurfaceClearance(universe: UniverseSource, position: Position, time: number): number {
  let nearest = Infinity;
  for (const star of universe.stars) {
    const offset = offsetTo(position, star.ly);
    const distance = Math.hypot(offset[0], offset[1], offset[2]);
    nearest = Math.min(nearest, Math.max(0, distance - star.radius));
    if (distance < SYSTEM_RANGE * LIGHT_YEAR) {
      for (const planet of universe.planetsOf(star)) {
        const pOffset = offsetOf(planet, position, time);
        const pDist = Math.hypot(pOffset[0], pOffset[1], pOffset[2]);
        nearest = Math.min(nearest, Math.max(0, pDist - planet.radius));
      }
    }
  }
  for (const hole of universe.blackHoles) {
    const offset = offsetTo(position, hole.ly);
    const distance = Math.hypot(offset[0], offset[1], offset[2]);
    nearest = Math.min(nearest, Math.max(0, distance - hole.radius));
  }
  return nearest;
}

// The sighting closest to the unit vector `forward`, if any lies within `maxAngle` radians of it.
export function nearestToAim(sightings: readonly Sighting[], forward: Vec3, maxAngle: number): Sighting | null {
  let best: Sighting | null = null;
  let bestCosine = Math.cos(maxAngle);
  for (const sighting of sightings) {
    const { offset } = sighting;
    const cosine =
      (offset[0] * forward[0] + offset[1] * forward[1] + offset[2] * forward[2]) /
      Math.hypot(offset[0], offset[1], offset[2]);
    if (cosine > bestCosine) {
      bestCosine = cosine;
      best = sighting;
    }
  }
  return best;
}

// Prefers the nearest foreground body whose visible disk contains the crosshair `forward`, falling back to
// angular proximity (`nearestToAim`) when the crosshair points at open space.
export function targetAtAim(sightings: readonly Sighting[], forward: Vec3, maxAngle: number): Sighting | null {
  let nearestHit: Sighting | null = null;
  let nearestDistance = Infinity;
  for (const sighting of sightings) {
    const { body, offset } = sighting;
    if (body.kind === "nebula") {
      continue;
    }
    const distance = Math.hypot(offset[0], offset[1], offset[2]);
    if (distance <= body.radius) {
      continue;
    }
    const cosine = Math.min(
      1,
      Math.max(-1, (offset[0] * forward[0] + offset[1] * forward[1] + offset[2] * forward[2]) / distance),
    );
    const angle = Math.acos(cosine);
    const diskAngle = Math.asin(Math.min(1, body.radius / distance)) * 1.15;
    if (angle <= diskAngle && distance < nearestDistance) {
      nearestDistance = distance;
      nearestHit = sighting;
    }
  }
  return nearestHit ?? nearestToAim(sightings, forward, maxAngle);
}
