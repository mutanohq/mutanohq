import type { Star } from "./bodies.ts";
import type { Vec3 } from "./position.ts";
import { between, createRandom, gaussian, hashInts, poisson, type Random } from "./random.ts";
import { ASTRONOMICAL_UNIT, EARTH_RADIUS, JUPITER_RADIUS, SECONDS_PER_YEAR } from "./units.ts";

export type PlanetType = "rocky" | "lava" | "ocean" | "ice" | "gas-giant" | "ice-giant";

// The highest a planet's ground rises over its datum, in its radii; giants have no ground. Taller than Earth's
// mountains (Everest is 0.0014), closer to Mars's, so the relief reads from low orbit.
export const PEAK_HEIGHT: Readonly<Record<PlanetType, number>> = {
  rocky: 0.006,
  lava: 0.003,
  ocean: 0.003,
  ice: 0.0025,
  "gas-giant": 0,
  "ice-giant": 0,
};

export interface Ring {
  // Edges in planet radii.
  readonly inner: number;
  readonly outer: number;
}

export interface Planet {
  readonly kind: "planet";
  readonly id: number;
  readonly star: Star;
  // Position from the star outward, from 0.
  readonly index: number;
  readonly type: PlanetType;
  // In metres.
  readonly radius: number;
  // Circular orbit radius in metres, and its period in seconds.
  readonly orbit: number;
  readonly period: number;
  // Angles in radians: where the planet was at time zero, and how its orbit is tilted.
  readonly phase: number;
  readonly inclination: number;
  readonly node: number;
  readonly spinPeriod: number;
  readonly axialTilt: number;
  readonly albedo: number;
  // Three linear RGB colours whose meaning depends on the type, such as water, land, and highland.
  readonly palette: readonly [Vec3, Vec3, Vec3];
  readonly atmosphere: Vec3 | null;
  readonly ring: Ring | null;
  readonly seed: number;
}

const MAX_PLANETS = 9;
const HOURS = 3600;

export function orbitalPeriod(orbit: number, starMass: number): number {
  return Math.sqrt((orbit / ASTRONOMICAL_UNIT) ** 3 / starMass) * SECONDS_PER_YEAR;
}

function planetCount(random: Random, star: Star): number {
  switch (star.stage) {
    case "white-dwarf":
      return poisson(random, 0.6);
    case "giant":
      return poisson(random, 1.5);
    case "main-sequence":
      return Math.min(MAX_PLANETS, poisson(random, between(random, 1.5, 6)));
  }
}

function pick<T>(random: Random, options: readonly T[]): T {
  return options[Math.floor(random() * options.length)]!;
}

function jitter(random: Random, color: Vec3, amount: number): Vec3 {
  const scale = 1 + amount * (random() * 2 - 1);
  return [color[0] * scale, color[1] * scale * (1 + 0.5 * amount * (random() - 0.5)), color[2] * scale];
}

function chooseType(random: Random, orbitAu: number, star: Star): PlanetType {
  const snowLine = 2.7 * Math.sqrt(star.luminosity);
  const roll = random();
  if (orbitAu > snowLine) {
    return roll < 0.55 ? "gas-giant" : roll < 0.85 ? "ice-giant" : "ice";
  }
  if (roll < 0.08) {
    return "gas-giant";
  }
  // Equilibrium temperature for an Earth-like albedo, in kelvin.
  const temperature = (278 * star.luminosity ** 0.25) / Math.sqrt(orbitAu);
  if (temperature > 900) {
    return roll < 0.7 ? "lava" : "rocky";
  }
  if (temperature > 240 && temperature < 330) {
    return roll < 0.6 ? "ocean" : "rocky";
  }
  if (temperature < 200) {
    return roll < 0.5 ? "ice" : "rocky";
  }
  return "rocky";
}

const ROCK_TONES: readonly Vec3[] = [
  [0.32, 0.28, 0.24],
  [0.5, 0.45, 0.4],
  [0.45, 0.24, 0.13],
  [0.3, 0.3, 0.32],
  [0.55, 0.42, 0.28],
];
const GAS_PALETTES: readonly (readonly [Vec3, Vec3, Vec3])[] = [
  [
    [0.85, 0.72, 0.55],
    [0.62, 0.42, 0.26],
    [0.95, 0.9, 0.8],
  ],
  [
    [0.82, 0.75, 0.55],
    [0.7, 0.6, 0.4],
    [0.9, 0.85, 0.7],
  ],
  [
    [0.55, 0.6, 0.75],
    [0.35, 0.4, 0.6],
    [0.85, 0.85, 0.9],
  ],
  [
    [0.75, 0.5, 0.4],
    [0.5, 0.3, 0.25],
    [0.9, 0.75, 0.65],
  ],
];
const ICE_GIANT_PALETTES: readonly (readonly [Vec3, Vec3, Vec3])[] = [
  [
    [0.45, 0.72, 0.85],
    [0.35, 0.6, 0.78],
    [0.7, 0.88, 0.95],
  ],
  [
    [0.25, 0.4, 0.85],
    [0.18, 0.3, 0.7],
    [0.55, 0.7, 0.95],
  ],
];

interface Looks {
  readonly radius: number;
  readonly albedo: number;
  readonly palette: readonly [Vec3, Vec3, Vec3];
  readonly atmosphere: Vec3 | null;
  readonly ringChance: number;
}

function looksOf(random: Random, type: PlanetType): Looks {
  switch (type) {
    case "rocky": {
      const tone = pick(random, ROCK_TONES);
      return {
        radius: between(random, 0.55, 2.2) * EARTH_RADIUS,
        albedo: between(random, 0.1, 0.3),
        palette: [jitter(random, tone, 0.2), jitter(random, tone, 0.4), jitter(random, [0.7, 0.68, 0.65], 0.1)],
        atmosphere: random() < 0.4 ? jitter(random, [0.85, 0.65, 0.45], 0.2) : null,
        ringChance: 0,
      };
    }
    case "lava":
      return {
        radius: between(random, 0.55, 2.0) * EARTH_RADIUS,
        albedo: 0.1,
        palette: [
          [0.06, 0.05, 0.045],
          [0.18, 0.13, 0.1],
          [1, 0.32, 0.05],
        ],
        atmosphere: random() < 0.5 ? [1, 0.5, 0.25] : null,
        ringChance: 0,
      };
    case "ocean":
      return {
        radius: between(random, 0.6, 1.7) * EARTH_RADIUS,
        albedo: 0.3,
        palette: [
          jitter(random, [0.01, 0.05, 0.16], 0.3),
          jitter(random, [0.12, 0.2, 0.06], 0.4),
          jitter(random, [0.42, 0.36, 0.3], 0.2),
        ],
        atmosphere: [0.3, 0.55, 1],
        ringChance: 0,
      };
    case "ice":
      return {
        radius: between(random, 0.3, 1.2) * EARTH_RADIUS,
        albedo: 0.6,
        palette: [[0.85, 0.9, 0.95], [0.6, 0.68, 0.78], jitter(random, [0.55, 0.5, 0.48], 0.2)],
        atmosphere: null,
        ringChance: 0.05,
      };
    case "gas-giant": {
      const palette = pick(random, GAS_PALETTES);
      return {
        radius: between(random, 0.75, 1.15) * JUPITER_RADIUS,
        albedo: 0.5,
        palette,
        atmosphere: palette[2],
        ringChance: 0.4,
      };
    }
    case "ice-giant": {
      const palette = pick(random, ICE_GIANT_PALETTES);
      return {
        radius: between(random, 3.4, 4.2) * EARTH_RADIUS,
        albedo: 0.45,
        palette,
        atmosphere: palette[2],
        ringChance: 0.25,
      };
    }
  }
}

// The planets of `star`, innermost first, spaced at playable system sightlines while keeping full planetary
// radii. Depends only on the star, so a system is the same on every visit.
export function planetarySystem(star: Star): Planet[] {
  const random = createRandom(hashInts([star.id, 3]));
  const count = planetCount(random, star);
  const planets: Planet[] = [];
  const baseOrbit = Math.max(star.radius * 3.6, 1.5e9);
  let orbit = Math.max(star.radius * between(random, 3.6, 4.8), 1.5e9);
  for (let i = 0; i < count; i++) {
    const virtualAu = (orbit / baseOrbit) ** 1.45 * 0.35 * Math.sqrt(star.luminosity);
    const type = chooseType(random, virtualAu, star);
    const looks = looksOf(random, type);
    const isGiant = type === "gas-giant" || type === "ice-giant";
    planets.push({
      kind: "planet",
      id: hashInts([star.id, 3, i]),
      star,
      index: i,
      type,
      radius: looks.radius,
      orbit,
      period: orbitalPeriod(orbit * 45, star.mass),
      phase: random() * 2 * Math.PI,
      inclination: gaussian(random) * 0.03,
      node: random() * 2 * Math.PI,
      spinPeriod: (isGiant ? between(random, 9, 17) : between(random, 10, 40)) * HOURS,
      axialTilt: random() * 0.5,
      albedo: looks.albedo,
      palette: looks.palette,
      atmosphere: looks.atmosphere,
      ring: random() < looks.ringChance ? { inner: between(random, 1.3, 1.6), outer: between(random, 2, 2.8) } : null,
      seed: hashInts([star.id, 4, i]),
    });
    orbit *= between(random, 1.38, 1.72);
  }
  return planets;
}

// Where `planet` is at `time` seconds, as metres from its star.
export function planetOffset(planet: Planet, time: number): Vec3 {
  const angle = planet.phase + (2 * Math.PI * time) / planet.period;
  const inPlaneX = Math.cos(angle) * planet.orbit;
  const inPlaneZ = Math.sin(angle) * planet.orbit;
  // Tilt the orbit about the line of nodes.
  const y = inPlaneZ * Math.sin(planet.inclination);
  const z = inPlaneZ * Math.cos(planet.inclination);
  const cosNode = Math.cos(planet.node);
  const sinNode = Math.sin(planet.node);
  return [inPlaneX * cosNode - z * sinNode, y, inPlaneX * sinNode + z * cosNode];
}
