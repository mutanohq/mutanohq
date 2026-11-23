import { describe, expect, it } from "vitest";

import { mainSequenceStar, STAR_POPULATIONS, VISIBLE_FLUX } from "./stars.ts";
import { SOLAR_RADIUS } from "./units.ts";

describe("mainSequenceStar", () => {
  it("gives the Sun's radius and temperature for one solar luminosity", () => {
    const sun = mainSequenceStar(1);
    expect(sun.mass).toBeCloseTo(1, 5);
    expect(sun.radius / SOLAR_RADIUS).toBeCloseTo(1, 5);
    expect(sun.temperature).toBeCloseTo(5772, 0);
  });

  it("makes dim stars small, light, and red", () => {
    const dwarf = mainSequenceStar(0.002);
    expect(dwarf.mass).toBeLessThan(0.2);
    expect(dwarf.radius / SOLAR_RADIUS).toBeLessThan(0.25);
    expect(dwarf.temperature).toBeLessThan(3400);
  });
});

describe("STAR_POPULATIONS", () => {
  it("sizes each band's sectors so its brightest star fades to the visibility limit at its reach", () => {
    for (const band of STAR_POPULATIONS) {
      const reachLy = band.reach * band.sectorSize;
      expect((4 * band.minLuminosity) / reachLy ** 2).toBeCloseTo(VISIBLE_FLUX, 10);
    }
  });

  it("generates the same stars for the same seed and sector, inside that sector and their band", () => {
    const band = STAR_POPULATIONS[9]!;
    const sector: [number, number, number] = [3, -2, 11];
    const stars = band.generate(77, sector);
    expect(band.generate(77, sector)).toEqual(stars);
    expect(stars.length).toBeGreaterThan(0);
    for (const star of stars) {
      for (let axis = 0; axis < 3; axis++) {
        const min = sector[axis]! * band.sectorSize;
        expect(star.ly[axis]).toBeGreaterThanOrEqual(min);
        expect(star.ly[axis]).toBeLessThan(min + band.sectorSize);
      }
      expect(star.luminosity).toBeGreaterThanOrEqual(band.minLuminosity);
      expect(star.luminosity).toBeLessThan(4 * band.minLuminosity);
    }
  });

  it("fills space with about the density of stars around the Sun", () => {
    // Each band holds its share of 0.004 stars per cubic light-year, and clusters average out.
    for (const band of STAR_POPULATIONS.slice(5, 8)) {
      let stars = 0;
      for (let i = 0; i < 400; i++) {
        stars += band.generate(5, [i * 7, -i * 3, i * 11]).length;
      }
      const density = stars / (400 * band.sectorSize ** 3 * band.share);
      expect(density).toBeGreaterThan(0.004 * 0.6);
      expect(density).toBeLessThan(0.004 * 1.5);
    }
  });
});
