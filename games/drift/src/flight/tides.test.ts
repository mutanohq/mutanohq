import { describe, expect, it } from "vitest";

import { SCHWARZSCHILD_RADIUS_PER_SOLAR_MASS, STANDARD_GRAVITY } from "../universe/units.ts";
import { blackHoleDread, hoverFeel, pullOf } from "./tides.ts";

const SUN_HORIZON = SCHWARZSCHILD_RADIUS_PER_SOLAR_MASS;

describe("hoverFeel", () => {
  it("matches Newton far from the hole", () => {
    // The Sun's pull at one astronomical unit is about 5.93 mm/s².
    const { gravity } = hoverFeel(SUN_HORIZON, 1.495978707e11);
    expect(gravity).toBeCloseTo(5.93e-3, 4);
  });

  it("grows without bound toward the horizon, where hovering takes infinite thrust", () => {
    const near = hoverFeel(SUN_HORIZON, 1.001 * SUN_HORIZON).gravity;
    const nearer = hoverFeel(SUN_HORIZON, 1.000001 * SUN_HORIZON).gravity;
    expect(nearer).toBeGreaterThan(30 * near);
    expect(hoverFeel(SUN_HORIZON, SUN_HORIZON).gravity).toBe(Infinity);
  });

  it("stretches a body with a stellar hole's tide strong enough to kill at its horizon", () => {
    // Head to foot, 2c²·L/r_s² at the horizon: about twenty million g for ten Suns.
    const { stretch } = hoverFeel(10 * SUN_HORIZON, 10 * SUN_HORIZON);
    expect(stretch / STANDARD_GRAVITY).toBeGreaterThan(1e7);
    expect(stretch / STANDARD_GRAVITY).toBeLessThan(3e7);
  });

  it("barely stretches a body at a supermassive hole's horizon", () => {
    const { stretch } = hoverFeel(1e9 * SUN_HORIZON, 1e9 * SUN_HORIZON);
    expect(stretch / STANDARD_GRAVITY).toBeLessThan(1e-3);
  });
});

describe("pullOf", () => {
  const radius = 3e4;
  const safe = 4 * radius;

  it("draws the ship straight toward the hole", () => {
    const [x, y, z] = pullOf([20 * radius, 0, 0], radius, safe);
    expect(x).toBeGreaterThan(0);
    expect(y).toBe(0);
    expect(z).toBe(0);
  });

  it("is stronger closer in, but never moves the ship more than a fraction of its clearance per second", () => {
    const far = pullOf([0, 0, 1000 * radius], radius, safe)[2];
    const near = pullOf([0, 0, 20 * radius], radius, safe)[2];
    expect(near / (20 * radius - safe)).toBeGreaterThan(far / (1000 * radius - safe));
    expect(near).toBeLessThan(0.25 * (20 * radius - safe));
  });

  it("stops at the safe radius and is nothing inside it", () => {
    expect(pullOf([safe, 0, 0], radius, safe)).toEqual([0, 0, 0]);
    expect(pullOf([0.5 * safe, 0, 0], radius, safe)).toEqual([0, 0, 0]);
  });
});

describe("blackHoleDread", () => {
  it("ramps smoothly from 0 far out to 1 near the photon sphere", () => {
    expect(blackHoleDread(500)).toBe(0);
    expect(blackHoleDread(2.6)).toBe(1);
    const mid = blackHoleDread(30);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(blackHoleDread(8)).toBeGreaterThan(mid);
  });
});
