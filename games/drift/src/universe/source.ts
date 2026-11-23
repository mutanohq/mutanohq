import type { BlackHole, Star } from "./bodies.ts";
import type { Nebula } from "./nebulae.ts";
import type { Planet } from "./planets.ts";
import type { Position } from "./position.ts";

export type UniverseMode = "procedural" | "real";

// Stack-agnostic celestial data boundary shared across physics, rendering, map, and codex.
export interface UniverseSource {
  readonly mode: UniverseMode;
  readonly seed: number;
  readonly stars: readonly Star[];
  readonly blackHoles: readonly BlackHole[];
  update(position: Position): boolean;
  planetsOf(star: Star): readonly Planet[];
  nebulaeOf(star: Star): readonly Nebula[];
  ensureNebula(star: Star): readonly Nebula[];
}
