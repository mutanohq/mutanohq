import { describe, expect, it } from "vitest";

import type { Star } from "./bodies.ts";
import { orbitalPeriod, planetarySystem, planetOffset } from "./planets.ts";
import { ASTRONOMICAL_UNIT, SECONDS_PER_YEAR, SOLAR_RADIUS } from "./units.ts";

function starLike(overrides: Partial<Star>): Star {
  return {
    kind: "star",
    id: 12_345,
    ly: [0, 0, 0],
    luminosity: 1,
    temperature: 5772,
    radius: SOLAR_RADIUS,
    mass: 1,
    stage: "main-sequence",
    color: [1, 1, 1],
    ...overrides,
  };
}

describe("planetarySystem", () => {
  it("gives a star the same planets every time", () => {
    expect(planetarySystem(starLike({}))).toEqual(planetarySystem(starLike({})));
  });

  it("puts planets in widening orbits clear of the star, even a giant", () => {
    for (let id = 0; id < 50; id++) {
      const giant = starLike({ id, stage: "giant", luminosity: 2000, radius: 400 * SOLAR_RADIUS });
      const planets = planetarySystem(giant);
      let previous = 0;
      for (const planet of planets) {
        expect(planet.orbit).toBeGreaterThan(Math.max(previous, 3 * giant.radius));
        previous = planet.orbit;
      }
    }
  });
});

describe("orbitalPeriod", () => {
  it("gives one year for one astronomical unit around one solar mass", () => {
    expect(orbitalPeriod(ASTRONOMICAL_UNIT, 1) / SECONDS_PER_YEAR).toBeCloseTo(1, 3);
  });
});

describe("planetOffset", () => {
  it("keeps the planet on its orbit and moves it a quarter turn in a quarter period", () => {
    const [planet] = planetarySystem(starLike({ id: 99 }));
    expect(planet).toBeDefined();
    const start = planetOffset(planet!, 0);
    const later = planetOffset(planet!, planet!.period / 4);
    expect(Math.hypot(...start)).toBeCloseTo(planet!.orbit, -3);
    const cosine = (start[0] * later[0] + start[1] * later[1] + start[2] * later[2]) / planet!.orbit ** 2;
    expect(cosine).toBeCloseTo(0, 6);
  });
});
