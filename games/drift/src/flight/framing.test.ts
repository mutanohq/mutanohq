import { describe, expect, it } from "vitest";

import { CameraAxis, lensMagnification } from "./framing.ts";

describe("camera framing", () => {
  it("eases orbit input to rest without overshoot at different frame rates", () => {
    const run = (fps: number) => {
      const yaw = new CameraAxis();
      yaw.target = 1;
      yaw.advance(1 / fps);
      expect(yaw.value).toBeGreaterThan(0);
      expect(yaw.value).toBeLessThan(0.25);
      for (let i = 1; i < fps / 10; i++) {
        yaw.advance(1 / fps);
      }
      const mid = yaw.value;
      yaw.advance(0.4);
      expect(yaw.value).toBeLessThanOrEqual(1);
      expect(yaw.value).toBeCloseTo(1, 3);
      return mid;
    };
    expect(run(30)).toBeCloseTo(run(120), 6);
  });

  it("recenters by the short arc even after several full orbits", () => {
    const yaw = new CameraAxis();
    yaw.value = 6 * Math.PI - 0.25;
    yaw.recenterYaw();
    yaw.advance(0.1);
    expect(Math.cos(yaw.value)).toBeGreaterThan(Math.cos(0.25));
    expect(Math.sin(yaw.value)).toBeLessThan(0);
  });

  it("fills the default frame with the shadow at ten radii and restores the wide view on departure", () => {
    const shadowHalfAngle = Math.asin((1.5 * Math.sqrt(3) * Math.sqrt(0.9)) / 10);
    const fraction = (Math.tan(shadowHalfAngle) * lensMagnification(10)) / Math.tan((33 * Math.PI) / 180);
    expect(fraction).toBeGreaterThan(1);
    expect(fraction).toBeLessThan(1.2);
    expect(lensMagnification(20)).toBeLessThan(lensMagnification(10));
    expect(lensMagnification(20)).toBeGreaterThan(1);
    expect(lensMagnification(Infinity)).toBe(1);
  });
});
