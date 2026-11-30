import { describe, expect, it } from "vitest";

import { stepSteering, ZERO_ANGULAR_VELOCITY } from "./steering.ts";

describe("stepSteering", () => {
  it("smoothly eases a mouse impulse and conserves total turn angle across frame rates", () => {
    const runAtRate = (fps: number): number => {
      const dt = 1 / fps;
      let state = ZERO_ANGULAR_VELOCITY;
      let total = 0;
      const first = stepSteering(state, { mouseYaw: 0.12, mousePitch: 0, keyYaw: 0, keyPitch: 0, keyRoll: 0 }, dt);
      state = first.velocity;
      total += first.yaw;
      // Single frame does not snap the whole 0.12 rad immediately.
      expect(first.yaw).toBeLessThan(0.12);
      for (let i = 0; i < fps * 2; i++) {
        const step = stepSteering(state, { mouseYaw: 0, mousePitch: 0, keyYaw: 0, keyPitch: 0, keyRoll: 0 }, dt);
        state = step.velocity;
        total += step.yaw;
      }
      expect(state.yaw).toBe(0);
      return total;
    };

    const at60 = runAtRate(60);
    const at144 = runAtRate(144);
    expect(at60).toBeCloseTo(0.12, 3);
    expect(at144).toBeCloseTo(0.12, 3);
  });

  it("accelerates smoothly toward held key rates and decays to zero when released", () => {
    let state = ZERO_ANGULAR_VELOCITY;
    let previousRate = 0;
    for (let i = 0; i < 30; i++) {
      const step = stepSteering(state, { mouseYaw: 0, mousePitch: 0, keyYaw: 0, keyPitch: 1, keyRoll: -1 }, 1 / 60);
      expect(step.velocity.pitch).toBeGreaterThan(previousRate);
      expect(step.velocity.roll).toBeLessThan(0);
      previousRate = step.velocity.pitch;
      state = step.velocity;
    }
    expect(state.pitch).toBeGreaterThan(0.9);
    expect(state.roll).toBeLessThan(-1.2);

    for (let i = 0; i < 120; i++) {
      const step = stepSteering(state, { mouseYaw: 0, mousePitch: 0, keyYaw: 0, keyPitch: 0, keyRoll: 0 }, 1 / 60);
      state = step.velocity;
    }
    expect(state.pitch).toBe(0);
    expect(state.roll).toBe(0);
  });
});
