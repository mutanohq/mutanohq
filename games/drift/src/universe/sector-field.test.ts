import { describe, expect, it } from "vitest";

import type { Population } from "./bodies.ts";
import type { Vec3 } from "./position.ts";
import { SectorField } from "./sector-field.ts";

interface Marker {
  readonly sector: Vec3;
}

function countingPopulation(): Population<Marker> & { calls: number } {
  return {
    sectorSize: 10,
    reach: 1,
    calls: 0,
    generate(_seed, sector) {
      this.calls++;
      return [{ sector: [...sector] }];
    },
  };
}

describe("SectorField", () => {
  it("holds every sector within reach of the ship's sector", () => {
    const field = new SectorField(countingPopulation(), 1);
    expect(field.update([15, 15, 15])).toBe(true);
    const sectors = field.bodies.map(({ sector }) => sector.join());
    expect(sectors).toHaveLength(27);
    expect(sectors).toContain("0,0,0");
    expect(sectors).toContain("2,2,2");
    expect(sectors).not.toContain("3,1,1");
  });

  it("changes nothing while the ship stays in one sector", () => {
    const field = new SectorField(countingPopulation(), 1);
    field.update([15, 15, 15]);
    const before = field.bodies;
    expect(field.update([19.9, 10.1, 15])).toBe(false);
    expect(field.bodies).toBe(before);
  });

  it("generates only the sectors that come into reach when the ship moves", () => {
    const population = countingPopulation();
    const field = new SectorField(population, 1);
    field.update([15, 15, 15]);
    expect(field.update([25, 15, 15])).toBe(true);
    expect(population.calls).toBe(27 + 9);
    expect(field.bodies.map(({ sector }) => sector[0])).not.toContain(0);
  });
});
