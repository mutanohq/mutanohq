import type { Population } from "./bodies.ts";
import type { Vec3 } from "./position.ts";
import { between, createRandom, hashInts, poisson } from "./random.ts";
import { LIGHT_YEAR } from "./units.ts";

export type NebulaVariant = "emission" | "reflection" | "dark";

export interface Nebula {
  readonly kind: "nebula";
  readonly id: number;
  // Absolute centre position in light-years.
  readonly ly: Vec3;
  // Outer cloud radius in metres (typically 2 to 12 light-years).
  readonly radius: number;
  readonly variant: NebulaVariant;
  readonly primaryColor: Vec3;
  readonly secondaryColor: Vec3;
  readonly seed: number;
}

const SECTOR_SIZE = 40;
const SECTOR_REACH = 4;
const EXPECTED_PER_SECTOR = 0.25;

const PALETTES: Readonly<Record<NebulaVariant, readonly [Vec3, Vec3]>> = {
  emission: [
    [0.52, 0.13, 0.1],
    [0.36, 0.18, 0.11],
  ],
  reflection: [
    [0.14, 0.26, 0.46],
    [0.16, 0.32, 0.36],
  ],
  dark: [
    [0.28, 0.17, 0.11],
    [0.12, 0.14, 0.2],
  ],
};

const VARIANTS: readonly NebulaVariant[] = ["emission", "reflection", "dark"];

export const NEBULA_POPULATION: Population<Nebula> = {
  sectorSize: SECTOR_SIZE,
  reach: SECTOR_REACH,
  generate(seed, sector) {
    const random = createRandom(hashInts([seed, 5, ...sector]));
    const count = poisson(random, EXPECTED_PER_SECTOR);
    const nebulae: Nebula[] = [];
    for (let i = 0; i < count; i++) {
      const ly: Vec3 = [
        (sector[0] + 0.15 + 0.7 * random()) * SECTOR_SIZE,
        (sector[1] + 0.15 + 0.7 * random()) * SECTOR_SIZE,
        (sector[2] + 0.15 + 0.7 * random()) * SECTOR_SIZE,
      ];
      const variant = VARIANTS[Math.floor(random() * VARIANTS.length)]!;
      const [primaryColor, secondaryColor] = PALETTES[variant];
      nebulae.push({
        kind: "nebula",
        id: hashInts([seed, 5, ...sector, i]),
        ly,
        radius: between(random, 2, 12) * LIGHT_YEAR,
        variant,
        primaryColor,
        secondaryColor,
        seed: hashInts([seed, 6, ...sector, i]),
      });
    }
    return nebulae;
  },
};
