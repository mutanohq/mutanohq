import { describe, expect, it } from "vitest";

import { absoluteLy, offsetTo, positionAt, translate } from "./position.ts";
import { LIGHT_YEAR } from "./units.ts";

describe("translate", () => {
  it("carries whole light-years into the cell and keeps the remainder local", () => {
    const moved = translate(positionAt([0, 0, 0]), [2.5 * LIGHT_YEAR, -0.25 * LIGHT_YEAR, 0]);
    expect(moved.cell).toEqual([2, -1, 0]);
    expect(moved.local[0]).toBeCloseTo(0.5 * LIGHT_YEAR, -2);
    expect(moved.local[1]).toBeCloseTo(0.75 * LIGHT_YEAR, -2);
    expect(moved.local[2]).toBe(0);
  });

  it("keeps metre precision a billion light-years from the origin", () => {
    const far = positionAt([1e9, -1e9, 1e9]);
    const star: [number, number, number] = [1e9 + 0.5, -1e9, 1e9];
    const before = offsetTo(far, star);
    const after = offsetTo(translate(far, [1, 0, 0]), star);
    expect(before[0] - after[0]).toBeCloseTo(1, 1);
  });
});

describe("offsetTo", () => {
  it("returns the vector in metres from the ship to a point given in light-years", () => {
    const ship = translate(positionAt([10, 20, 30]), [1000, 0, 0]);
    expect(offsetTo(ship, [11, 20, 29])).toEqual([LIGHT_YEAR - 1000, 0, -LIGHT_YEAR]);
  });
});

describe("absoluteLy", () => {
  it("round-trips a position given in light-years", () => {
    const [x, y, z] = absoluteLy(positionAt([-3.25, 7.5, 0.125]));
    expect(x).toBeCloseTo(-3.25, 9);
    expect(y).toBeCloseTo(7.5, 9);
    expect(z).toBeCloseTo(0.125, 9);
  });
});
