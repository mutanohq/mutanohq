import { describe, expect, it } from "vitest";

import type { BlackHole, Star } from "../universe/bodies.ts";
import { offsetTo, positionAt } from "../universe/position.ts";
import { LIGHT_YEAR, SCHWARZSCHILD_RADIUS_PER_SOLAR_MASS, SOLAR_RADIUS } from "../universe/units.ts";
import {
  BLACK_HOLE_EXIT_SECONDS,
  CHARGE_SECONDS,
  EXIT_SECONDS,
  TRANSIT_SECONDS,
  WarpDrive,
  warpDestination,
} from "./warp.ts";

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

const blackHole = (ly: [number, number, number], normal: [number, number, number] = [0.1, 0.99, 0.1]): BlackHole => ({
  kind: "black-hole",
  id: 99,
  ly,
  mass: 1e6,
  radius: 1e6 * SCHWARZSCHILD_RADIUS_PER_SOLAR_MASS,
  disk: {
    inner: 2.6,
    outer: 24,
    luminosity: 1e6,
    temperature: 5600,
    normal,
  },
  color: [1, 0.9, 0.72],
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

  it("closes smoothly in log-space without a jump at transit handoff and peels streaks early", () => {
    const start = positionAt([0, 0, 0]);
    const target = star([120, -40, 30]);
    const drive = new WarpDrive();
    expect(drive.start(start, target, 0)).toBe(true);

    let pos = start;
    const dt = 0.05;
    let prevDist = Math.hypot(...offsetTo(pos, target.ly));
    let lastTransitDist = prevDist;
    let monotonic = true;
    let firstExitDist = 0;
    let midExitStretch = 1;
    let stillGlidingAtMidExit = false;

    const maxSteps = Math.ceil((CHARGE_SECONDS + TRANSIT_SECONDS + EXIT_SECONDS + 1) / dt);
    for (let i = 0; i < maxSteps; i++) {
      const step = drive.step(dt, pos);
      if (step.position) {
        pos = step.position;
      }
      const dist = Math.hypot(...offsetTo(pos, target.ly));
      if (step.phase === "transit") {
        if (dist > prevDist * 1.0001) {
          monotonic = false;
        }
        lastTransitDist = dist;
      }
      if (step.justExitedTransit) {
        firstExitDist = dist;
      }
      if (step.phase === "exit" && step.progress > 0.55) {
        midExitStretch = Math.min(midExitStretch, step.stretch);
        if (dist < prevDist) {
          stillGlidingAtMidExit = true;
        }
      }
      prevDist = dist;
      if (step.finished) {
        break;
      }
    }

    expect(monotonic).toBe(true);
    expect(firstExitDist).toBeGreaterThan(0);
    expect(lastTransitDist / firstExitDist).toBeLessThan(3);
    expect(midExitStretch).toBe(0);
    expect(stillGlidingAtMidExit).toBe(true);
  });

  it("aligns black-hole arrivals near the equatorial disk plane at 10 Rs with tilted up", () => {
    const start = positionAt([0, 0, 0]);
    const target = blackHole([20, 80, -30], [0.15, 0.97, 0.19]);
    const drive = new WarpDrive();
    expect(drive.start(start, target, 0)).toBe(true);

    let pos = start;
    let finalUp: [number, number, number] | null = null;
    const dt = 0.05;
    const maxSteps = Math.ceil((CHARGE_SECONDS + TRANSIT_SECONDS + BLACK_HOLE_EXIT_SECONDS + 1) / dt);
    for (let i = 0; i < maxSteps; i++) {
      const step = drive.step(dt, pos);
      if (step.position) {
        pos = step.position;
      }
      if (step.up) {
        finalUp = [...step.up];
      }
      if (step.finished) {
        break;
      }
    }

    const offset = offsetTo(pos, target.ly);
    const distance = Math.hypot(...offset);
    expect(distance / target.radius).toBeCloseTo(10, 1);
    const axis = [-offset[0] / distance, -offset[1] / distance, -offset[2] / distance];
    const normalLen = Math.hypot(...target.disk!.normal);
    const norm = target.disk!.normal.map((c) => c / normalLen);
    const dotNormal = axis[0]! * norm[0]! + axis[1]! * norm[1]! + axis[2]! * norm[2]!;
    expect(dotNormal).toBeGreaterThan(0.02);
    expect(dotNormal).toBeLessThan(0.08);
    expect(finalUp).not.toBeNull();
    expect(Math.abs(1 - Math.hypot(...finalUp!))).toBeLessThan(1e-4);
    expect(distance).toBeLessThan(LIGHT_YEAR);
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
