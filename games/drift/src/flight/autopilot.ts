import type { BlackHole, Star } from "../universe/bodies.ts";
import type { Body } from "../universe/describe.ts";
import type { Planet } from "../universe/planets.ts";
import { offsetTo, type Position, type Vec3 } from "../universe/position.ts";
import type { Random } from "../universe/random.ts";
import { LIGHT_YEAR } from "../universe/units.ts";

export interface Course {
  // Unit vector the ship should face.
  readonly look: Vec3;
  // Unit vector and speed, in metres per second, the ship should move with.
  readonly direction: Vec3;
  readonly speed: number;
  readonly arrived: boolean;
}

// Fraction of the remaining distance closed per second: any trip takes about the logarithm of its length.
const APPROACH = 0.45;
// The ship starts moving once it faces the target this well (cosine), and is at full speed by the second.
const ALIGN_START = 0.9;
const ALIGN_FULL = 0.995;
// Radians per second the ship circles a target it has reached.
const ORBIT_RATE = 0.03;
const ARRIVAL_MARGIN = 1.05;

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalized(vector: Vec3): Vec3 {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  return [vector[0] / length, vector[1] / length, vector[2] / length];
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// How to fly to a target `offset` metres away and stop `viewing` metres from it, given the unit vector the
// ship faces. Once there, circle the target or hold station above a black hole's disk.
export function courseTo({
  offset,
  viewing,
  forward,
  kind,
}: {
  offset: Vec3;
  viewing: number;
  forward: Vec3;
  kind: Body["kind"];
}): Course {
  const distance = Math.hypot(offset[0], offset[1], offset[2]);
  const look = normalized(offset);
  if (distance > viewing * ARRIVAL_MARGIN) {
    const speed = APPROACH * (distance - viewing) * smoothstep(ALIGN_START, ALIGN_FULL, dot(forward, look));
    return { look, direction: forward, speed, arrived: false };
  }
  if (kind === "black-hole") {
    return { look, direction: forward, speed: 0, arrived: true };
  }
  const up: Vec3 = Math.abs(look[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0];
  const tangent = normalized(cross(look, up));
  // Hold orbit without ever pushing backward if the ship is already closer than the viewing distance.
  const correction = Math.max(0, (2 * (distance - viewing)) / viewing);
  const direction = normalized([
    tangent[0] + look[0] * correction,
    tangent[1] + look[1] * correction,
    tangent[2] + look[2] * correction,
  ]);
  return { look, direction, speed: ORBIT_RATE * distance, arrived: true };
}

export interface WanderContext {
  readonly position: Position;
  readonly current: Body | null;
  readonly visited: ReadonlySet<number>;
  readonly stars: readonly Star[];
  readonly blackHoles: readonly BlackHole[];
  planetsOf(star: Star): readonly Planet[];
  readonly random: Random;
}

const PLANET_CHANCE = 0.6;
const BLACK_HOLE_CHANCE = 0.3;
// In light-years: black holes farther than this are left for later; stars closer than this belong to the
// system the ship is already in.
const BLACK_HOLE_RANGE = 5000;
const SYSTEM_RADIUS = 0.5;
// Wander picks among this many of the brightest unvisited stars in the sky.
const STAR_CHOICES = 30;

function distanceLy(position: Position, ly: Vec3): number {
  return Math.hypot(...offsetTo(position, ly)) / LIGHT_YEAR;
}

// Where wander mode goes next: often a planet of the star it is at, sometimes a black hole in range, and
// otherwise one of the brightest stars in the sky it has not visited. Null when nowhere new is in reach.
export function nextWanderTarget(context: WanderContext): Body | null {
  const { position, current, visited, random } = context;
  const home = current?.kind === "planet" ? current.star : current?.kind === "star" ? current : null;
  if (home) {
    const planets = context.planetsOf(home).filter((planet) => !visited.has(planet.id));
    if (planets.length > 0 && random() < PLANET_CHANCE) {
      return planets[Math.floor(random() * planets.length)]!;
    }
  }

  const holes = context.blackHoles
    .filter((hole) => !visited.has(hole.id))
    .map((hole) => ({ hole, distance: distanceLy(position, hole.ly) }))
    .filter(({ distance }) => distance < BLACK_HOLE_RANGE)
    .sort((a, b) => a.distance - b.distance);
  if (holes.length > 0 && random() < BLACK_HOLE_CHANCE) {
    return holes[0]!.hole;
  }

  const stars = context.stars
    .filter((star) => !visited.has(star.id))
    .map((star) => {
      const distance = distanceLy(position, star.ly);
      return { star, distance, flux: star.luminosity / (distance * distance) };
    })
    .filter(({ distance }) => distance > SYSTEM_RADIUS)
    .sort((a, b) => b.flux - a.flux || a.star.id - b.star.id)
    .slice(0, STAR_CHOICES);
  if (stars.length === 0) {
    return null;
  }
  const weights = stars.map(({ flux }) => Math.sqrt(flux));
  let roll = random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (let i = 0; i < stars.length; i++) {
    roll -= weights[i]!;
    if (roll < 0) {
      return stars[i]!.star;
    }
  }
  return stars[stars.length - 1]!.star;
}
