import { describe, expect, it } from "vitest";

import type { Star } from "../universe/bodies.ts";
import { offsetTo, positionAt } from "../universe/position.ts";
import { SOLAR_RADIUS } from "../universe/units.ts";
import { CHARGE_SECONDS, EXIT_SECONDS, TRANSIT_SECONDS, WarpDrive, warpDestination } from "./warp.ts";

const star = (ly: [number, number, number]): Star => ({
  kind: "star",
  id: 42,
  ly,
  luminosity: 1,
  temperature: 5800,
  radius: SOLAR_RADIUS,
  mass: 1,
  stage: "main-sequence",
  color: [1, 0.96, 0.9],
});

describe("WarpDrive", () => {
  it("refuses targets inside MIN_WARP_DISTANCE", () => {
    const start = positionAt([0, 0, 0]);
    const close = star([0.005, 0, 0]);
    expect(warpDestination(start, close, 0)).toBeNull();
    const drive = new WarpDrive();
    expect(drive.start(start, close, 0)).toBe(false);
    expect(drive.active).toBe(false);
  });

  it("completes charge -> transit -> exit -> idle and lands in system outskirts", () => {
    const start = positionAt([0, 0, 0]);
    const target = star([120, -40, 30]);
    const drive = new WarpDrive();
    expect(drive.start(start, target, 0)).toBe(true);
    expect(drive.phase).toBe("charge");

    let pos = start;
    const dt = 0.1;
    let sawTransit = false;
    let sawExit = false;
    let finished = false;
    const maxSteps = Math.ceil((CHARGE_SECONDS + TRANSIT_SECONDS + EXIT_SECONDS + 1) / dt);
    for (let i = 0; i < maxSteps; i++) {
      const step = drive.step(dt, pos);
      if (step.position) {
        pos = step.position;
      }
      if (step.phase === "transit") {
        sawTransit = true;
      }
      if (step.phase === "exit") {
        sawExit = true;
      }
      if (step.finished) {
        finished = true;
        break;
      }
    }

    expect(sawTransit).toBe(true);
    expect(sawExit).toBe(true);
    expect(finished).toBe(true);
    expect(drive.active).toBe(false);
    const remaining = Math.hypot(...offsetTo(pos, target.ly));
    expect(remaining).toBeCloseTo(6 * SOLAR_RADIUS, -5);
  });

  it("holds charge cleanly, fires justLaunched once on transit entry, and decelerates into final standoff", () => {
    const start = positionAt([0, 0, 0]);
    const target = star([120, -40, 30]);
    const drive = new WarpDrive();
    expect(drive.start(start, target, 0)).toBe(true);
    expect(drive.phase).toBe("charge");

    let pos = start;
    const dt = 0.1;
    let chargeMoved = false;
    let launchCount = 0;
    let exitTransitCount = 0;
    const exitDistances: number[] = [];
    const maxSteps = Math.ceil((CHARGE_SECONDS + TRANSIT_SECONDS + EXIT_SECONDS + 1) / dt);
    for (let i = 0; i < maxSteps; i++) {
      const step = drive.step(dt, pos);
      if (step.position) {
        pos = step.position;
      }
      if (step.phase === "charge" && Math.hypot(...offsetTo(pos, [0, 0, 0])) > 0) {
        chargeMoved = true;
      }
      if (step.justLaunched) {
        launchCount += 1;
      }
      if (step.justExitedTransit) {
        exitTransitCount += 1;
      }
      if (step.phase === "exit") {
        exitDistances.push(Math.hypot(...offsetTo(pos, target.ly)));
      }
      if (step.finished) {
        exitDistances.push(Math.hypot(...offsetTo(pos, target.ly)));
        break;
      }
    }

    expect(chargeMoved).toBe(false);
    expect(launchCount).toBe(1);
    expect(exitTransitCount).toBe(1);
    expect(exitDistances.length).toBeGreaterThan(5);
    expect(exitDistances[0]!).toBeGreaterThan(exitDistances[exitDistances.length - 1]!);
    expect(exitDistances[exitDistances.length - 1]!).toBeCloseTo(6 * SOLAR_RADIUS, -5);
  });

  it("cancels cleanly during charge", () => {
    const start = positionAt([0, 0, 0]);
    const target = star([5, 0, 0]);
    const drive = new WarpDrive();
    expect(drive.start(start, target, 0)).toBe(true);
    drive.step(0.5, start);
    drive.cancel();
    expect(drive.active).toBe(false);
    expect(drive.phase).toBe("idle");
  });
});
