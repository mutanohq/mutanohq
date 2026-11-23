import type { Vec3 } from "./position.ts";

// Harvard classes from hottest to coolest, each with the temperature its subclass 0 starts at. A class's
// subclasses 0 to 9 split the range down to the next class linearly, which is close enough for a label.
const CLASSES: readonly { letter: string; hottest: number; coolest: number }[] = [
  { letter: "O", hottest: 50_000, coolest: 30_000 },
  { letter: "B", hottest: 30_000, coolest: 10_000 },
  { letter: "A", hottest: 10_000, coolest: 7500 },
  { letter: "F", hottest: 7500, coolest: 6000 },
  { letter: "G", hottest: 6000, coolest: 5200 },
  { letter: "K", hottest: 5200, coolest: 3700 },
  { letter: "M", hottest: 3700, coolest: 2400 },
];

export function spectralType(temperature: number): string {
  for (const { letter, hottest, coolest } of CLASSES) {
    if (temperature >= coolest) {
      const subclass = Math.floor((10 * (hottest - temperature)) / (hottest - coolest));
      return `${letter}${Math.min(9, Math.max(0, subclass))}`;
    }
  }
  return "L";
}

function srgbToLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

// The colour of a black body at `temperature` kelvin, in linear RGB scaled so the brightest channel is 1.
// Tanner Helland's fit to the CIE blackbody locus; the GLSL twin is in render/glsl.ts.
export function blackbodyColor(temperature: number): Vec3 {
  const t = Math.min(40_000, Math.max(1000, temperature)) / 100;
  const red = t <= 66 ? 1 : clamp01((329.698727446 * (t - 60) ** -0.1332047592) / 255);
  const green =
    t <= 66
      ? clamp01((99.4708025861 * Math.log(t) - 161.1195681661) / 255)
      : clamp01((288.1221695283 * (t - 60) ** -0.0755148492) / 255);
  const blue = t >= 66 ? 1 : t <= 19 ? 0 : clamp01((138.5177312231 * Math.log(t - 10) - 305.0447927307) / 255);
  const linear: Vec3 = [srgbToLinear(red), srgbToLinear(green), srgbToLinear(blue)];
  const max = Math.max(...linear);
  return [linear[0] / max, linear[1] / max, linear[2] / max];
}
