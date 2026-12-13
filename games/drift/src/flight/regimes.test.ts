import { describe, expect, it } from "vitest";

import { LIGHT_YEAR } from "../universe/units.ts";
import {
  driveSpeed,
  INITIAL_DRIVE_ENVELOPE,
  nextManualGear,
  SUPERCRUISE_CLEARANCE,
  stepDriveEnvelope,
  stepThrottlePercent,
} from "./regimes.ts";

describe("regimes", () => {
  it("tapers supercruise into system flight before the gravity well boundary", () => {
    const cruise = (nearestClearance: number) =>
      driveSpeed({
        gear: "pulse",
        throttle: 1,
        boost: false,
        pulseLevel: 1,
        supercruiseLevel: 1,
        nearestClearance,
      });
    expect(cruise(SUPERCRUISE_CLEARANCE + 1)).toBeCloseTo(cruise(SUPERCRUISE_CLEARANCE), 0);
    expect(cruise(2 * SUPERCRUISE_CLEARANCE)).toBeLessThan(SUPERCRUISE_CLEARANCE);
    expect(cruise(2 * SUPERCRUISE_CLEARANCE)).toBeGreaterThan(cruise(SUPERCRUISE_CLEARANCE));
  });

  it("scales Normal flight smoothly with surface clearance and applies Boost", () => {
    const lowOrbit = driveSpeed({ throttle: 1, gear: "normal", boost: false, nearestClearance: 30_000 });
    const midApproach = driveSpeed({ throttle: 1, gear: "normal", boost: false, nearestClearance: 20_000_000 });
    const boosted = driveSpeed({ throttle: 1, gear: "normal", boost: true, nearestClearance: 20_000_000 });
    const openSpace = driveSpeed({ throttle: 1, gear: "normal", boost: false, nearestClearance: Infinity });

    expect(lowOrbit).toBeCloseTo(9_600, 0);
    expect(midApproach).toBeCloseTo(6_400_000, 0);
    expect(boosted).toBeCloseTo(midApproach * 2.6, 0);
    expect(openSpace).toBe(8e7);
  });

  it("scales Pulse Drive faster for system crossing while slowing gently near planets", () => {
    const systemSpace = driveSpeed({ throttle: 1, gear: "pulse", boost: false, nearestClearance: 5e9 });
    const nearPlanet = driveSpeed({ throttle: 1, gear: "pulse", boost: false, nearestClearance: 5e6 });
    expect(systemSpace).toBe(1.8e9);
    expect(nearPlanet).toBeCloseTo(4.25e6, 0);
    expect(driveSpeed({ throttle: 0, gear: "pulse", boost: false, nearestClearance: 5e9 })).toBe(0);
  });

  it("ramps boost and pulse envelopes progressively rather than snapping instantly", () => {
    let env = INITIAL_DRIVE_ENVELOPE;
    env = stepDriveEnvelope(
      env,
      { gear: "normal", throttle: 1, boost: true, nearestClearance: 2e7, active: true },
      0.1,
    );
    expect(env.boostLevel).toBeGreaterThan(0.1);
    expect(env.boostLevel).toBeLessThan(0.6);

    const pulseStart = stepDriveEnvelope(
      INITIAL_DRIVE_ENVELOPE,
      { gear: "pulse", throttle: 1, boost: false, nearestClearance: 5e9, active: true },
      0.2,
    );
    expect(pulseStart.pulseLevel).toBeGreaterThan(0);
    expect(pulseStart.pulseLevel).toBeLessThan(0.4);
    const speedMidIgnition = driveSpeed({
      throttle: 1,
      gear: "pulse",
      boost: false,
      nearestClearance: 5e9,
      pulseLevel: pulseStart.pulseLevel,
    });
    expect(speedMidIgnition).toBeGreaterThan(8e7);
    expect(speedMidIgnition).toBeLessThan(1.8e9);
  });

  it("escalates sustained open-space Pulse Drive into interstellar Supercruise and decelerates near gravity wells", () => {
    let env = INITIAL_DRIVE_ENVELOPE;
    for (let i = 0; i < 80; i++) {
      env = stepDriveEnvelope(
        env,
        { gear: "pulse", throttle: 1, boost: false, nearestClearance: 2 * LIGHT_YEAR, active: true },
        0.1,
      );
    }
    expect(env.pulseLevel).toBe(1);
    expect(env.supercruiseLevel).toBe(1);
    const superSpeed = driveSpeed({
      throttle: 1,
      gear: "pulse",
      boost: false,
      nearestClearance: 2 * LIGHT_YEAR,
      pulseLevel: env.pulseLevel,
      supercruiseLevel: env.supercruiseLevel,
    });
    expect(superSpeed).toBeGreaterThan(1e14);

    for (let i = 0; i < 30; i++) {
      env = stepDriveEnvelope(
        env,
        { gear: "pulse", throttle: 1, boost: false, nearestClearance: 1e10, active: true },
        0.1,
      );
    }
    expect(env.supercruiseLevel).toBe(0);
  });

  it("clamps throttle in [0, 1] and toggles manual gears", () => {
    expect(stepThrottlePercent(0.8, 0.5)).toBe(1);
    expect(stepThrottlePercent(0.2, -0.5)).toBe(0);
    expect(nextManualGear("normal")).toBe("pulse");
    expect(nextManualGear("pulse")).toBe("normal");
  });
});
