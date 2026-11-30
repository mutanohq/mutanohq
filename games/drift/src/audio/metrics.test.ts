import { describe, expect, it } from "vitest";

import { computeSoundMetrics, type SoundInput } from "./metrics.ts";

const BASE: SoundInput = {
  maxAngularRadius: 0,
  blackHoleRadii: null,
  speed: 0,
  thrust: 0,
  angularSpeed: 0,
  warpPhase: "idle",
  warpProgress: 0,
  inEclipse: false,
};

describe("computeSoundMetrics", () => {
  it("stays quiet in empty deep void", () => {
    const voidState = computeSoundMetrics(BASE);
    expect(voidState.scaleRumble).toBe(0);
    expect(voidState.blackHoleDrone).toBe(0);
    expect(voidState.warpGain).toBe(0);
    expect(voidState.voidRoomTone).toBeLessThan(0.2);
  });

  it("swells scale rumble as a massive body fills the screen", () => {
    const far = computeSoundMetrics({ ...BASE, maxAngularRadius: 0.04 });
    const looming = computeSoundMetrics({ ...BASE, maxAngularRadius: 0.6 });
    expect(far.scaleRumble).toBe(0);
    expect(looming.scaleRumble).toBeGreaterThan(0.7);
  });

  it("escalates black-hole drone and tidal distortion near the horizon", () => {
    const distant = computeSoundMetrics({ ...BASE, blackHoleRadii: 120 });
    const close = computeSoundMetrics({ ...BASE, blackHoleRadii: 4 });
    expect(close.blackHoleDrone).toBeGreaterThan(distant.blackHoleDrone);
    expect(close.tidalDistortion).toBeGreaterThan(0.8);
    expect(close.hullStress).toBeGreaterThan(0.6);
  });

  it("shapes warp gain and pitch across phases and softens room tone in eclipse", () => {
    const charge = computeSoundMetrics({ ...BASE, warpPhase: "charge", warpProgress: 0.8 });
    const transit = computeSoundMetrics({ ...BASE, warpPhase: "transit", warpProgress: 0.5 });
    const eclipse = computeSoundMetrics({ ...BASE, inEclipse: true });
    expect(transit.warpGain).toBeGreaterThan(charge.warpGain);
    expect(transit.warpPitch).toBeGreaterThan(charge.warpPitch);
    expect(eclipse.voidRoomTone).toBeLessThan(computeSoundMetrics(BASE).voidRoomTone);
  });

  it("keeps mouse turns silent and makes Hyperdrive louder than normal cruise", () => {
    const idle = computeSoundMetrics(BASE);
    const cruise = computeSoundMetrics({ ...BASE, throttle: 0.8, thrust: 0.8, boostLevel: 0.9 });
    const pulse = computeSoundMetrics({
      ...BASE,
      throttle: 1,
      thrust: 1,
      pulseLevel: 1,
      supercruiseLevel: 0.8,
    });
    const turning = computeSoundMetrics({ ...BASE, angularSpeed: 0.75 });
    const warp = computeSoundMetrics({ ...BASE, warpPhase: "transit", warpProgress: 0.2 });

    expect(idle.engineHum).toBeCloseTo(0.06, 4);
    expect(idle.engineRoar).toBe(0);
    expect(idle.rcsJet).toBe(0);

    expect(turning.rcsJet).toBe(0);
    expect(turning.hullStress).toBe(0);

    expect(cruise.engineHum).toBeGreaterThan(idle.engineHum);
    expect(cruise.engineRoar).toBeGreaterThan(0.7);
    expect(pulse.enginePitch).toBeGreaterThan(cruise.enginePitch);
    expect(warp.warpGain).toBeGreaterThan(0.95);
    expect(warp.engineRoar).toBeGreaterThanOrEqual(cruise.engineRoar);
  });
});
