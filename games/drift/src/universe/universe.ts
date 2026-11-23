import { BLACK_HOLE_POPULATIONS } from "./black-holes.ts";
import type { BlackHole, Star } from "./bodies.ts";
import { type Nebula, systemNebulae } from "./nebulae.ts";
import { type Planet, planetarySystem } from "./planets.ts";
import { absoluteLy, type Position } from "./position.ts";
import { SectorField } from "./sector-field.ts";
import type { UniverseMode, UniverseSource } from "./source.ts";
import { STAR_POPULATIONS } from "./stars.ts";

// Planetary systems and nebulae are generated on demand; this many are kept before the cache starts over.
const SYSTEM_CACHE_LIMIT = 64;
// Planets and system nebulae are looked for around stars this close, in light-years.
export const SYSTEM_RANGE = 0.08;

// Everything within sight of the ship, for one universe seed.
export class Universe implements UniverseSource {
  readonly mode: UniverseMode = "procedural";
  readonly seed: number;
  #starFields: SectorField<Star>[];
  #holeFields: SectorField<BlackHole>[];
  #stars: Star[] = [];
  #blackHoles: BlackHole[] = [];
  #systems = new Map<number, Planet[]>();
  #nebulae = new Map<number, Nebula[]>();

  constructor(seed: number) {
    this.seed = seed;
    this.#starFields = STAR_POPULATIONS.map((population) => new SectorField(population, seed));
    this.#holeFields = BLACK_HOLE_POPULATIONS.map((population) => new SectorField(population, seed));
  }

  get stars(): readonly Star[] {
    return this.#stars;
  }

  get blackHoles(): readonly BlackHole[] {
    return this.#blackHoles;
  }

  // Brings the bodies in reach up to date with the ship. Returns whether they changed.
  update(position: Position): boolean {
    const ly = absoluteLy(position);
    let starsChanged = false;
    for (const field of this.#starFields) {
      starsChanged = field.update(ly) || starsChanged;
    }
    let holesChanged = false;
    for (const field of this.#holeFields) {
      holesChanged = field.update(ly) || holesChanged;
    }
    if (starsChanged) {
      this.#stars = this.#starFields.flatMap((field) => field.bodies);
    }
    if (holesChanged) {
      this.#blackHoles = this.#holeFields.flatMap((field) => field.bodies);
    }
    return starsChanged || holesChanged;
  }

  planetsOf(star: Star): readonly Planet[] {
    let planets = this.#systems.get(star.id);
    if (!planets) {
      if (this.#systems.size >= SYSTEM_CACHE_LIMIT) {
        this.#systems.clear();
      }
      planets = planetarySystem(star);
      this.#systems.set(star.id, planets);
    }
    return planets;
  }

  nebulaeOf(star: Star): readonly Nebula[] {
    let list = this.#nebulae.get(star.id);
    if (!list) {
      if (this.#nebulae.size >= SYSTEM_CACHE_LIMIT) {
        this.#nebulae.clear();
      }
      list = systemNebulae(star);
      this.#nebulae.set(star.id, list);
    }
    return list;
  }

  // Guarantees a system holds at least one volumetric nebula (used for the starting system).
  ensureNebula(star: Star): readonly Nebula[] {
    const existing = this.nebulaeOf(star);
    if (existing.length > 0) {
      return existing;
    }
    const forced = systemNebulae(star, true);
    this.#nebulae.set(star.id, forced);
    return forced;
  }
}
