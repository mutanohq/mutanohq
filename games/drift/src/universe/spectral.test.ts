import { describe, expect, it } from "vitest";

import { blackbodyColor, spectralType } from "./spectral.ts";

describe("spectralType", () => {
  it.each([
    [5772, "G2"],
    [9940, "A0"],
    [3042, "M5"],
    [40_000, "O5"],
    [60_000, "O0"],
    [15_000, "B7"],
    [2000, "L"],
  ])("classifies %i K as %s", (temperature, expected) => {
    expect(spectralType(temperature)).toBe(expected);
  });
});

describe("blackbodyColor", () => {
  it("is near white for the Sun, blue for hot stars, and red for cool ones", () => {
    const [sunR, sunG, sunB] = blackbodyColor(5772);
    expect(Math.min(sunR, sunG, sunB)).toBeGreaterThan(0.75);
    const [hotR, , hotB] = blackbodyColor(30_000);
    expect(hotB).toBe(1);
    expect(hotR).toBeLessThan(0.7);
    const [coolR, , coolB] = blackbodyColor(3000);
    expect(coolR).toBe(1);
    expect(coolB).toBeLessThan(0.3);
  });
});
