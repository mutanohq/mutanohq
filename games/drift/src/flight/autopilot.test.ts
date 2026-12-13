import { describe, expect, it } from "vitest";

import type { BlackHole, Star } from "../universe/bodies.ts";
import { planetarySystem } from "../universe/planets.ts";
import { positionAt } from "../universe/position.ts";
import { createRandom } from "../universe/random.ts";
import { SOLAR_RADIUS } from "../universe/units.ts";
import { courseTo, nextWanderTarget, type WanderContext } from "./autopilot.ts";

function star(id: number, ly: [number, number, number], luminosity = 1): Star {
  return {
    kind: "star",
    id,
    ly,
    luminosity,
    temperature: 5772,
    radius: SOLAR_RADIUS,
    mass: 1,
    stage: "main-sequence",
    color: [1, 1, 1],
  };
}

describe("courseTo", () => {
  it("holds a black hole's arrival bearing without circling away from the disk", () => {
    const course = courseTo({ offset: [0, 0, -100], viewing: 100, forward: [0, 0, -1], kind: "black-hole" });
    expect(course.arrived).toBe(true);
    expect(course.speed).toBe(0);
  });

  it("turns before it accelerates toward a target behind the ship", () => {
    const course = courseTo({ offset: [0, 0, 1e15], viewing: 1e9, forward: [0, 0, -1], kind: "star" });
    expect(course.look).toEqual([0, 0, 1]);
    expect(course.speed).toBe(0);
    expect(course.arrived).toBe(false);
  });

  it("closes in proportion to the remaining distance when facing the target", () => {
    const course = courseTo({ offset: [0, 0, -1e15], viewing: 1e9, forward: [0, 0, -1], kind: "star" });
    expect(course.speed).toBeGreaterThan(1e14);
    expect(course.direction).toEqual([0, 0, -1]);
  });

  it("circles the target slowly once at the viewing distance", () => {
    const course = courseTo({ offset: [0, 0, -1e9], viewing: 1e9, forward: [0, 0, -1], kind: "star" });
    expect(course.arrived).toBe(true);
    expect(Math.abs(course.direction[2])).toBeLessThan(0.1);
    expect(course.speed).toBeLessThan(1e8);
  });

  it("never pushes the ship backward when already closer than viewing distance", () => {
    const course = courseTo({ offset: [0, 0, -0.5e9], viewing: 1e9, forward: [0, 0, -1], kind: "star" });
    expect(course.arrived).toBe(true);
    expect(course.direction[2]).toBeGreaterThanOrEqual(-1e-6);
    expect(course.direction[2]).toBeLessThanOrEqual(1e-6);
  });
});

describe("nextWanderTarget", () => {
  const home = star(1, [0.0, 0, 0]);
  const context = (overrides: Partial<WanderContext>): WanderContext => ({
    position: positionAt([0, 0, 0.0001]),
    current: home,
    visited: new Set([home.id]),
    stars: [home, star(2, [5, 0, 0]), star(3, [0, 40, 0], 5000)],
    blackHoles: [],
    planetsOf: () => [],
    random: createRandom(1),
    ...overrides,
  });

  it("moves on to another star, never one already visited", () => {
    for (let seed = 0; seed < 50; seed++) {
      const next = nextWanderTarget(context({ random: createRandom(seed), visited: new Set([1, 3]) }));
      expect(next?.id).toBe(2);
    }
  });

  it("visits the current star's planets when the roll favours them", () => {
    const planets = planetarySystem(home);
    const next = nextWanderTarget(context({ planetsOf: () => planets, random: () => 0 }));
    expect(next?.kind).toBe("planet");
  });

  it("heads for a black hole in range when the roll favours it", () => {
    const hole: BlackHole = {
      kind: "black-hole",
      id: 9,
      ly: [300, 0, 0],
      mass: 10,
      radius: 3e4,
      disk: null,
      color: [1, 1, 1],
    };
    expect(nextWanderTarget(context({ blackHoles: [hole], random: () => 0 }))).toBe(hole);
  });

  it("returns null when there is nowhere new to go", () => {
    expect(nextWanderTarget(context({ stars: [home] }))).toBeNull();
  });

  it("does not count stars within the current system as somewhere new", () => {
    const companion = star(4, [0.2, 0, 0]);
    expect(nextWanderTarget(context({ stars: [home, companion] }))).toBeNull();
  });
});
