import type { Population, Star, StarStage } from "./bodies.ts";
import type { Vec3 } from "./position.ts";
import { between, createRandom, hashInts, logBetween, poisson, type Random, valueNoise3 } from "./random.ts";
import { blackbodyColor } from "./spectral.ts";
import { SOLAR_RADIUS, SUN_TEMPERATURE } from "./units.ts";

// The faintest point drawn, in solar luminosities per square light-year: the Sun seen from 50 light-years.
export const VISIBLE_FLUX = 4e-4;

// Stars per cubic light-year in the Sun's neighbourhood.
const STAR_DENSITY = 0.004;
const SECTOR_REACH = 3;
const DIMMEST_LUMINOSITY = 1e-4;

// Stars are split into bands of luminosity, each four times brighter than the last, so each band is twice
// as far visible. A band's sectors are sized to its reach, so the ship keeps the same number of sectors per
// band whether it holds red dwarfs visible from a light-year or supergiants visible across tens of
// thousands. `share` is the band's fraction of all stars. The dim bands follow the local luminosity
// function. Above a few solar luminosities each band is held to a few thousand stars in reach, far below
// what a uniform infinite space would hold: that stands in for a galactic disk's finite thickness, and keeps
// the sky at tens of thousands of stars rather than millions.
const BAND_SHARES = [
  0.1, 0.12, 0.18, 0.18, 0.15, 0.09, 0.07, 0.04, 7e-3, 9e-4, 9e-5, 9e-6, 9e-7, 9e-8, 9e-9, 8e-10, 8e-11,
];

// Star density varies over thousands of light-years, giving clusters and voids. The factor averages about 1.
const CLUSTER_SCALE = 3000;
const CLUSTER_DETAIL_SCALE = 700;

function clusterFactor(seed: number, ly: Vec3): number {
  const broad = valueNoise3(seed ^ 0x51ed, ly[0] / CLUSTER_SCALE, ly[1] / CLUSTER_SCALE, ly[2] / CLUSTER_SCALE);
  const detail = valueNoise3(
    seed ^ 0x2c1b,
    ly[0] / CLUSTER_DETAIL_SCALE,
    ly[1] / CLUSTER_DETAIL_SCALE,
    ly[2] / CLUSTER_DETAIL_SCALE,
  );
  const n = 0.65 * broad + 0.35 * detail;
  return 0.15 + 2.6 * n * n;
}

interface Physique {
  readonly mass: number;
  readonly radius: number;
  readonly temperature: number;
}

function temperatureOf(luminosity: number, solarRadii: number): number {
  return SUN_TEMPERATURE * (luminosity / (solarRadii * solarRadii)) ** 0.25;
}

// Mass–luminosity and mass–radius relations for the main sequence, with temperature from Stefan–Boltzmann.
export function mainSequenceStar(luminosity: number): Physique {
  const mass = luminosity < 0.03 ? (luminosity / 0.23) ** (1 / 2.3) : luminosity ** (1 / 3.5);
  const solarRadii = mass < 1 ? mass ** 0.8 : mass ** 0.57;
  return { mass, radius: solarRadii * SOLAR_RADIUS, temperature: temperatureOf(luminosity, solarRadii) };
}

function giantStar(random: Random, luminosity: number): Physique {
  // The brightest giants are sometimes blue supergiants; the rest are red and orange giants.
  const temperature =
    luminosity > 1e4 && random() < 0.3 ? between(random, 10_000, 25_000) : between(random, 3400, 5000);
  const solarRadii = Math.sqrt(luminosity) * (SUN_TEMPERATURE / temperature) ** 2;
  return { mass: Math.min(30, Math.max(0.8, luminosity ** 0.25)), radius: solarRadii * SOLAR_RADIUS, temperature };
}

function whiteDwarf(random: Random, luminosity: number): Physique {
  const solarRadii = between(random, 0.008, 0.02);
  return {
    mass: between(random, 0.5, 1),
    radius: solarRadii * SOLAR_RADIUS,
    temperature: temperatureOf(luminosity, solarRadii),
  };
}

function chooseStage(random: Random, luminosity: number): StarStage {
  const roll = random();
  if (luminosity < 0.01) {
    return roll < 0.3 ? "white-dwarf" : "main-sequence";
  }
  if (luminosity >= 30) {
    return roll < 0.5 ? "giant" : "main-sequence";
  }
  if (luminosity >= 5) {
    return roll < 0.12 ? "giant" : "main-sequence";
  }
  return "main-sequence";
}

function physiqueOf(random: Random, stage: StarStage, luminosity: number): Physique {
  switch (stage) {
    case "giant":
      return giantStar(random, luminosity);
    case "white-dwarf":
      return whiteDwarf(random, luminosity);
    case "main-sequence":
      return mainSequenceStar(luminosity);
  }
}

export interface StarBand extends Population<Star> {
  readonly minLuminosity: number;
  readonly share: number;
}

function createBand(index: number, share: number): StarBand {
  const minLuminosity = DIMMEST_LUMINOSITY * 4 ** index;
  const sectorSize = Math.sqrt((4 * minLuminosity) / VISIBLE_FLUX) / SECTOR_REACH;
  return {
    minLuminosity,
    share,
    sectorSize,
    reach: SECTOR_REACH,
    generate(seed, sector) {
      const center: Vec3 = [
        (sector[0] + 0.5) * sectorSize,
        (sector[1] + 0.5) * sectorSize,
        (sector[2] + 0.5) * sectorSize,
      ];
      const random = createRandom(hashInts([seed, 1, index, ...sector]));
      const count = poisson(random, STAR_DENSITY * share * sectorSize ** 3 * clusterFactor(seed, center));
      const stars: Star[] = [];
      for (let i = 0; i < count; i++) {
        const ly: Vec3 = [
          (sector[0] + random()) * sectorSize,
          (sector[1] + random()) * sectorSize,
          (sector[2] + random()) * sectorSize,
        ];
        const luminosity = logBetween(random, minLuminosity, 4 * minLuminosity);
        const stage = chooseStage(random, luminosity);
        const physique = physiqueOf(random, stage, luminosity);
        stars.push({
          kind: "star",
          id: hashInts([seed, 1, index, ...sector, i]),
          ly,
          luminosity,
          stage,
          ...physique,
          color: blackbodyColor(physique.temperature),
        });
      }
      return stars;
    },
  };
}

export const STAR_POPULATIONS: readonly StarBand[] = BAND_SHARES.map((share, index) => createBand(index, share));
