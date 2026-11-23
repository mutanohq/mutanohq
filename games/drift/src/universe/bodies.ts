import type { Vec3 } from "./position.ts";

export type StarStage = "main-sequence" | "giant" | "white-dwarf";

export interface Star {
  readonly kind: "star";
  readonly id: number;
  // Absolute position in light-years.
  readonly ly: Vec3;
  // In solar luminosities.
  readonly luminosity: number;
  // Surface temperature in kelvin.
  readonly temperature: number;
  // In metres.
  readonly radius: number;
  // In solar masses.
  readonly mass: number;
  readonly stage: StarStage;
  readonly color: Vec3;
}

export interface AccretionDisk {
  // Inner and outer edges, in Schwarzschild radii.
  readonly inner: number;
  readonly outer: number;
  // In solar luminosities, what the disk shines with from afar.
  readonly luminosity: number;
  // The hottest the disk looks, in kelvin. Chosen for its look: real disks peak in X-rays.
  readonly temperature: number;
  // Unit vector along the disk's spin axis.
  readonly normal: Vec3;
}

export interface BlackHole {
  readonly kind: "black-hole";
  readonly id: number;
  readonly ly: Vec3;
  // In solar masses.
  readonly mass: number;
  // The Schwarzschild radius, in metres.
  readonly radius: number;
  readonly disk: AccretionDisk | null;
  readonly color: Vec3;
}

// A generator for one kind of body, laid out in cubic sectors. Each sector's bodies depend only on the
// universe seed and the sector's coordinates. `reach` is how many sectors around the ship's own are kept,
// on each axis, so every body within `reach × sectorSize` light-years is known.
export interface Population<T> {
  readonly sectorSize: number;
  readonly reach: number;
  generate(seed: number, sector: Vec3): T[];
}
