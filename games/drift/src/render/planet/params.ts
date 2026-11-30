import type { Planet, PlanetType } from "../../universe/planets.ts";
import type { Vec3 } from "../../universe/position.ts";
import { between, createRandom, hashInts, type Random } from "../../universe/random.ts";

// The surface shader's branch for each type.
export const SURFACE_KINDS: Record<PlanetType, number> = {
  rocky: 0,
  lava: 1,
  ocean: 2,
  ice: 3,
  "gas-giant": 4,
  "ice-giant": 5,
};
export const JETS = 6;
export const VORTICES = 4;

export interface AtmosphereLook {
  // Radii of the ground and of the atmosphere's top, in km.
  readonly ground: number;
  readonly top: number;
  // Coefficients per km at the ground, and the heights in km over which each thins by e.
  readonly rayleighScattering: Vec3;
  readonly rayleighHeight: number;
  readonly mieScattering: Vec3;
  readonly mieExtinction: Vec3;
  readonly mieHeight: number;
  readonly mieG: number;
  // A layer that absorbs without scattering, such as ozone or methane: per km at its peak, then the peak's
  // altitude and the half-width over which it fades, in km.
  readonly absorption: Vec3;
  readonly absorptionLayer: readonly [number, number];
  readonly groundAlbedo: number;
}

export interface BandLook {
  // Per jet: wavenumber in latitude, amplitude, and phase, flattened. The profile they sum to sets the
  // belts and zones, and its slope the winds.
  readonly jets: readonly number[];
  // Per vortex: latitude, longitude, north-south radius on the unit sphere, and signed swirl, flattened. A
  // radius of zero is no vortex.
  readonly vortices: readonly number[];
  // Per vortex: 0 pale, 1 red-brown, 2 dark.
  readonly vortexTints: readonly number[];
  // How sharply the profile separates belts from zones.
  readonly contrast: number;
  // Longitude drift, in radians per second per unit of profile slope: slowed to what the eye can follow.
  readonly wind: number;
}

export interface PlanetLook {
  readonly kind: number;
  // An unsigned 32-bit seed for the shader's noise.
  readonly seed: number;
  readonly palette: readonly [Vec3, Vec3, Vec3];
  // Cloud cover from 0 to 1, for the worlds that have weather.
  readonly clouds: number;
  readonly atmosphere: AtmosphereLook | null;
  readonly bands: BandLook | null;
}

interface Air {
  readonly rayleigh: number;
  readonly rayleighHeight: number;
  readonly mie: number;
  // The share of Mie extinction that is absorbed rather than scattered.
  readonly mieAbsorbed: number;
  readonly mieHeight: number;
  readonly mieG: number;
  // Scales an absorption tinted by the colour the air does not scatter.
  readonly tintAbsorption: number;
  // Height of the top, in scale heights of the thicker part.
  readonly depth: number;
}

// Rayleigh scattering grows as the wavelength's inverse fourth power, so a colour's channels, raised to this
// power, give coefficients in Earth's proportions: Earth's [0.3, 0.55, 1] gives within a few percent of its
// measured [5.8, 13.6, 33.1] × 10⁻³ per km.
const RAYLEIGH_EXPONENT = 1.45;
// Earth's ozone layer, which deepens the blue of the zenith and the purple of twilight.
const OZONE: Vec3 = [0.00065, 0.001881, 0.000085];
const OZONE_LAYER: readonly [number, number] = [25, 15];

// Per type, since the planet data carries only the colour: Earth-like air over oceans, thin dusty air over
// rocks, Venus-like murk over lava, and thick haze over the giants, deep enough to glow at the limb.
const AIR: Partial<Record<PlanetType, Air>> = {
  ocean: {
    rayleigh: 0.0331,
    rayleighHeight: 8,
    mie: 0.004,
    mieAbsorbed: 0.1,
    mieHeight: 1.2,
    mieG: 0.8,
    tintAbsorption: 0,
    depth: 12.5,
  },
  rocky: {
    rayleigh: 0.008,
    rayleighHeight: 11,
    mie: 0.01,
    mieAbsorbed: 0.2,
    mieHeight: 4,
    mieG: 0.7,
    tintAbsorption: 0.001,
    depth: 11,
  },
  lava: {
    rayleigh: 0.02,
    rayleighHeight: 15,
    mie: 0.025,
    mieAbsorbed: 0.25,
    mieHeight: 8,
    mieG: 0.7,
    tintAbsorption: 0.003,
    depth: 11,
  },
  "gas-giant": {
    rayleigh: 0.0012,
    rayleighHeight: 60,
    mie: 0.005,
    mieAbsorbed: 0.1,
    mieHeight: 40,
    mieG: 0.75,
    tintAbsorption: 0.0008,
    depth: 10,
  },
  "ice-giant": {
    rayleigh: 0.003,
    rayleighHeight: 50,
    mie: 0.005,
    mieAbsorbed: 0.1,
    mieHeight: 40,
    mieG: 0.7,
    tintAbsorption: 0.002,
    depth: 10,
  },
};

function normalizedTint(color: Vec3): Vec3 {
  const peak = Math.max(color[0], color[1], color[2], 1e-6);
  return [color[0] / peak, color[1] / peak, color[2] / peak];
}

function perChannel(color: Vec3, f: (channel: number) => number): Vec3 {
  return [f(color[0]), f(color[1]), f(color[2])];
}

export function atmosphereLook(planet: Planet): AtmosphereLook | null {
  const air = AIR[planet.type];
  if (!planet.atmosphere || !air) {
    return null;
  }
  const tint = normalizedTint(planet.atmosphere);
  const rayleighScattering = perChannel(tint, (channel) => air.rayleigh * channel ** RAYLEIGH_EXPONENT);
  // Haze takes on the air's colour only faintly; most of its colour is the light it scatters.
  const mieScattering = perChannel(tint, (channel) => air.mie * Math.sqrt(channel));
  const mieExtinction = perChannel(mieScattering, (channel) => channel / (1 - air.mieAbsorbed));
  const ground = planet.radius / 1000;
  const thickest = Math.max(air.rayleighHeight, air.mieHeight);
  const earthLike = planet.type === "ocean";
  return {
    ground,
    top: ground + air.depth * thickest,
    rayleighScattering,
    rayleighHeight: air.rayleighHeight,
    mieScattering,
    mieExtinction,
    mieHeight: air.mieHeight,
    mieG: air.mieG,
    absorption: earthLike ? OZONE : perChannel(tint, (channel) => air.tintAbsorption * (1 - channel)),
    // Without ozone, a layer from the ground up that holds the tinted absorption.
    absorptionLayer: earthLike ? OZONE_LAYER : [0, air.depth * thickest],
    groundAlbedo: planet.albedo,
  };
}

function bandLook(random: Random, type: PlanetType): BandLook {
  const giant = type === "gas-giant";
  const jets: number[] = [];
  let total = 0;
  for (let i = 0; i < JETS; i++) {
    // Gas giants carry many narrow belts; ice giants a few broad ones that fade out.
    const wavenumber = giant ? between(random, 4, 26) : between(random, 2, 9);
    const amplitude = (giant ? 1 : 0.6 ** i) / Math.sqrt(wavenumber);
    jets.push(wavenumber, amplitude, between(random, 0, 2 * Math.PI));
    total += amplitude;
  }
  for (let i = 1; i < jets.length; i += 3) {
    jets[i] = jets[i]! / total;
  }
  const vortices: number[] = [];
  const vortexTints: number[] = [];
  const count = giant ? 4 : 2;
  for (let i = 0; i < VORTICES; i++) {
    if (i >= count) {
      vortices.push(0, 0, 0, 0);
      vortexTints.push(0);
      continue;
    }
    const large = i === 0;
    const latitude = between(random, -0.6, 0.6);
    const radius = large ? between(random, 0.04, 0.07) : between(random, 0.012, 0.03);
    // Anticyclones turn against the planet's spin in the north and with it in the south.
    const swirl = (latitude >= 0 ? -1 : 1) * between(random, 2, 4);
    vortices.push(latitude, between(random, 0, 2 * Math.PI), radius, swirl);
    vortexTints.push(large ? (giant ? (random() < 0.6 ? 1 : 0) : 2) : 0);
  }
  return {
    jets,
    vortices,
    vortexTints,
    contrast: giant ? between(random, 0.8, 1.3) : between(random, 0.3, 0.6),
    wind: (giant ? 1 : 0.6) * between(random, 0.7, 1.3) * 3e-4,
  };
}

// How a planet is drawn. Depends only on the planet, so it looks the same on every visit.
export function planetLook(planet: Planet): PlanetLook {
  const giant = planet.type === "gas-giant" || planet.type === "ice-giant";
  return {
    kind: SURFACE_KINDS[planet.type],
    seed: planet.seed >>> 0,
    palette: planet.palette,
    clouds: planet.type === "ocean" ? 0.7 : planet.type === "rocky" && planet.atmosphere ? 0.3 : 0,
    atmosphere: atmosphereLook(planet),
    bands: giant ? bandLook(createRandom(hashInts([planet.seed, 1])), planet.type) : null,
  };
}
