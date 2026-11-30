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
  readonly throttle?: number;
  readonly boostLevel?: number;
  readonly pulseLevel?: number;
  readonly supercruiseLevel?: number;
  readonly accelSurge?: number;
}

export interface SoundMetrics {
  readonly voidRoomTone: number;
  readonly scaleRumble: number;
  readonly blackHoleDrone: number;
  readonly tidalDistortion: number;
  readonly hullStress: number;
  readonly engineGain: number;
  readonly engineHum: number;
  readonly engineRoar: number;
  readonly enginePitch: number;
  readonly rcsJet: number;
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

  // Hull stress reacts solely to black-hole tidal gradients so mouse steering makes zero spurious noise.
  const hullStress = clamp01(tidalDistortion * 0.85);

  const throttle = clamp01(input.throttle ?? input.thrust);
  const boost = clamp01(input.boostLevel ?? 0);
  const pulse = clamp01(input.pulseLevel ?? 0);
  const supercruise = clamp01(input.supercruiseLevel ?? 0);
  const accelSurge = clamp01(input.accelSurge ?? 0);

  let warpGain = 0;
  let warpPitch = 0;
  let warpRoar = 0;
  if (input.warpPhase === "charge") {
    const p = clamp01(input.warpProgress);
    warpGain = 0.28 + 0.62 * p;
    warpPitch = 0.25 + 0.65 * p;
    warpRoar = 0.2 + 0.55 * p;
  } else if (input.warpPhase === "transit") {
    warpGain = 1.0;
    warpPitch = 0.85 + 0.15 * Math.sin(clamp01(input.warpProgress) * Math.PI);
    warpRoar = 1.0;
  } else if (input.warpPhase === "exit") {
    const tail = clamp01(1 - clamp01(input.warpProgress) / 0.6);
    warpGain = 0.72 * tail;
    warpPitch = 0.7 * tail;
    warpRoar = 0.75 * tail;
  }

  const speedFactor = input.speed > 1 ? clamp01(Math.log10(input.speed) / 13) : 0;
  const engineGain = clamp01((0.04 + 0.52 * input.thrust) * (0.35 + 0.65 * speedFactor));
  const manualHum = clamp01(
    0.06 + throttle * 0.34 + input.thrust * 0.16 + boost * 0.22 + pulse * 0.26 + supercruise * 0.15,
  );
  const manualRoar = clamp01(throttle * 0.42 + boost * 0.48 + pulse * 0.42 + supercruise * 0.22 + accelSurge * 0.35);
  const engineHum = clamp01(Math.max(manualHum, warpGain * 0.95));
  const engineRoar = clamp01(Math.max(manualRoar, warpRoar));
  const rcsJet = 0;

  const enginePitch = clamp01(throttle * 0.32 + boost * 0.25 + pulse * 0.3 + supercruise * 0.22 + warpPitch * 0.35);

  const voidRoomTone = input.inEclipse ? 0.08 : 0.14;
  return {
    voidRoomTone,
    scaleRumble,
    blackHoleDrone,
    tidalDistortion,
    hullStress,
    engineGain,
    engineHum,
    engineRoar,
    enginePitch,
    rcsJet,
    warpGain,
    warpPitch,
  };
}
