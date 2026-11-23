import { describe, expect, it } from "vitest";

import type { CodexEntry } from "./codex.ts";
import { evaluateMilestones } from "./milestones.ts";

function fakeEntry(id: number, overrides: Partial<CodexEntry>): CodexEntry {
  return {
    id,
    kind: "planet",
    name: `Body ${id}`,
    summary: "test body",
    tags: [],
    metrics: [],
    ly: [0, 0, 0],
    discoveredAt: 1000 + id,
    bookmarked: false,
    note: "",
    ...overrides,
  };
}

describe("milestones", () => {
  it("starts at base bonuses when empty and progressively unlocks exploration upgrades", () => {
    const empty = evaluateMilestones([]);
    expect(empty.unlockedCount).toBe(0);
    expect(empty.bonuses.scanRangeMultiplier).toBe(1);
    expect(empty.bonuses.warpSpeedMultiplier).toBe(1);
    expect(empty.bonuses.orbitMaxZoom).toBe(5.5);

    const rich = evaluateMilestones([
      fakeEntry(1, { planetType: "rocky", tags: ["rocky", "in eclipse"] }),
      fakeEntry(2, { planetType: "lava", tags: ["lava"] }),
      fakeEntry(3, { planetType: "ocean", tags: ["ocean"] }),
      fakeEntry(4, { kind: "nebula", tags: ["volumetric nebula"] }),
      fakeEntry(5, { kind: "black-hole", tags: ["black hole", "accreting"] }),
    ]);
    expect(rich.unlockedCount).toBe(5);
    expect(rich.bonuses.scanRangeMultiplier).toBeCloseTo(1.75, 2);
    expect(rich.bonuses.mapRangeMultiplier).toBeCloseTo(2.0, 2);
    expect(rich.bonuses.warpSpeedMultiplier).toBe(1.35);
    expect(rich.bonuses.orbitMaxZoom).toBe(9);
  });
});
