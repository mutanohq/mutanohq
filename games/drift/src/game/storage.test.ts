import { describe, expect, it } from "vitest";

import type { Star } from "../universe/bodies.ts";
import { SOLAR_RADIUS } from "../universe/units.ts";
import { extractCodexEntry } from "./codex.ts";
import {
  createWorld,
  DEFAULT_SETTINGS,
  deleteWorld,
  findWorldBySeed,
  loadSettings,
  loadWorlds,
  renameWorld,
  saveSettings,
  type StorageLike,
  upsertWorld,
} from "./storage.ts";

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

const STAR: Star = {
  kind: "star",
  id: 55,
  ly: [3, 4, 5],
  luminosity: 1,
  temperature: 5800,
  radius: SOLAR_RADIUS,
  mass: 1,
  stage: "main-sequence",
  color: [1, 1, 1],
};

describe("storage", () => {
  it("sanitizes and persists settings safely", () => {
    const store = memoryStorage();
    expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS);

    const saved = saveSettings(
      {
        quality: "low",
        fov: 120,
        mouseSensitivity: 0.1,
        invertY: true,
        masterVolume: -2,
        blackHolePull: false,
      },
      store,
    );
    expect(saved.fov).toBe(85);
    expect(saved.mouseSensitivity).toBe(0.3);
    expect(saved.masterVolume).toBe(0);
    expect(loadSettings(store)).toEqual(saved);
  });

  it("creates, upserts, renames, finds, and deletes world saves", () => {
    const store = memoryStorage();
    const w1 = createWorld({ seed: 12345, name: "Outpost One", nowMs: 100 });
    w1.entries.push(extractCodexEntry(STAR, { inEclipse: false, nowMs: 120 }));
    w1.shipPosition = { cell: [3, 4, 5], local: [1e9, 0, 0] };

    let worlds = upsertWorld([], w1, store);
    expect(findWorldBySeed(worlds, 12345)?.name).toBe("Outpost One");
    expect(loadWorlds(store)[0]?.entries).toHaveLength(1);

    worlds = renameWorld(worlds, w1.id, "Cinder Sector", store);
    expect(loadWorlds(store)[0]?.name).toBe("Cinder Sector");

    worlds = deleteWorld(worlds, w1.id, store);
    expect(loadWorlds(store)).toHaveLength(0);
  });
});
