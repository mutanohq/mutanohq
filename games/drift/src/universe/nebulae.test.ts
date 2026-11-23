import { describe, expect, it } from "vitest";

import { NEBULA_POPULATION } from "./nebulae.ts";
import { LIGHT_YEAR } from "./units.ts";

describe("NEBULA_POPULATION", () => {
  it("generates deterministic sparse nebulae in [2, 12] light-year radius", () => {
    const a = NEBULA_POPULATION.generate(42, [0, 0, 0]);
    const b = NEBULA_POPULATION.generate(42, [0, 0, 0]);
    expect(a).toEqual(b);

    const found = [];
    for (let x = -2; x <= 2; x++) {
      for (let y = -2; y <= 2; y++) {
        found.push(...NEBULA_POPULATION.generate(42, [x, y, 0]));
      }
    }
    expect(found.length).toBeGreaterThan(0);
    for (const nebula of found) {
      expect(nebula.kind).toBe("nebula");
      expect(nebula.radius).toBeGreaterThanOrEqual(2 * LIGHT_YEAR);
      expect(nebula.radius).toBeLessThanOrEqual(12 * LIGHT_YEAR);
    }
  });
});
