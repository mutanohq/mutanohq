import { describe, expect, it } from "vitest";

import type { Star } from "../../universe/bodies.ts";
import type { Planet, PlanetType } from "../../universe/planets.ts";
import { EARTH_RADIUS, JUPITER_RADIUS, SOLAR_RADIUS } from "../../universe/units.ts";
import { JETS, planetLook, SURFACE_KINDS, VORTICES } from "./params.ts";

const star: Star = {
  kind: "star",
  id: 1,
  ly: [0, 0, 0],
  luminosity: 1,
  temperature: 5772,
  radius: SOLAR_RADIUS,
  mass: 1,
  stage: "main-sequence",
  color: [1, 1, 1],
};

function planetLike(type: PlanetType, overrides: Partial<Planet> = {}): Planet {
  const giant = type === "gas-giant" || type === "ice-giant";
  return {
    kind: "planet",
    id: 7,
    star,
    index: 0,
    type,
    radius: giant ? JUPITER_RADIUS : EARTH_RADIUS,
    orbit: 1.5e11,
    period: 3.15e7,
    phase: 0,
    inclination: 0,
    node: 0,
    spinPeriod: 86_400,
    axialTilt: 0.4,
    albedo: 0.3,
    palette: [
      [0.85, 0.72, 0.55],
      [0.62, 0.42, 0.26],
      [0.95, 0.9, 0.8],
    ],
    atmosphere: [0.3, 0.55, 1],
    ring: null,
    seed: 0xdeadbeef,
    ...overrides,
  };
}

describe("planetLook", () => {
  it("gives Earth-like air Earth's Rayleigh coefficients, bluest in blue", () => {
    const air = planetLook(planetLike("ocean")).atmosphere!;
    const earth = [0.0058, 0.01356, 0.0331];
    for (const [i, coefficient] of air.rayleighScattering.entries()) {
      expect(coefficient).toBeCloseTo(earth[i]!, 3);
    }
    expect(air.ground).toBeCloseTo(EARTH_RADIUS / 1000);
    expect(air.top - air.ground).toBeCloseTo(100);
  });

  it("scatters most in the colour the air is given", () => {
    const air = planetLook(planetLike("rocky", { atmosphere: [0.85, 0.65, 0.45] })).atmosphere!;
    const [red, green, blue] = air.rayleighScattering;
    expect(red).toBeGreaterThan(green);
    expect(green).toBeGreaterThan(blue);
  });

  it("draws no air for an airless world", () => {
    expect(planetLook(planetLike("rocky", { atmosphere: null })).atmosphere).toBeNull();
    expect(planetLook(planetLike("ice", { atmosphere: null })).atmosphere).toBeNull();
  });

  it("wraps the giants in haze that outweighs their Rayleigh scattering", () => {
    for (const type of ["gas-giant", "ice-giant"] as const) {
      const air = planetLook(planetLike(type, { atmosphere: [0.95, 0.9, 0.8] })).atmosphere!;
      const mieDepth = air.mieScattering[0] * air.mieHeight;
      const rayleighDepth = Math.max(...air.rayleighScattering) * air.rayleighHeight;
      expect(mieDepth).toBeGreaterThan(rayleighDepth);
      expect(mieDepth).toBeLessThan(0.5);
    }
  });

  it("puts the top of every atmosphere at least ten scale heights up", () => {
    for (const type of ["rocky", "lava", "ocean", "gas-giant", "ice-giant"] as const) {
      const air = planetLook(planetLike(type)).atmosphere!;
      expect(air.top - air.ground).toBeGreaterThanOrEqual(10 * Math.max(air.rayleighHeight, air.mieHeight));
      for (let i = 0; i < 3; i++) {
        expect(air.mieExtinction[i]).toBeGreaterThanOrEqual(air.mieScattering[i]!);
      }
    }
  });

  it("gives the giants bands whose profile stays within one, and vortices away from the poles", () => {
    for (let seed = 0; seed < 40; seed++) {
      for (const type of ["gas-giant", "ice-giant"] as const) {
        const bands = planetLook(planetLike(type, { seed })).bands!;
        expect(bands.jets).toHaveLength(JETS * 3);
        expect(bands.vortices).toHaveLength(VORTICES * 4);
        const amplitudes = bands.jets.filter((_, i) => i % 3 === 1);
        expect(amplitudes.reduce((sum, a) => sum + a, 0)).toBeCloseTo(1);
        for (let i = 0; i < VORTICES; i++) {
          expect(Math.abs(bands.vortices[i * 4]!)).toBeLessThanOrEqual(0.6);
          expect(bands.vortices[i * 4 + 2]!).toBeLessThan(0.1);
        }
      }
    }
  });

  it("gives solid worlds no bands, each type its own shader branch, and the same look every time", () => {
    expect(planetLook(planetLike("ocean")).bands).toBeNull();
    expect(new Set(Object.values(SURFACE_KINDS)).size).toBe(6);
    expect(planetLook(planetLike("gas-giant"))).toEqual(planetLook(planetLike("gas-giant")));
    expect(planetLook(planetLike("gas-giant")).seed).toBe(0xdeadbeef);
  });
});
