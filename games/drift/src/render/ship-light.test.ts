import { describe, expect, it } from "vitest";

import type { BlackHole, Star } from "../universe/bodies.ts";
import { positionAt, type Vec3 } from "../universe/position.ts";
import { ASTRONOMICAL_UNIT, EARTH_RADIUS, LIGHT_YEAR, SOLAR_RADIUS } from "../universe/units.ts";
import { lightOnShip, sameReflections, type ShipPlanetBody } from "./ship-light.ts";

function star(ly: Vec3, luminosity: number): Star {
  return {
    kind: "star",
    id: 1,
    ly,
    luminosity,
    temperature: 5772,
    radius: SOLAR_RADIUS,
    mass: 1,
    stage: "main-sequence",
    color: [1, 0.9, 0.8],
  };
}

function hole(ly: Vec3, luminosity: number | null): BlackHole {
  return {
    kind: "black-hole",
    id: 2,
    ly,
    mass: 10,
    radius: 3e4,
    disk: luminosity === null ? null : { inner: 3, outer: 30, luminosity, temperature: 9000, normal: [0, 1, 0] },
    color: [0.6, 0.7, 1],
  };
}

const ship = positionAt([0, 0, 0]);
const AU_LY = ASTRONOMICAL_UNIT / LIGHT_YEAR;

it("reuses reflections for small orbital motion, refreshing on eclipse or new planet light", () => {
  const sunlight = lightOnShip(ship, [star([AU_LY, 0, 0], 1)], [])!;
  const shine = { direction: [0, 1, 0] as Vec3, strength: 0.35, color: [0.5, 0.5, 1] as Vec3 };
  const lit = { ...sunlight, planetShine: shine };
  expect(sameReflections(lit, { ...lit, planetShine: { ...shine, color: [...shine.color], strength: 0.351 } })).toBe(
    true,
  );
  expect(sameReflections(lit, sunlight)).toBe(false);
  expect(sameReflections(lit, { ...lit, eclipse: 0 })).toBe(false);
  expect(sameReflections(lit, { ...lit, planetShine: { ...shine, direction: [0, 0, 1] } })).toBe(false);
  expect(sameReflections(null, sunlight)).toBe(false);
});

describe("lightOnShip", () => {
  it("comes from the brightest source, not the nearest", () => {
    const light = lightOnShip(ship, [star([0, 0, 1], 1), star([2, 0, 0], 1e4)], []);
    expect(light?.direction[0]).toBeCloseTo(1);
    expect(light?.color).toEqual([1, 0.9, 0.8]);
  });

  it("is full strength inside a planetary system and faint between the stars", () => {
    const inside = lightOnShip(ship, [star([AU_LY, 0, 0], 1)], []);
    const between = lightOnShip(ship, [star([5, 0, 0], 1)], []);
    expect(inside?.strength).toBe(1);
    expect(between?.strength).toBeGreaterThan(0);
    expect(between?.strength).toBeLessThan(0.3);
  });

  it("counts a black hole's disk as a source and a bare hole as none", () => {
    const light = lightOnShip(ship, [star([0, 0, 1], 1)], [hole([0, 3, 0], 1e5), hole([0, 0, -1e-6], null)]);
    expect(light?.direction[1]).toBeCloseTo(1);
  });

  it("is broad when the source fills a wide part of the sky, and a point otherwise", () => {
    const disk = hole([0, 0, 0], 1e5);
    const near = lightOnShip(positionAt([0, 0, (10 * disk.radius) / LIGHT_YEAR]), [], [disk]);
    const far = lightOnShip(ship, [star([5, 0, 0], 1)], []);
    expect(near?.broad).toBe(true);
    expect(far?.broad).toBe(false);
  });

  it("is absent with nothing to shine", () => {
    expect(lightOnShip(ship, [], [hole([1, 0, 0], null)])).toBeNull();
  });

  it("casts an eclipse umbra when a planet sits between the ship and the star", () => {
    const sun = star([AU_LY, 0, 0], 1);
    const occluder: ShipPlanetBody = {
      offset: [2 * EARTH_RADIUS, 0, 0],
      radius: EARTH_RADIUS,
      color: [0.4, 0.6, 0.9],
      starDirection: [1, 0, 0],
    };
    const inUmbra = lightOnShip(ship, [sun], [], [occluder]);
    expect(inUmbra?.eclipse).toBe(0);

    const beside: ShipPlanetBody = {
      offset: [0, 2 * EARTH_RADIUS, 0],
      radius: EARTH_RADIUS,
      color: [0.4, 0.6, 0.9],
      starDirection: [1, 0, 0],
    };
    const sunlit = lightOnShip(ship, [sun], [], [beside]);
    expect(sunlit?.eclipse).toBe(1);
  });

  it("provides planet-shine on the dayside and omits it on the pure night side", () => {
    const sun = star([AU_LY, 0, 0], 1);
    const dayside: ShipPlanetBody = {
      offset: [-1.5 * EARTH_RADIUS, 0, 0],
      radius: EARTH_RADIUS,
      color: [0.3, 0.6, 0.9],
      starDirection: [1, 0, 0],
    };
    const nightside: ShipPlanetBody = {
      offset: [1.5 * EARTH_RADIUS, 0, 0],
      radius: EARTH_RADIUS,
      color: [0.3, 0.6, 0.9],
      starDirection: [1, 0, 0],
    };
    const lit = lightOnShip(ship, [sun], [], [dayside]);
    const dark = lightOnShip(ship, [sun], [], [nightside]);
    expect(lit?.planetShine).not.toBeNull();
    expect(lit?.planetShine?.strength).toBeGreaterThan(0.1);
    expect(dark?.planetShine).toBeNull();
  });
});
