import { describe as group, expect, it } from "vitest";

import type { BlackHole, Star } from "./bodies.ts";
import { describe, nameOf } from "./describe.ts";
import { planetarySystem } from "./planets.ts";
import { SOLAR_RADIUS } from "./units.ts";

const sunLike: Star = {
  kind: "star",
  id: 4242,
  ly: [0, 0, 0],
  luminosity: 1,
  temperature: 5772,
  radius: SOLAR_RADIUS,
  mass: 1,
  stage: "main-sequence",
  color: [1, 1, 1],
};

group("nameOf", () => {
  it("gives a body a stable, capitalised name", () => {
    const name = nameOf(sunLike);
    expect(name).toBe(nameOf({ ...sunLike }));
    expect(name).toMatch(/^[A-Z][a-z]+(?: [A-Z][a-z]+)?$/);
    expect(nameOf({ ...sunLike, id: 4243 })).not.toBe(name);
  });

  it("names planets after their star, lettered from b outward", () => {
    const planets = planetarySystem(sunLike);
    expect(planets.length).toBeGreaterThan(1);
    expect(nameOf(planets[0]!)).toBe(`${nameOf(sunLike)} b`);
    expect(nameOf(planets[1]!)).toBe(`${nameOf(sunLike)} c`);
  });
});

group("describe()", () => {
  it("gives a star's spectral type and kind", () => {
    expect(describe(sunLike)).toBe("G2 V · yellow dwarf");
    expect(describe({ ...sunLike, stage: "giant", temperature: 4000 })).toBe("K8 III · red giant");
    expect(describe({ ...sunLike, stage: "white-dwarf", temperature: 12_000 })).toBe("white dwarf");
  });

  it("gives a black hole's mass and whether it is feeding", () => {
    const hole: BlackHole = {
      kind: "black-hole",
      id: 1,
      ly: [0, 0, 0],
      mass: 4.1e9,
      radius: 1.2e13,
      disk: null,
      color: [1, 1, 1],
    };
    expect(describe(hole)).toBe("supermassive black hole · 4.1 billion M☉ · dormant");
  });
});
