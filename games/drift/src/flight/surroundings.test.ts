import { describe, expect, it } from "vitest";

import type { Star } from "../universe/bodies.ts";
import { planetOffset } from "../universe/planets.ts";
import { offsetTo, positionAt, translate } from "../universe/position.ts";
import { LIGHT_YEAR, SOLAR_RADIUS } from "../universe/units.ts";
import { Universe } from "../universe/universe.ts";
import { offsetOf } from "./reach.ts";
import {
  carriage,
  driveClearance,
  isOccluded,
  nearestToAim,
  obstaclesAround,
  pulseGuide,
  type Sighting,
  targetAtAim,
} from "./surroundings.ts";

function sighting(id: number, offset: [number, number, number]): Sighting {
  const body: Star = {
    kind: "star",
    id,
    ly: [0, 0, 0],
    luminosity: 1,
    temperature: 5772,
    radius: SOLAR_RADIUS,
    mass: 1,
    stage: "main-sequence",
    color: [1, 1, 1],
  };
  return { body, offset };
}

describe("nearestToAim", () => {
  it("picks the body closest to the aim, whatever its distance", () => {
    const near = sighting(1, [0.1, 0, -1]);
    const far = sighting(2, [1e10, 0, -1e12]);
    expect(nearestToAim([near, far], [0, 0, -1], 0.2)).toBe(far);
  });

  it("finds nothing outside the cone or behind", () => {
    expect(nearestToAim([sighting(1, [1, 0, -1]), sighting(2, [0, 0, 1])], [0, 0, -1], 0.2)).toBeNull();
  });
});

describe("untargeted Pulse guidance", () => {
  const forward: [number, number, number] = [0, 0, -1];
  const near = sighting(1, [1e9, 0, -30e9]);
  const remote = sighting(2, [0, 0, -4 * LIGHT_YEAR]);

  it("favors the system ahead over a better aligned distant star", () => {
    expect(pulseGuide([remote, near], forward, 0)).toBe(near);
    expect(pulseGuide([remote], forward, 0)).toBe(remote);
  });

  it("hides a marker behind a foreground disk until it clears the limb", () => {
    const foreground = sighting(3, [SOLAR_RADIUS * 0.8, 0, -3 * SOLAR_RADIUS]);
    expect(isOccluded(remote, [foreground])).toBe(true);
    expect(isOccluded(foreground, [remote])).toBe(false);
    expect(isOccluded(remote, [sighting(3, [SOLAR_RADIUS * 1.1, 0, -3 * SOLAR_RADIUS])])).toBe(false);
  });

  it("releases as the pilot turns, the aim drifts wide or the body looms", () => {
    expect(pulseGuide([near], forward, 0.12)).toBeNull();
    expect(pulseGuide([sighting(3, [8e9, 0, -30e9])], forward, 0)).toBeNull();
    expect(pulseGuide([sighting(4, [0, 0, -4 * SOLAR_RADIUS]), remote], forward, 0)).toBeNull();
  });
});

describe("targetAtAim", () => {
  it("prefers a foreground planet disk over a background star aligned behind it", () => {
    const planetSight = sighting(10, [0, 0, -3 * SOLAR_RADIUS]);
    const backgroundStar = sighting(20, [0, 0, -1e15]);
    expect(targetAtAim([backgroundStar, planetSight], [0, 0, -1], 0.2)).toBe(planetSight);
  });
});

describe("obstaclesAround", () => {
  const universe = new Universe(7);
  const position = positionAt([0.5, 0.5, 0.5]);
  universe.update(position);

  it("allows more speed along a star's limb than straight down at the same altitude", () => {
    const star = universe.stars.find((candidate) => candidate.stage === "main-sequence")!;
    const skim = translate(positionAt(star.ly), [star.radius * 1.06, 0, 0]);
    const straight = driveClearance(universe, skim, 0, [-1, 0, 0]);
    expect(straight / star.radius).toBeCloseTo(0.06, 4);
    expect(driveClearance(universe, skim, 0, [0, 1, 0])).toBeGreaterThan(4 * straight);
    expect(driveClearance(universe, skim, 0)).toBe(straight);
  });

  it("holds every black hole in reach and only the stars in range", () => {
    const obstacles = obstaclesAround(universe, position, 0, 0);
    const starsInRange = universe.stars.filter(
      (star) => Math.hypot(...offsetTo(position, star.ly)) <= 0.5 * LIGHT_YEAR,
    );
    expect(obstacles.length).toBeGreaterThanOrEqual(starsInRange.length + universe.blackHoles.length);
    for (const obstacle of obstacles) {
      const distance = Math.hypot(...obstacle.offset);
      const isHole = universe.blackHoles.some((hole) => Math.hypot(...offsetTo(position, hole.ly)) === distance);
      expect(isHole || distance <= 0.5 * LIGHT_YEAR).toBe(true);
    }
  });

  it("looks farther when the ship would cover more ground in a frame", () => {
    const still = obstaclesAround(universe, position, 0, 0).length;
    const fast = obstaclesAround(universe, position, 0, 20 * LIGHT_YEAR).length;
    expect(fast).toBeGreaterThan(still);
    const reachable = universe.stars.filter((star) => Math.hypot(...offsetTo(position, star.ly)) <= 40 * LIGHT_YEAR);
    expect(fast).toBeGreaterThanOrEqual(reachable.length + universe.blackHoles.length);
  });
});

describe("carriage", () => {
  const universe = new Universe(7);
  universe.update(positionAt([0.5, 0.5, 0.5]));
  const star = universe.stars.find((candidate) => universe.planetsOf(candidate).length > 0)!;
  const planet = universe.planetsOf(star)[0]!;
  const time = 1000;
  // Two of the planet's radii from its centre.
  const centre = offsetOf(planet, positionAt(star.ly), time);
  const near = translate(positionAt(star.ly), [centre[0] + 2 * planet.radius, centre[1], centre[2]]);

  it("moves a ship near a planet along with it", () => {
    const moved = carriage(universe, near, time, 0.5);
    const before = planetOffset(planet, time - 0.5);
    const after = planetOffset(planet, time);
    for (const axis of [0, 1, 2] as const) {
      expect(moved[axis]).toBeCloseTo(after[axis] - before[axis], 3);
    }
    expect(Math.hypot(...moved)).toBeGreaterThan(0);
  });

  it("leaves a ship in open space where it is", () => {
    expect(carriage(universe, positionAt(star.ly), time, 0.5)).toEqual([0, 0, 0]);
  });

  it("picks up orbital motion gradually when crossing into a planet's influence", () => {
    const edge = translate(near, [9.9 * planet.radius, 0, 0]);
    const full = Math.hypot(...carriage(universe, near, time, 0.5));
    const partial = Math.hypot(...carriage(universe, edge, time, 0.5));
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(full * 0.01);
  });
});
