import { describe, expect, it } from "vitest";

import { avoid, type Obstacle, RESPONSE, speedLimit } from "./governor.ts";

const star: Obstacle = { offset: [1000, 0, 0], safeRadius: 100, influenceRadius: 5000, cushion: 100 };

describe("speedLimit", () => {
  const ahead: [number, number, number] = [1, 0, 0];
  const dt = 0.5;

  it("is unlimited with nothing near or in the way", () => {
    expect(speedLimit([], ahead, dt)).toBe(Infinity);
    expect(speedLimit([{ ...star, offset: [-6000, 0, 0] }], ahead, dt)).toBe(Infinity);
    expect(speedLimit([{ ...star, offset: [6000, 5001, 0] }], ahead, dt)).toBe(Infinity);
  });

  it("is proportional to the clearance above the nearest safe radius", () => {
    const far: Obstacle = { offset: [0, 3000, 0], safeRadius: 100, influenceRadius: 5000, cushion: 100 };
    expect(speedLimit([star, far], ahead, dt)).toBeCloseTo(RESPONSE * 900, 6);
  });

  it("stops the frame at the edge of an influence across the path", () => {
    // The stop is aimed at 99% of the 5000 m radius: with a miss distance of 3000 m it sits
    // sqrt(4950² - 3000²) before the closest approach, 5000 m ahead.
    const entry = 5000 - Math.sqrt(4950 ** 2 - 3000 ** 2);
    expect(speedLimit([{ ...star, offset: [5000, 3000, 0] }], ahead, dt)).toBeCloseTo(entry / dt, 6);
  });

  it("limits only the inward speed during a glancing pass", () => {
    const near: Obstacle = { ...star, offset: [110, 0, 0] };
    const inward = speedLimit([near], ahead, dt);
    const grazing = speedLimit([near], [0.1, Math.sqrt(0.99), 0], dt);
    expect(grazing * 0.1).toBeCloseTo(inward);
  });

  it("still allows a crawl at the safe radius, so the ship can leave", () => {
    expect(speedLimit([{ ...star, offset: [100, 0, 0] }], ahead, dt)).toBeGreaterThan(0);
  });

  it("never limits speed when pointing away from or perpendicular to a body inside its influence", () => {
    expect(speedLimit([{ ...star, offset: [500, 0, 0] }], [-1, 0, 0], dt)).toBe(Infinity);
    expect(speedLimit([{ ...star, offset: [500, 0, 0] }], [0, 1, 0], dt)).toBe(Infinity);
  });
});

describe("avoid", () => {
  it("leaves the velocity alone away from anything", () => {
    expect(avoid([5, -3, 2], [star])).toEqual([5, -3, 2]);
  });

  it("removes the approach at the safe radius but keeps the sideways motion", () => {
    const [x, y, z] = avoid([10, 4, 0], [{ ...star, offset: [100, 0, 0] }]);
    expect(x).toBeCloseTo(0, 9);
    expect(y).toBe(4);
    expect(z).toBe(0);
  });

  it("removes part of the approach on the way in", () => {
    const [x] = avoid([10, 0, 0], [{ ...star, offset: [150, 0, 0] }]);
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(10);
  });

  it("never slows a ship leaving", () => {
    expect(avoid([-10, 0, 0], [{ ...star, offset: [120, 0, 0] }])).toEqual([-10, 0, 0]);
  });

  it("pushes a ship inside the safe radius back out", () => {
    const [x] = avoid([0, 0, 0], [{ ...star, offset: [50, 0, 0] }]);
    expect(x).toBeLessThan(0);
  });
});
