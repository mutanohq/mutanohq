import { describe, expect, it } from "vitest";

import { projectCompassVector } from "./hud-math.ts";

describe("projectCompassVector", () => {
  it("centers a target directly ahead", () => {
    const result = projectCompassVector([0, 0, -500]);
    expect(result.ahead).toBe(true);
    expect(result.x).toBeCloseTo(0);
    expect(result.y).toBeCloseTo(0);
  });

  it("marks a target behind the ship with ahead=false", () => {
    const result = projectCompassVector([1, 0, 1]);
    expect(result.ahead).toBe(false);
    expect(result.x).toBeCloseTo(Math.SQRT1_2);
    expect(result.y).toBeCloseTo(0);
  });

  it("places an abeam target on the unit compass rim", () => {
    const result = projectCompassVector([0, 42, 0]);
    expect(result.ahead).toBe(true);
    expect(Math.hypot(result.x, result.y)).toBeCloseTo(1);
    expect(result.y).toBeCloseTo(1);
  });

  it("handles zero-length vectors safely", () => {
    const result = projectCompassVector([0, 0, 0]);
    expect(result).toEqual({ x: 0, y: 0, ahead: true });
  });
});
