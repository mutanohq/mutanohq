import { describe, expect, it } from "vitest";

import type { BlackHole, Star } from "../universe/bodies.ts";
import { planetarySystem } from "../universe/planets.ts";
import { offsetTo, positionAt } from "../universe/position.ts";
import { LIGHT_YEAR, SCHWARZSCHILD_RADIUS_PER_SOLAR_MASS, SOLAR_RADIUS } from "../universe/units.ts";
import { obstacleOf, offsetOf, viewingDistance } from "./reach.ts";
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
  it("resolves a small horizon after crossing thousands of light-years", () => {
    const hole = { ...blackHole([8742.234, -3536.873, 1284.52]), radius: 12000 };
    const start = positionAt([1.48, 23.42, -8.33]);
    const destination = warpDestination(start, hole, 0)!;
    expect(Math.abs(Math.hypot(...offsetTo(destination, hole.ly)) - 120000)).toBeLessThan(3);
  });

  it("allows manual skimming five percent above a star while keeping the autopilot orbit", () => {
    const sun = star([0, 0, 0]);
    expect(obstacleOf(sun, [0, 0, SOLAR_RADIUS]).safeRadius / sun.radius).toBeCloseTo(1.05);
    expect(viewingDistance(sun) / sun.radius).toBeCloseTo(1.72);
  });

  it("refuses targets inside MIN_WARP_DISTANCE", () => {
    const start = positionAt([0, 0, 0]);
    const close = star([0.005, 0, 0]);
    expect(warpDestination(start, close, 0)).toBeNull();
    const drive = new WarpDrive();
    expect(drive.start(start, close, 0)).toBe(false);
    expect(drive.active).toBe(false);
  });

  it("lands close enough for the star to span the default vertical field of view", () => {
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
      const step = drive.step(pos, { dt, time: i * dt });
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
    expect(remaining).toBeCloseTo(1.72 * SOLAR_RADIUS, -5);
    expect(remaining).toBeGreaterThan(obstacleOf(target, [0, 0, 0]).safeRadius);
    expect(remaining).toBeCloseTo(viewingDistance(target), -5);
  });

  it("arrives above the moving planet, inside even the innermost ring", () => {
    const planet = planetarySystem(star([120, -40, 30]))[0]!;
    const world = { ...planet, ring: { inner: 1.3, outer: 2.8 } };
    const drive = new WarpDrive();
    let pos = positionAt([0, 0, 0]);
    expect(drive.start(pos, world, 0)).toBe(true);
    let time = 0;
    while (drive.active && time < 10) {
      time += 0.1;
      pos = drive.step(pos, { dt: 0.1, time }).position ?? pos;
    }
    const distance = Math.hypot(...offsetOf(world, pos, time));
    expect(distance).toBeGreaterThan(obstacleOf(world, [0, 0, 0]).safeRadius);
    expect(distance / world.radius).toBeCloseTo(1.25, 4);
    expect(viewingDistance(planet)).toBe(viewingDistance(world));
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
      const step = drive.step(pos, { dt, time: i * dt });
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
    expect(exitDistances[exitDistances.length - 1]!).toBeCloseTo(1.72 * SOLAR_RADIUS, -5);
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
      const step = drive.step(pos, { dt, time: i * dt });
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

  it("builds streaks continuously through launch and enters the shroud before handoff", () => {
    let position = positionAt([0, 0, 0]);
    const drive = new WarpDrive();
    drive.start(position, blackHole([20, 80, -30], [0, 1, 0]), 0);
    let stretch = 0;
    let fog = 0;
    let handoffFog = 0;
    let peak = 0;
    let clearing = 0;
    let duration = 0;
    for (let i = 0; i < 840; i++) {
      const step = drive.step(position, { dt: 1 / 60, time: i / 60 });
      position = step.position ?? position;
      expect(Math.abs(step.stretch - stretch)).toBeLessThan(0.08);
      expect(Math.abs((step.shroud?.fog ?? 0) - fog)).toBeLessThan(0.04);
      stretch = step.stretch;
      fog = step.shroud?.fog ?? 0;
      if (step.phase === "exit" && fog > 0 && fog < 1) {
        clearing += 1 / 60;
      }
      if (step.finished) {
        duration = (i + 1) / 60;
      }
      peak = Math.max(peak, stretch);
      if (step.justExitedTransit) {
        handoffFog = fog;
      }
    }
    expect(handoffFog).toBe(1);
    expect(duration).toBeCloseTo(12, 0);
    expect(clearing).toBeGreaterThan(3.8);
    expect(peak).toBeGreaterThan(0.9);
    expect(fog).toBe(0);
  });

  it("eases dust in across the whole transit and out through the closing glide", () => {
    const start = positionAt([0, 0, 0]);
    const drive = new WarpDrive();
    drive.start(start, blackHole([20, 80, -30], [0, 1, 0]), 0);
    drive.step(start, { dt: CHARGE_SECONDS, time: 0 });
    let position = start;
    let time = CHARGE_SECONDS;
    const advance = (dt: number) => {
      const step = drive.step(position, { dt, time });
      position = step.position ?? position;
      time += dt;
      return step.shroud?.fog ?? 0;
    };
    const first = advance(TRANSIT_SECONDS * 0.1);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.04);
    expect(advance(TRANSIT_SECONDS * 0.4)).toBeCloseTo(0.5);
    expect(advance(TRANSIT_SECONDS * 0.5)).toBeCloseTo(1);
    expect(advance(2.6)).toBeCloseTo(1);
    expect(advance(2)).toBeCloseTo(0.5, 1);
    expect(advance(1.9)).toBeLessThan(0.01);
  });

  it("matches the closing speed on both sides of the glide handoff", () => {
    const start = positionAt([0, 0, 0]);
    const drive = new WarpDrive();
    drive.start(start, star([120, 0, 0]), 0);
    drive.step(start, { dt: CHARGE_SECONDS, time: 0 });
    const transit = drive.step(start, { dt: TRANSIT_SECONDS - 0.001, time: CHARGE_SECONDS });
    const glide = drive.step(transit.position!, { dt: 0.0011, time: CHARGE_SECONDS + TRANSIT_SECONDS });
    expect(glide.justExitedTransit).toBe(true);
    expect(transit.speed / glide.speed).toBeCloseTo(1, 1);
  });

  it("fades from the current streaks and dust when a jump is interrupted", () => {
    const start = positionAt([0, 0, 0]);
    const drive = new WarpDrive();
    drive.start(start, blackHole([20, 80, -30], [0, 1, 0]), 0);
    drive.step(start, { dt: CHARGE_SECONDS, time: 0 });
    const before = drive.step(start, { dt: TRANSIT_SECONDS / 2, time: CHARGE_SECONDS });
    drive.cancel();
    const after = drive.step(before.position!, { dt: 0, time: CHARGE_SECONDS + TRANSIT_SECONDS / 2 });
    expect(after.stretch).toBeCloseTo(before.stretch);
    expect(after.shroud?.fog).toBeCloseTo(before.shroud!.fog);
  });

  it("aligns black-hole arrivals near the equatorial disk plane at 10 Rs with tilted up", () => {
    const start = positionAt([0, 0, 0]);
    const target = blackHole([20, 80, -30], [0.15, 0.97, 0.19]);
    const drive = new WarpDrive();
    expect(drive.start(start, target, 0)).toBe(true);

    let pos = start;
    let finalUp: [number, number, number] | null = null;
    let exitShroud;
    let firstRevealRadii = Infinity;
    const dt = 0.05;
    const maxSteps = Math.ceil((CHARGE_SECONDS + TRANSIT_SECONDS + BLACK_HOLE_EXIT_SECONDS + 1) / dt);
    for (let i = 0; i < maxSteps; i++) {
      const step = drive.step(pos, { dt, time: i * dt });
      if (step.position) {
        pos = step.position;
      }
      if (step.up) {
        finalUp = [...step.up];
      }
      if (step.justExitedTransit) {
        exitShroud = step.shroud;
      }
      if (step.phase === "exit" && step.shroud && step.shroud.clear > 0 && firstRevealRadii === Infinity) {
        firstRevealRadii = Math.hypot(...offsetTo(pos, target.ly)) / target.radius;
      }
      if (step.finished) {
        break;
      }
    }

    const offset = offsetTo(pos, target.ly);
    expect(exitShroud).toEqual({ fog: 1, clear: 0 });
    expect(firstRevealRadii).toBeLessThan(16);
    expect(firstRevealRadii).toBeGreaterThan(10);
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
    drive.step(start, { dt: 0.5, time: 0.5 });
    drive.cancel();
    expect(drive.active).toBe(false);
    expect(drive.phase).toBe("idle");
  });
});
