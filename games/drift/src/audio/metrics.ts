import { blackHoleDread } from "../flight/tides.ts";
import type { WarpPhase } from "../flight/warp.ts";

export interface SoundInput {
  readonly maxAngularRadius: number;
  readonly blackHoleRadii: number | null;
  readonly speed: number;
  readonly thrust: number;
  readonly angularSpeed: number;
  readonly warpPhase: WarpPhase;
  readonly warpProgress: number;
  readonly inEclipse: boolean;
}

export interface SoundMetrics {
  readonly voidRoomTone: number;
  readonly scaleRumble: number;
  readonly blackHoleDrone: number;
  readonly tidalDistortion: number;
  readonly hullStress: number;
  readonly engineGain: number;
  readonly warpGain: number;
  readonly warpPitch: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// Translates physical flight, proximity, eclipse, and warp state into normalized [0, 1] audio parameters.
export function computeSoundMetrics(input: SoundInput): SoundMetrics {
  const scaleRumble = smoothstep(0.05, 0.72, input.maxAngularRadius);
  const blackHoleDrone = input.blackHoleRadii !== null ? blackHoleDread(input.blackHoleRadii) : 0;
  const tidalDistortion =
    input.blackHoleRadii !== null && input.blackHoleRadii < 60 ? smoothstep(60, 2.8, input.blackHoleRadii) : 0;

  const turnStress = clamp01(input.angularSpeed / 2.2) * 0.45;
  const hullStress = clamp01(turnStress + tidalDistortion * 0.75);

  const speedFactor = input.speed > 1 ? clamp01(Math.log10(input.speed) / 13) : 0;
  const engineGain = clamp01((0.04 + 0.52 * input.thrust) * (0.35 + 0.65 * speedFactor));

  let warpGain = 0;
  let warpPitch = 0;
  if (input.warpPhase === "charge") {
    warpGain = 0.25 + 0.55 * clamp01(input.warpProgress);
    warpPitch = 0.2 + 0.6 * clamp01(input.warpProgress);
  } else if (input.warpPhase === "transit") {
    warpGain = 0.85;
    warpPitch = 0.8 + 0.2 * Math.sin(clamp01(input.warpProgress) * Math.PI);
  } else if (input.warpPhase === "exit") {
    const tail = 1 - clamp01(input.warpProgress);
    warpGain = 0.65 * tail;
    warpPitch = 0.7 * tail;
  }

  const voidRoomTone = input.inEclipse ? 0.08 : 0.14;
  return {
    voidRoomTone,
    scaleRumble,
    blackHoleDrone,
    tidalDistortion,
    hullStress,
    engineGain,
    warpGain,
    warpPitch,
  };
}
