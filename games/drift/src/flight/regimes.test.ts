import { describe, expect, it } from "vitest";

import {
  clampSpeedForRegime,
  CRUISE_MAX,
  CRUISE_MIN,
  initialManualSpeed,
  nextManualRegime,
  ORBITAL_MAX,
  ORBITAL_MIN,
  regimeForSpeed,
  stepThrottle,
} from "./regimes.ts";

describe("regimes", () => {
  it("classifies and clamps orbital vs cruise speeds", () => {
    expect(regimeForSpeed(1e3)).toBe("orbital");
    expect(regimeForSpeed(1e8)).toBe("cruise");
    expect(clampSpeedForRegime(1, "orbital")).toBe(ORBITAL_MIN);
    expect(clampSpeedForRegime(1e9, "orbital")).toBe(ORBITAL_MAX);
    expect(clampSpeedForRegime(100, "cruise")).toBe(CRUISE_MIN);
    expect(clampSpeedForRegime(1e20, "cruise")).toBe(CRUISE_MAX);
    expect(nextManualRegime("orbital")).toBe("cruise");
    expect(nextManualRegime("cruise")).toBe("orbital");
  });

  it("jumps directly to responsive speed when throttling up from stop", () => {
    const startOrbital = stepThrottle(0, "orbital", 1.5);
    expect(startOrbital.setting).toBe(initialManualSpeed("orbital"));
    const startCruise = stepThrottle(0, "cruise", 1.5);
    expect(startCruise.setting).toBe(initialManualSpeed("cruise"));
    expect(stepThrottle(0, "orbital", 0.5).setting).toBe(0);
  });

  it("bridges cleanly between orbital and cruise on throttle and caps at CRUISE_MAX", () => {
    const up = stepThrottle(ORBITAL_MAX * 0.9, "orbital", 1.5);
    expect(up.regime).toBe("cruise");
    expect(up.setting).toBeGreaterThan(ORBITAL_MAX);

    const down = stepThrottle(CRUISE_MIN * 1.1, "cruise", 0.5);
    expect(down.regime).toBe("orbital");
    expect(down.setting).toBeLessThan(CRUISE_MIN);

    const capped = stepThrottle(CRUISE_MAX, "cruise", 10);
    expect(capped.setting).toBe(CRUISE_MAX);
  });
});
