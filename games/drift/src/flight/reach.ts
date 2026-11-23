import type { Body } from "../universe/describe.ts";
import { PEAK_HEIGHT, type Planet, planetOffset } from "../universe/planets.ts";
import { offsetTo, type Position, type Vec3 } from "../universe/position.ts";
import type { Obstacle } from "./governor.ts";

// How close the ship may come to each kind of body, in its radii. A star's surface still looks right at this
// distance; a black hole's is where the sky is already folded around it.
const STAR_SAFE = 1.6;
const BLACK_HOLE_SAFE = 2.6;
// A solid world holds an orbital floor high enough that the massive curved horizon dominates instead of
// scraping an asteroid-sized floor; a giant keeps clear over its cloud tops.
const GROUND_CLEARANCE = 0.028;
const GIANT_SAFE = 1.06;
// Stars and black holes damp an approach from twice their safe radius; a planet only over its last few
// hundredths of a radius, so the ship can come down to low orbit in seconds.
const PLANET_CUSHION = 0.018;
// How far out each kind starts slowing an incoming ship, in its radii.
const STAR_INFLUENCE = 200;
const PLANET_INFLUENCE = 40;
const BLACK_HOLE_INFLUENCE = 1e5;
// Where the autopilot stops at a black hole, in horizon radii: its shadow spans about 30 degrees, with the
// disk wrapped around it.
const BLACK_HOLE_VIEWING = 10;

// The vector in metres from the ship to the body's centre at `time` seconds.
export function offsetOf(body: Body, position: Position, time: number): Vec3 {
  if (body.kind !== "planet") {
    return offsetTo(position, body.ly);
  }
  const star = offsetTo(position, body.star.ly);
  const orbit = planetOffset(body, time);
  return [star[0] + orbit[0], star[1] + orbit[1], star[2] + orbit[2]];
}

function planetSafe(planet: Planet): number {
  const peak = PEAK_HEIGHT[planet.type];
  return peak > 0 ? 1 + peak + GROUND_CLEARANCE : GIANT_SAFE;
}

export function obstacleOf(body: Body, offset: Vec3): Obstacle {
  switch (body.kind) {
    case "star": {
      const safeRadius = STAR_SAFE * body.radius;
      return { offset, safeRadius, influenceRadius: STAR_INFLUENCE * body.radius, cushion: safeRadius };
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

// Where the autopilot stops to look: close enough that worlds loom imposingly, ring systems fit in frame,
// and black holes dominate the view.
export function viewingDistance(body: Body): number {
  switch (body.kind) {
    case "star":
      return 5 * body.radius;
    case "planet":
      return (body.ring ? 1.8 * body.ring.outer : 2.3) * body.radius;
    case "black-hole":
      return BLACK_HOLE_VIEWING * body.radius;
    case "nebula":
      return 1.6 * body.radius;
  }
}
