import { describe, expect, it } from "vitest";

import { BLACK_HOLE_POPULATIONS } from "./black-holes.ts";
import { positionAt } from "./position.ts";
import { Universe } from "./universe.ts";

describe("BLACK_HOLE_POPULATIONS", () => {
  it("generates black holes deterministically per seed and sector", () => {
    const rogue = BLACK_HOLE_POPULATIONS[2]!;
    expect(rogue.generate(101, [0, 0, 0])).toEqual(rogue.generate(101, [0, 0, 0]));
  });

  it("places rogue stellar black holes within casual drifting reach of a starting region", () => {
    const universe = new Universe(42);
    const origin = positionAt([0.5, 0.5, 0.5]);
    universe.update(origin);
    expect(universe.blackHoles.length).toBeGreaterThan(0);
    const distances = universe.blackHoles.map((hole) =>
      Math.hypot(hole.ly[0] - 0.5, hole.ly[1] - 0.5, hole.ly[2] - 0.5),
    );
    expect(Math.min(...distances)).toBeLessThan(120);
  });

  it("keeps accretion disk normals nearly galactic-horizontal with a gentle tilt", () => {
    const universe = new Universe(42);
    universe.update(positionAt([0.5, 0.5, 0.5]));
    const withDisks = universe.blackHoles.filter((hole) => hole.disk !== null);
    expect(withDisks.length).toBeGreaterThan(0);
    for (const hole of withDisks) {
      expect(hole.disk!.normal[1]).toBeGreaterThan(0.9);
    }
  });
});
