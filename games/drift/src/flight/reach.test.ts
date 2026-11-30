import { describe, expect, it } from "vitest";

import type { BlackHole } from "../universe/bodies.ts";
import { obstacleOf, viewingDistance } from "./reach.ts";

const hole = (disk: BlackHole["disk"]): BlackHole => ({
  kind: "black-hole",
  id: 1,
  ly: [0, 0, 0],
  mass: 10,
  radius: 3e4,
  disk,
  color: [1, 1, 1],
});

describe("viewingDistance", () => {
  it("stops close enough to a black hole for its shadow to fill a good part of the view", () => {
    const disk = {
      inner: 3,
      outer: 20,
      luminosity: 1e4,
      temperature: 8000,
      normal: [0, 1, 0] as [number, number, number],
    };
    for (const body of [hole(null), hole(disk)]) {
      expect(viewingDistance(body)).toBe(10 * body.radius);
      expect(viewingDistance(body)).toBeGreaterThan(2 * obstacleOf(body, [0, 0, 0]).safeRadius);
    }
  });
});
