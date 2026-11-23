import { describe, expect, it } from "vitest";

import type { BlackHole, Star } from "../universe/bodies.ts";
import { planetarySystem } from "../universe/planets.ts";
import { EARTH_RADIUS, SOLAR_RADIUS } from "../universe/units.ts";
import { extractCodexEntry } from "./codex.ts";

const STAR: Star = {
  kind: "star",
  id: 101,
  ly: [1.2, -0.4, 2.5],
  luminosity: 4.5,
  temperature: 6200,
  radius: 1.4 * SOLAR_RADIUS,
  mass: 1.3,
  stage: "main-sequence",
  color: [1, 0.96, 0.9],
};

describe("codex extraction", () => {
  it("extracts metrics and tags for stars, planets, and black holes", () => {
    const starEntry = extractCodexEntry(STAR, { inEclipse: false, nowMs: 1_000 });
    expect(starEntry.kind).toBe("star");
    expect(starEntry.tags).toContain("main-sequence");
    expect(starEntry.metrics.some((m) => m.label === "Luminosity")).toBe(true);

    const planets = planetarySystem({
      ...STAR,
      id: 777,
    });
    const sample = planets[0] ?? {
      kind: "planet" as const,
      id: 778,
      star: STAR,
      index: 0,
      type: "ocean" as const,
      radius: EARTH_RADIUS,
      orbit: 3e9,
      period: 1e7,
      phase: 0,
      inclination: 0,
      node: 0,
      spinPeriod: 86_400,
      axialTilt: 0.3,
      albedo: 0.3,
      palette: [
        [0.02, 0.06, 0.2],
        [0.1, 0.2, 0.08],
        [0.5, 0.45, 0.38],
      ] as const,
      atmosphere: [0.3, 0.55, 1] as const,
      ring: { inner: 1.4, outer: 2.2 },
      seed: 9,
    };
    const planetEntry = extractCodexEntry(sample, { inEclipse: true, nowMs: 2_000 });
    expect(planetEntry.starId).toBe(sample.star.id);
    expect(planetEntry.tags).toContain("in eclipse");
    expect(planetEntry.metrics.some((m) => m.label === "Orbit")).toBe(true);

    const hole: BlackHole = {
      kind: "black-hole",
      id: 909,
      ly: [100, 0, 0],
      mass: 4.3e6,
      radius: 1.27e10,
      disk: {
        inner: 3,
        outer: 14,
        luminosity: 1e4,
        temperature: 4500,
        normal: [0, 1, 0],
      },
      color: [1, 0.8, 0.5],
    };
    const holeEntry = extractCodexEntry(hole, { inEclipse: false, nowMs: 3_000 });
    expect(holeEntry.tags).toContain("supermassive");
    expect(holeEntry.tags).toContain("accreting");
    expect(holeEntry.metrics.some((m) => m.label === "Horizon Radius")).toBe(true);
  });
});
