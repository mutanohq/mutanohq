import type { Position } from "../universe/position.ts";
import type { UniverseMode } from "../universe/source.ts";
import type { CodexEntry } from "./codex.ts";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type QualityPreset = "low" | "medium" | "high";

export interface Settings {
  quality: QualityPreset;
  fov: number;
  mouseSensitivity: number;
  invertY: boolean;
  masterVolume: number;
  blackHolePull: boolean;
}

export interface WorldSave {
  readonly id: string;
  name: string;
  readonly mode: UniverseMode;
  readonly seed: number;
  readonly createdAt: number;
  updatedAt: number;
  shipPosition: Position | null;
  shipOrientation: [number, number, number, number] | null;
  entries: CodexEntry[];
  visitedStarIds: number[];
}

export const DEFAULT_SETTINGS: Settings = {
  quality: "high",
  fov: 66,
  mouseSensitivity: 1,
  invertY: false,
  masterVolume: 0.75,
  blackHolePull: true,
};

const SETTINGS_KEY = "drift:settings:v1";
const WORLDS_KEY = "drift:worlds:v1";
const MAX_WORLDS = 40;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
}

export function sanitizeSettings(raw: Partial<Settings> | null | undefined): Settings {
  const quality: QualityPreset =
    raw?.quality === "low" || raw?.quality === "medium" || raw?.quality === "high"
      ? raw.quality
      : DEFAULT_SETTINGS.quality;
  return {
    quality,
    fov: clamp(Number(raw?.fov ?? DEFAULT_SETTINGS.fov), 50, 85),
    mouseSensitivity: clamp(Number(raw?.mouseSensitivity ?? DEFAULT_SETTINGS.mouseSensitivity), 0.3, 2.5),
    invertY: Boolean(raw?.invertY ?? DEFAULT_SETTINGS.invertY),
    masterVolume: clamp(Number(raw?.masterVolume ?? DEFAULT_SETTINGS.masterVolume), 0, 1),
    blackHolePull: Boolean(raw?.blackHolePull ?? DEFAULT_SETTINGS.blackHolePull),
  };
}

export function loadSettings(storage: StorageLike | null = defaultStorage()): Settings {
  if (!storage) {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) {
      return { ...DEFAULT_SETTINGS };
    }
    return sanitizeSettings(JSON.parse(raw) as Partial<Settings>);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings, storage: StorageLike | null = defaultStorage()): Settings {
  const clean = sanitizeSettings(settings);
  if (storage) {
    try {
      storage.setItem(SETTINGS_KEY, JSON.stringify(clean));
    } catch {
      // Storage quota or private browsing restriction; keep in-memory settings active.
    }
  }
  return clean;
}

function isValidVec3(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number" &&
    typeof value[2] === "number" &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1]) &&
    Number.isFinite(value[2])
  );
}

function sanitizeWorld(raw: unknown): WorldSave | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj["id"] !== "string" || typeof obj["seed"] !== "number" || !Number.isFinite(obj["seed"])) {
    return null;
  }
  const rawPos = obj["shipPosition"] as Record<string, unknown> | null | undefined;
  const shipPosition: Position | null =
    rawPos && isValidVec3(rawPos["cell"]) && isValidVec3(rawPos["local"])
      ? { cell: rawPos["cell"], local: rawPos["local"] }
      : null;
  const rawQuat = obj["shipOrientation"];
  const shipOrientation: [number, number, number, number] | null =
    Array.isArray(rawQuat) && rawQuat.length === 4 && rawQuat.every((n) => typeof n === "number" && Number.isFinite(n))
      ? [rawQuat[0] as number, rawQuat[1] as number, rawQuat[2] as number, rawQuat[3] as number]
      : null;
  const entries = Array.isArray(obj["entries"]) ? (obj["entries"] as CodexEntry[]) : [];
  const visitedStarIds = Array.isArray(obj["visitedStarIds"])
    ? (obj["visitedStarIds"] as unknown[]).filter((id): id is number => typeof id === "number")
    : [];
  const mode: UniverseMode = obj["mode"] === "real" ? "real" : "procedural";
  return {
    id: obj["id"],
    name: typeof obj["name"] === "string" && obj["name"].trim() ? obj["name"].trim() : `Sector ${obj["seed"]}`,
    mode,
    seed: obj["seed"],
    createdAt: typeof obj["createdAt"] === "number" ? obj["createdAt"] : Date.now(),
    updatedAt: typeof obj["updatedAt"] === "number" ? obj["updatedAt"] : Date.now(),
    shipPosition,
    shipOrientation,
    entries,
    visitedStarIds,
  };
}

export function loadWorlds(storage: StorageLike | null = defaultStorage()): WorldSave[] {
  if (!storage) {
    return [];
  }
  try {
    const raw = storage.getItem(WORLDS_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .map(sanitizeWorld)
      .filter((world): world is WorldSave => world !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export function saveWorlds(worlds: readonly WorldSave[], storage: StorageLike | null = defaultStorage()): WorldSave[] {
  const sorted = [...worlds].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_WORLDS);
  if (storage) {
    try {
      storage.setItem(WORLDS_KEY, JSON.stringify(sorted));
    } catch {
      // Ignore storage quota errors cleanly.
    }
  }
  return sorted;
}

export function createWorld(options: { seed: number; name?: string; mode?: UniverseMode; nowMs?: number }): WorldSave {
  const now = options.nowMs ?? Date.now();
  const trimmed = options.name?.trim();
  return {
    id: `${options.mode ?? "procedural"}-${options.seed}-${now.toString(36)}`,
    name: trimmed && trimmed.length > 0 ? trimmed : `Universe ${options.seed}`,
    mode: options.mode ?? "procedural",
    seed: options.seed,
    createdAt: now,
    updatedAt: now,
    shipPosition: null,
    shipOrientation: null,
    entries: [],
    visitedStarIds: [],
  };
}

export function upsertWorld(
  worlds: readonly WorldSave[],
  world: WorldSave,
  storage: StorageLike | null = defaultStorage(),
): WorldSave[] {
  const next = worlds.filter((item) => item.id !== world.id);
  next.unshift(world);
  return saveWorlds(next, storage);
}

export function renameWorld(
  worlds: readonly WorldSave[],
  id: string,
  name: string,
  storage: StorageLike | null = defaultStorage(),
): WorldSave[] {
  const trimmed = name.trim();
  if (!trimmed) {
    return [...worlds];
  }
  const next = worlds.map((world) => (world.id === id ? { ...world, name: trimmed, updatedAt: Date.now() } : world));
  return saveWorlds(next, storage);
}

export function deleteWorld(
  worlds: readonly WorldSave[],
  id: string,
  storage: StorageLike | null = defaultStorage(),
): WorldSave[] {
  const next = worlds.filter((world) => world.id !== id);
  return saveWorlds(next, storage);
}

export function findWorldBySeed(worlds: readonly WorldSave[], seed: number): WorldSave | undefined {
  return worlds.find((world) => world.seed === seed && world.mode === "procedural");
}

export function mostRecentWorld(worlds: readonly WorldSave[]): WorldSave | undefined {
  return [...worlds].sort((a, b) => b.updatedAt - a.updatedAt)[0];
}
