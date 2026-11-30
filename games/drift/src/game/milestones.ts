import type { CodexEntry } from "./codex.ts";

export interface UpgradeBonuses {
  readonly scanRangeMultiplier: number;
  readonly scanSpeedMultiplier: number;
  readonly mapRangeMultiplier: number;
  readonly warpSpeedMultiplier: number;
  readonly orbitMaxZoom: number;
}

export interface MilestoneProgress {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly reward: string;
  readonly current: number;
  readonly target: number;
  readonly unlocked: boolean;
}

export interface MilestoneEvaluation {
  readonly milestones: readonly MilestoneProgress[];
  readonly unlockedCount: number;
  readonly bonuses: UpgradeBonuses;
}

const BASE_ORBIT_MAX_ZOOM = 5.5;
const UPGRADED_ORBIT_MAX_ZOOM = 9;

// Evaluates milestones and non-combat exploration bonuses directly from cataloged discoveries.
export function evaluateMilestones(entries: readonly CodexEntry[]): MilestoneEvaluation {
  const totalCount = entries.length;
  const planetTypes = new Set(entries.filter((e) => e.kind === "planet" && e.planetType).map((e) => e.planetType!));
  const nebulaCount = entries.filter((e) => e.kind === "nebula").length;
  const ringedOrEclipseCount = entries.filter((e) => e.tags.includes("ringed") || e.tags.includes("in eclipse")).length;
  const blackHoleCount = entries.filter((e) => e.kind === "black-hole").length;

  const firstContact = totalCount >= 1;
  const worldSurveyor = planetTypes.size >= 3;
  const intoTheCloud = nebulaCount >= 1;
  const ringedOrShadowed = ringedOrEclipseCount >= 1;
  const eventHorizon = blackHoleCount >= 1;
  const cartographer = totalCount >= 10;

  const milestones: MilestoneProgress[] = [
    {
      id: "first-contact",
      title: "First Contact",
      description: "Complete your first target scan on any celestial body.",
      reward: "Scanner Optics Mk. II (+35% scan range, +25% scan speed)",
      current: Math.min(1, totalCount),
      target: 1,
      unlocked: firstContact,
    },
    {
      id: "world-surveyor",
      title: "World Surveyor",
      description: "Catalog 3 distinct planet classes (rocky, lava, ocean, ice, gas, or ice giant).",
      reward: "Long-Range Telemetry (+40% scan range, +35% Star Map reach)",
      current: Math.min(3, planetTypes.size),
      target: 3,
      unlocked: worldSurveyor,
    },
    {
      id: "into-the-cloud",
      title: "Into the Cloud",
      description: "Approach and scan a volumetric nebula inside a star system.",
      reward: "Deep-Space Ping (+65% Star Map reach)",
      current: Math.min(1, nebulaCount),
      target: 1,
      unlocked: intoTheCloud,
    },
    {
      id: "ringed-or-shadowed",
      title: "Shadow & Ring",
      description: "Scan a ringed planet or any world while in eclipse.",
      reward: "Free-Cam Survey Rig (expanded free-orbit camera zoom)",
      current: Math.min(1, ringedOrEclipseCount),
      target: 1,
      unlocked: ringedOrShadowed,
    },
    {
      id: "event-horizon",
      title: "Event Horizon",
      description: "Hold scanner lock near a black hole until its telemetry resolves.",
      reward: "Hyperdrive Capacitor (+35% faster interstellar warp transit)",
      current: Math.min(1, blackHoleCount),
      target: 1,
      unlocked: eventHorizon,
    },
    {
      id: "cartographer",
      title: "Void Cartographer",
      description: "Record 10 unique celestial bodies in the Discovery Codex.",
      reward: "Deep-Void Cartographer (+60% scan range, +35% scan speed)",
      current: Math.min(10, totalCount),
      target: 10,
      unlocked: cartographer,
    },
  ];

  const scanRangeMultiplier = 1 + (firstContact ? 0.35 : 0) + (worldSurveyor ? 0.4 : 0) + (cartographer ? 0.6 : 0);
  const scanSpeedMultiplier = 1 + (firstContact ? 0.25 : 0) + (cartographer ? 0.35 : 0);
  const mapRangeMultiplier = 1 + (worldSurveyor ? 0.35 : 0) + (intoTheCloud ? 0.65 : 0);
  const warpSpeedMultiplier = eventHorizon ? 1.35 : 1;
  const orbitMaxZoom = ringedOrShadowed ? UPGRADED_ORBIT_MAX_ZOOM : BASE_ORBIT_MAX_ZOOM;

  return {
    milestones,
    unlockedCount: milestones.filter((m) => m.unlocked).length,
    bonuses: {
      scanRangeMultiplier,
      scanSpeedMultiplier,
      mapRangeMultiplier,
      warpSpeedMultiplier,
      orbitMaxZoom,
    },
  };
}
