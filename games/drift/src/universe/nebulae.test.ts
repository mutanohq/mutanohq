import { describe, expect, it } from "vitest";

import type { Star } from "./bodies.ts";
import { NEBULA_MAX_RADIUS, NEBULA_MIN_RADIUS, nebulaDensityAt, systemNebulae } from "./nebulae.ts";
import { SOLAR_RADIUS } from "./units.ts";

const star: Star = {
  kind: "star",
  id: 101,
  ly: [0.5, 0.5, 0.5],
  luminosity: 1,
  temperature: 5800,
  radius: SOLAR_RADIUS,
  mass: 1,
  stage: "main-sequence",
  color: [1, 0.96, 0.9],
};

describe("systemNebulae", () => {
  it("generates deterministic system-scale volumetric nebulae within radius bounds", () => {
    const a = systemNebulae(star, true);
    const b = systemNebulae(star, true);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThanOrEqual(1);
    for (const nebula of a) {
      expect(nebula.kind).toBe("nebula");
      expect(nebula.radius).toBeGreaterThanOrEqual(NEBULA_MIN_RADIUS);
      expect(nebula.radius).toBeLessThanOrEqual(NEBULA_MAX_RADIUS);
    }
  });
});

describe("nebulaDensityAt", () => {
  it("is 1 at centre, smooth inside, and 0 outside radius", () => {
    expect(nebulaDensityAt([0, 0, 0], 1e10)).toBe(1);
    const mid = nebulaDensityAt([5e9, 0, 0], 1e10);
    expect(mid).toBeCloseTo(0.5, 5);
    expect(nebulaDensityAt([1e10, 0, 0], 1e10)).toBe(0);
    expect(nebulaDensityAt([2e10, 0, 0], 1e10)).toBe(0);
  });
});
