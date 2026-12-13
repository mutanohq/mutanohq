import { describe, expect, it } from "vitest";

import { offsetTo, positionAt } from "../universe/position.ts";
import { LIGHT_YEAR, SOLAR_RADIUS } from "../universe/units.ts";
import type { Obstacle } from "./governor.ts";
import { moveShip, type Ship } from "./ship.ts";

const STAR_LY: [number, number, number] = [1, 0, 0];
const SAFE = 1.6 * SOLAR_RADIUS;

function obstaclesFor(ship: Ship): Obstacle[] {
  return [
    { offset: offsetTo(ship.position, STAR_LY), safeRadius: SAFE, influenceRadius: 1000 * SOLAR_RADIUS, cushion: SAFE },
  ];
}

describe("moveShip", () => {
  it("travels the same distance during acceleration on fast and slow displays", () => {
    const afterOneSecond = (fps: number) => {
      const ship: Ship = { position: positionAt([0, 0, 0]), velocity: [0, 0, 0] };
      for (let i = 0; i < fps; i++) {
        moveShip(ship, { direction: [1, 0, 0], speed: 1e6 }, [], 1 / fps);
      }
      return ship.position.local[0];
    };
    expect(afterOneSecond(30)).toBeCloseTo(afterOneSecond(144), 4);
  });

  it.each([30, 144])("builds speed promptly and carries momentum through a reversal at %i Hz", (fps) => {
    const ship: Ship = { position: positionAt([0, 0, 0]), velocity: [0, 0, 0] };
    const cruise = 8e7;
    for (let i = 0; i < fps / 2; i++) {
      moveShip(ship, { direction: [1, 0, 0], speed: cruise }, [], 1 / fps);
    }
    expect(ship.velocity[0] / cruise).toBeGreaterThan(0.6);
    expect(ship.velocity[0] / cruise).toBeLessThan(0.95);
    moveShip(ship, { direction: [-1, 0, 0], speed: cruise }, [], 1 / fps);
    expect(ship.velocity[0]).toBeGreaterThan(0);
    for (let i = 0; i < fps; i++) {
      moveShip(ship, { direction: [-1, 0, 0], speed: cruise }, [], 1 / fps);
    }
    expect(ship.velocity[0]).toBeLessThan(-0.8 * cruise);
  });

  it("coasts along the original vector while braking, even when the nose turns", () => {
    const ship: Ship = { position: positionAt([0, 0, 0]), velocity: [1e6, 0, 0] };
    moveShip(ship, { direction: [0, 0, -1], speed: 0 }, [], 0.1);
    expect(ship.velocity[0]).toBeGreaterThan(5e5);
    expect(ship.velocity[0]).toBeLessThan(1e6);
    expect(ship.velocity[2]).toBe(0);
  });

  it.each([1 / 144, 1 / 60, 0.1])("never comes inside a body's safe radius at full speed (dt %f)", (dt) => {
    const ship: Ship = { position: positionAt([0, 0, 0]), velocity: [0, 0, 0] };
    let closest = Infinity;
    for (let frame = 0; frame < 120 / dt; frame++) {
      moveShip(ship, { direction: [1, 0, 0], speed: 1e20 }, obstaclesFor(ship), dt);
      closest = Math.min(closest, Math.hypot(...offsetTo(ship.position, STAR_LY)));
    }
    // It does arrive: the approach ends inside the cushion that starts at twice the safe radius.
    expect(closest).toBeGreaterThanOrEqual(SAFE);
    expect(closest).toBeLessThan(2 * SAFE);
  });

  it("reaches a requested speed many orders of magnitude away within a few seconds", () => {
    const ship: Ship = { position: positionAt([0, 0, 0]), velocity: [0, 0, 0] };
    for (let frame = 0; frame < 4 * 60; frame++) {
      moveShip(ship, { direction: [0, 0, -1], speed: LIGHT_YEAR }, [], 1 / 60);
    }
    expect(Math.hypot(...ship.velocity) / LIGHT_YEAR).toBeCloseTo(1, 1);
    expect(ship.velocity[2]).toBeLessThan(0);
  });

  it("comes to rest when asked to stop", () => {
    const ship: Ship = { position: positionAt([0, 0, 0]), velocity: [0, 0, -1e12] };
    for (let frame = 0; frame < 10 * 60; frame++) {
      moveShip(ship, { direction: [0, 0, -1], speed: 0 }, [], 1 / 60);
    }
    expect(Math.hypot(...ship.velocity)).toBe(0);
  });
});
