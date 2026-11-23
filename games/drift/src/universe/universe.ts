import { BLACK_HOLE_POPULATIONS } from "./black-holes.ts";
import type { BlackHole, Star } from "./bodies.ts";
import { type Planet, planetarySystem } from "./planets.ts";
import { absoluteLy, type Position } from "./position.ts";
import { SectorField } from "./sector-field.ts";
import { STAR_POPULATIONS } from "./stars.ts";

// Planetary systems are generated on demand; this many are kept before the cache starts over.
const SYSTEM_CACHE_LIMIT = 64;
// Planets are looked for around stars this close, in light-years: past it even a gas giant is too faint to see.
export const SYSTEM_RANGE = 0.02;

// Everything within sight of the ship, for one universe seed.
export class Universe {
  readonly seed: number;
  #starFields: SectorField<Star>[];
  #holeFields: SectorField<BlackHole>[];
  #stars: Star[] = [];
  #blackHoles: BlackHole[] = [];
  #systems = new Map<number, Planet[]>();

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
}
