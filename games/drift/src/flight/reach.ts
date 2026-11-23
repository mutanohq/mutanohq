import type { Body } from "../universe/describe.ts";
import { PEAK_HEIGHT, type Planet, planetOffset } from "../universe/planets.ts";
import { offsetTo, type Position, type Vec3 } from "../universe/position.ts";
import type { Obstacle } from "./governor.ts";

// How close the ship may come to each kind of body, in its radii. A star's surface still looks right at this
// distance; a black hole's is where the sky is already folded around it.
const STAR_SAFE = 1.6;
const BLACK_HOLE_SAFE = 2.6;
// A solid world lets the ship skim its highest peak by this many of its radii, a few kilometres on an
// Earth-sized one; a giant, its cloud tops by the other.
const GROUND_CLEARANCE = 0.0006;
const GIANT_SAFE = 1.03;
// Stars and black holes damp an approach from twice their safe radius; a planet only over its last few
// hundredths of a radius, so the ship can come down to the ground in seconds rather than hours.
const PLANET_CUSHION = 0.005;
// How far out each kind starts slowing the ship, in its radii: a star from about a hundred astronomical
// units for the Sun.
const STAR_INFLUENCE = 20_000;
const PLANET_INFLUENCE = 300;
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
  }
}

// Where the autopilot stops to look: a star or planet fills a good part of the view, a ring system fits in
// it, and a black hole looms over it.
export function viewingDistance(body: Body): number {
  switch (body.kind) {
    case "star":
      return 5 * body.radius;
    case "planet":
      return (body.ring ? 2.2 * body.ring.outer : 4) * body.radius;
    case "black-hole":
      return BLACK_HOLE_VIEWING * body.radius;
  }
}
