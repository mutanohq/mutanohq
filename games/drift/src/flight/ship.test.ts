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
