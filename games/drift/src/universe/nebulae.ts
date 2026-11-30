import type { Star } from "./bodies.ts";
import type { Vec3 } from "./position.ts";
import { between, createRandom, hashInts } from "./random.ts";

export type NebulaVariant = "emission" | "reflection" | "dark";

export interface Nebula {
  readonly kind: "nebula";
  readonly id: number;
  // Host star's position in light-years.
  readonly ly: Vec3;
  // Offset from the host star in metres (system-scale volumetric cloud).
  readonly localOffset: Vec3;
  // Outer cloud radius in metres (4M to 14M km).
  readonly radius: number;
  readonly variant: NebulaVariant;
  readonly primaryColor: Vec3;
  readonly secondaryColor: Vec3;
  readonly seed: number;
}

export const NEBULA_MIN_RADIUS = 4e9;
export const NEBULA_MAX_RADIUS = 1.4e10;

const PALETTES: Readonly<Record<NebulaVariant, readonly [Vec3, Vec3]>> = {
  emission: [
    [0.65, 0.17, 0.12],
    [0.42, 0.2, 0.14],
  ],
  reflection: [
    [0.16, 0.34, 0.62],
    [0.18, 0.42, 0.46],
  ],
  dark: [
    [0.36, 0.2, 0.12],
    [0.14, 0.18, 0.28],
  ],
};

const VARIANTS: readonly NebulaVariant[] = ["emission", "reflection", "dark"];

// System-scale volumetric nebulae sweeping near a star's planetary system.
export function systemNebulae(star: Star, forceAtLeastOne = false): Nebula[] {
  const random = createRandom(hashInts([star.id, 7]));
  if (!forceAtLeastOne && random() > 0.68) {
    return [];
  }
  const count = random() < 0.32 ? 2 : 1;
  const nebulae: Nebula[] = [];
  for (let i = 0; i < count; i++) {
    const theta = random() * Math.PI * 2;
    const tilt = (random() - 0.5) * 0.45;
    const dist = between(random, 2.5e9, 1.8e10);
    const cosTilt = Math.cos(tilt);
    const localOffset: Vec3 = [
      Math.cos(theta) * cosTilt * dist,
      Math.sin(tilt) * dist,
      Math.sin(theta) * cosTilt * dist,
    ];
    const variant = VARIANTS[Math.floor(random() * VARIANTS.length)]!;
    const [primaryColor, secondaryColor] = PALETTES[variant];
    nebulae.push({
      kind: "nebula",
      id: hashInts([star.id, 7, i]),
      ly: star.ly,
      localOffset,
      radius: between(random, NEBULA_MIN_RADIUS, NEBULA_MAX_RADIUS),
      variant,
      primaryColor,
      secondaryColor,
      seed: hashInts([star.id, 8, i]),
    });
  }
  return nebulae;
}

// Smooth radial envelope density in [0, 1] at `offsetFromCenter` inside a nebula of `radius`.
export function nebulaDensityAt(offsetFromCenter: Vec3, radius: number): number {
  if (radius <= 0) {
    return 0;
  }
  const r = Math.hypot(offsetFromCenter[0], offsetFromCenter[1], offsetFromCenter[2]) / radius;
  if (r >= 1) {
    return 0;
  }
  const t = 1 - r;
  return t * t * (3 - 2 * t);
}
