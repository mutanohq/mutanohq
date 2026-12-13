import type { Body } from "../universe/describe.ts";
import { PEAK_HEIGHT, type Planet, planetOffset } from "../universe/planets.ts";
import { offsetTo, type Position, type Vec3 } from "../universe/position.ts";
import type { Obstacle } from "./governor.ts";

// How close the ship may come to each kind of body, in its radii. A star's surface still looks right at this
// distance; a black hole's is where the sky is already folded around it.
const STAR_SAFE = 1.05;
const BLACK_HOLE_SAFE = 2.6;
// A solid world lets the ship skim low orbit a few dozen kilometres above its peaks so the horizon fills
// the screen; a giant keeps clear just over its cloud tops.
const GROUND_CLEARANCE = 0.002;
const GIANT_SAFE = 1.02;
// Final approach cushion close to the safe radius.
const PLANET_CUSHION = 0.004;
// How far out each kind applies its final approach limit, in its radii.
const STAR_INFLUENCE = 40;
const PLANET_INFLUENCE = 12;
const BLACK_HOLE_INFLUENCE = 1e5;
// Where the autopilot stops at a black hole, in horizon radii: right above the cool smoky outer cloud
// sheet while the blazing upper and lower lensed arches sweep across the viewport.
const BLACK_HOLE_VIEWING = 10;

// The vector in metres from the ship to the body's centre at `time` seconds.
export function offsetOf(body: Body, position: Position, time: number): Vec3 {
  if (body.kind === "planet") {
    const star = offsetTo(position, body.star.ly);
    const orbit = planetOffset(body, time);
    return [star[0] + orbit[0], star[1] + orbit[1], star[2] + orbit[2]];
  }
  if (body.kind === "nebula") {
    const star = offsetTo(position, body.ly);
    return [star[0] + body.localOffset[0], star[1] + body.localOffset[1], star[2] + body.localOffset[2]];
  }
  return offsetTo(position, body.ly);
}

function planetSafe(planet: Planet): number {
  const peak = PEAK_HEIGHT[planet.type];
  return peak > 0 ? 1 + peak + GROUND_CLEARANCE : GIANT_SAFE;
}

export function obstacleOf(body: Body, offset: Vec3): Obstacle {
  switch (body.kind) {
    case "star": {
      const safeRadius = STAR_SAFE * body.radius;
      return { offset, safeRadius, influenceRadius: STAR_INFLUENCE * body.radius, cushion: 0.05 * body.radius };
    }
    case "planet":
      return {
        offset,
        safeRadius: planetSafe(body) * body.radius,
        influenceRadius: PLANET_INFLUENCE * body.radius,
        cushion: PLANET_CUSHION * body.radius,
      };
    case "black-hole": {
      const safeRadius = BLACK_HOLE_SAFE * body.radius;
      return { offset, safeRadius, influenceRadius: BLACK_HOLE_INFLUENCE * body.radius, cushion: safeRadius };
    }
    case "nebula":
      return { offset, safeRadius: 0, influenceRadius: 0, cushion: 0 };
  }
}

// At the default 66° vertical FOV a star spans the frame and a planet spills over both edges.
export function viewingDistance(body: Body): number {
  switch (body.kind) {
    case "star":
      return 1.72 * body.radius;
    case "planet":
      return 1.25 * body.radius;
    case "black-hole":
      return BLACK_HOLE_VIEWING * body.radius;
    case "nebula":
      return 0.75 * body.radius;
  }
}
