import { describe, expect, it } from "vitest";

import type { BlackHole, Star } from "../universe/bodies.ts";
import type { Nebula } from "../universe/nebulae.ts";
import type { Planet } from "../universe/planets.ts";
import { Scanner, scanRangeOf } from "./scanner.ts";

const STAR: Star = {
  kind: "star",
  id: 1,
  ly: [0, 0, 0],
  luminosity: 1,
  temperature: 5800,
  radius: 7e8,
  mass: 1,
  stage: "main-sequence",
  color: [1, 1, 1],
};

const PLANET: Planet = {
  kind: "planet",
  id: 2,
  star: STAR,
  index: 0,
  type: "rocky",
  radius: 6.4e6,
  orbit: 2.2e9,
  period: 1e7,
  phase: 0,
  inclination: 0,
  node: 0,
  spinPeriod: 40_000,
  axialTilt: 0.1,
  albedo: 0.2,
  palette: [
    [0.2, 0.2, 0.2],
    [0.5, 0.5, 0.5],
    [0.7, 0.7, 0.7],
  ],
  atmosphere: null,
  ring: null,
  seed: 42,
};

const HOLE: BlackHole = {
  kind: "black-hole",
  id: 3,
  ly: [10, 0, 0],
  mass: 1e6,
  radius: 3e9,
  disk: null,
  color: [1, 0.7, 0.4],
};

const NEBULA: Nebula = {
  kind: "nebula",
  id: 4,
  ly: [0, 0, 0],
  localOffset: [1e9, 0, 0],
  radius: 5e9,
  variant: "emission",
  primaryColor: [0.6, 0.2, 0.1],
  secondaryColor: [0.2, 0.3, 0.5],
  seed: 99,
};

describe("scanner", () => {
  it("computes scaled scan ranges for every body kind", () => {
    expect(scanRangeOf(PLANET, 1)).toBeCloseTo(4.5 * PLANET.radius, 0);
    expect(scanRangeOf(PLANET, 1.5)).toBeCloseTo(6.75 * PLANET.radius, 0);
    expect(scanRangeOf(STAR, 1)).toBe(12 * STAR.radius);
    expect(scanRangeOf(HOLE, 1)).toBe(35 * HOLE.radius);
    expect(scanRangeOf(NEBULA, 1)).toBeCloseTo(1.15 * NEBULA.radius, 0);
  });

  it("accumulates progress smoothly in range, decays when out of range, and resets on target change", () => {
    const scanner = new Scanner();
    const s1 = scanner.step({
      target: PLANET,
      distance: 2 * PLANET.radius,
      aligned: true,
      dt: 1.1,
      alreadyScanned: false,
      rangeMultiplier: 1,
      speedMultiplier: 1,
    });
    expect(s1.status).toBe("scanning");
    expect(s1.progress).toBeCloseTo(0.5, 2);
    expect(s1.justCompleted).toBe(false);

    const decayed = scanner.step({
      target: PLANET,
      distance: 10 * PLANET.radius,
      aligned: true,
      dt: 0.5,
      alreadyScanned: false,
      rangeMultiplier: 1,
      speedMultiplier: 1,
    });
    expect(decayed.status).toBe("out-of-range");
    expect(decayed.progress).toBeLessThan(s1.progress);

    const completed = scanner.step({
      target: PLANET,
      distance: 2 * PLANET.radius,
      aligned: true,
      dt: 2.2,
      alreadyScanned: false,
      rangeMultiplier: 1,
      speedMultiplier: 1,
    });
    expect(completed.status).toBe("complete");
    expect(completed.progress).toBe(1);
    expect(completed.justCompleted).toBe(true);

    const switched = scanner.step({
      target: STAR,
      distance: 2 * STAR.radius,
      aligned: true,
      dt: 0.1,
      alreadyScanned: false,
      rangeMultiplier: 1,
      speedMultiplier: 1,
    });
    expect(switched.progress).toBeLessThan(0.2);

    const already = scanner.step({
      target: PLANET,
      distance: 10 * PLANET.radius,
      aligned: false,
      dt: 0.1,
      alreadyScanned: true,
      rangeMultiplier: 1,
      speedMultiplier: 1,
    });
    expect(already.status).toBe("already-scanned");
    expect(already.progress).toBe(1);
    expect(already.justCompleted).toBe(false);
  });
});
