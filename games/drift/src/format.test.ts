import { describe, expect, it } from "vitest";

import { formatAcceleration, formatDistance, formatQuantity, formatSpeed } from "./format.ts";
import { ASTRONOMICAL_UNIT, LIGHT_YEAR, SPEED_OF_LIGHT } from "./universe/units.ts";

describe("formatQuantity", () => {
  it.each([
    [0.5, "0.50"],
    [3.14159, "3.14"],
    [42.7, "42.7"],
    [512, "512"],
    [12_345, "12,345"],
    [4.1e6, "4.1 million"],
    [2.5e9, "2.5 billion"],
    [7e13, "70 trillion"],
  ])("writes %f as %s", (value, expected) => {
    expect(formatQuantity(value)).toBe(expected);
  });
});

describe("formatDistance", () => {
  it.each([
    [350, "350 m"],
    [42_000, "42.0 km"],
    [0.05 * ASTRONOMICAL_UNIT, "7.5 million km"],
    [5.2 * ASTRONOMICAL_UNIT, "5.20 AU"],
    [4.24 * LIGHT_YEAR, "4.24 ly"],
    [2.1e6 * LIGHT_YEAR, "2.1 million ly"],
  ])("writes %f m as %s", (metres, expected) => {
    expect(formatDistance(metres)).toBe(expected);
  });
});

describe("formatSpeed", () => {
  it.each([
    [0, "0 m/s"],
    [30_000, "30.0 km/s"],
    [0.5 * SPEED_OF_LIGHT, "0.50 c"],
    [4000 * SPEED_OF_LIGHT, "4,000 c"],
    [12 * LIGHT_YEAR, "12.0 ly/s"],
  ])("writes %f m/s as %s", (speed, expected) => {
    expect(formatSpeed(speed)).toBe(expected);
  });
});

describe("formatAcceleration", () => {
  it("counts in Earth gravities, and calls anything too small to feel under a hundredth", () => {
    expect(formatAcceleration(9.80665)).toBe("1.00 g");
    expect(formatAcceleration(2.5e8)).toBe("25 million g");
    expect(formatAcceleration(0.05)).toBe("under 0.01 g");
  });
});
