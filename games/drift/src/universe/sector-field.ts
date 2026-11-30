import type { Population } from "./bodies.ts";
import type { Vec3 } from "./position.ts";

// The bodies of one population within reach of the ship. Sectors that stay in reach as the ship moves are
// kept; those that leave it are dropped and regenerated, identically, if the ship comes back.
export class SectorField<T> {
  #center: Vec3 | null = null;
  #sectors = new Map<string, T[]>();
  #bodies: readonly T[] = [];
  private readonly population: Population<T>;
  private readonly seed: number;

  constructor(population: Population<T>, seed: number) {
    this.population = population;
    this.seed = seed;
  }

  get bodies(): readonly T[] {
    return this.#bodies;
  }

  // Moves the field to the ship's position, in absolute light-years. Returns whether its bodies changed.
  update(ly: Vec3): boolean {
    const size = this.population.sectorSize;
    const center: Vec3 = [Math.floor(ly[0] / size), Math.floor(ly[1] / size), Math.floor(ly[2] / size)];
    if (this.#center && center.every((value, axis) => value === this.#center![axis])) {
      return false;
    }
    this.#center = center;
    const reach = this.population.reach;
    const sectors = new Map<string, T[]>();
    const bodies: T[] = [];
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dz = -reach; dz <= reach; dz++) {
          const sector: Vec3 = [center[0] + dx, center[1] + dy, center[2] + dz];
          const key = sector.join();
          const contents = this.#sectors.get(key) ?? this.population.generate(this.seed, sector);
          sectors.set(key, contents);
          for (const body of contents) {
            bodies.push(body);
          }
        }
      }
    }
    this.#sectors = sectors;
    this.#bodies = bodies;
    return true;
  }
}
