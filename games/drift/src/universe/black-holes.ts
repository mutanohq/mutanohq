import type { AccretionDisk, BlackHole, Population } from "./bodies.ts";
import type { Vec3 } from "./position.ts";
import { between, createRandom, gaussian, hashInts, logBetween, type Random } from "./random.ts";
import { blackbodyColor } from "./spectral.ts";
import { SCHWARZSCHILD_RADIUS_PER_SOLAR_MASS } from "./units.ts";

// The innermost stable circular orbit, where a disk around a non-spinning hole ends, in Schwarzschild radii.
const INNERMOST_STABLE_ORBIT = 3;
const DISK_CHANCE = 0.6;

interface Kind {
  readonly sectorSize: number;
  readonly reach: number;
  readonly chancePerSector: number;
  mass(random: Random): number;
  diskLuminosity(random: Random, mass: number): number;
}

function unitVector(random: Random): Vec3 {
  const x = gaussian(random);
  const y = gaussian(random);
  const z = gaussian(random);
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

function diskFor(random: Random, kind: Kind, mass: number): AccretionDisk | null {
  if (random() >= DISK_CHANCE) {
    return null;
  }
  return {
    inner: INNERMOST_STABLE_ORBIT,
    outer: between(random, 10, 22),
    luminosity: kind.diskLuminosity(random, mass),
    temperature: between(random, 4500, 11_000),
    normal: unitVector(random),
  };
}

function createPopulation(index: number, kind: Kind): Population<BlackHole> {
  return {
    sectorSize: kind.sectorSize,
    reach: kind.reach,
    generate(seed, sector) {
      const random = createRandom(hashInts([seed, 2, index, ...sector]));
      if (random() >= kind.chancePerSector) {
        return [];
      }
      const ly: Vec3 = [
        (sector[0] + random()) * kind.sectorSize,
        (sector[1] + random()) * kind.sectorSize,
        (sector[2] + random()) * kind.sectorSize,
      ];
      const mass = kind.mass(random);
      const disk = diskFor(random, kind, mass);
      return [
        {
          kind: "black-hole",
          id: hashInts([seed, 2, index, ...sector]),
          ly,
          mass,
          radius: mass * SCHWARZSCHILD_RADIUS_PER_SOLAR_MASS,
          disk,
          color: blackbodyColor(disk ? disk.temperature * 0.9 : 5000),
        },
      ];
    },
  };
}

// Rogue stellar-remnant holes: sparse dark wanderers scattered within casual drifting distance (~12–45 ly).
const ROGUE: Kind = {
  sectorSize: 38,
  reach: 4,
  chancePerSector: 0.28,
  mass: (random) => logBetween(random, 6, 75),
  diskLuminosity: (random) => logBetween(random, 120, 1200),
};

// Stellar and intermediate-mass holes: the nearest is usually several hundred light-years away. Far rarer
// than real ones, which are about one per thousand stars and almost all dark, so finding one is a trip
// rather than an expedition.
const STELLAR: Kind = {
  sectorSize: 500,
  reach: 5,
  chancePerSector: 0.15,
  mass: (random) => (random() < 0.85 ? logBetween(random, 5, 60) : logBetween(random, 1e2, 1e5)),
  diskLuminosity: (random, mass) => (mass > 100 ? logBetween(random, 1e4, 1e5) : logBetween(random, 300, 3000)),
};

// Supermassive holes, millions to ten billion Suns, the largest wider than a solar system.
const SUPERMASSIVE: Kind = {
  sectorSize: 25_000,
  reach: 3,
  chancePerSector: 0.35,
  mass: (random) => logBetween(random, 1e6, 1e10),
  diskLuminosity: (random) => logBetween(random, 1e6, 3e7),
};

export const BLACK_HOLE_POPULATIONS: readonly Population<BlackHole>[] = [
  createPopulation(0, STELLAR),
  createPopulation(1, SUPERMASSIVE),
  createPopulation(2, ROGUE),
];
