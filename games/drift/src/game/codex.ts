import { formatDistance, formatQuantity } from "../format.ts";
import { type Body, describe, nameOf } from "../universe/describe.ts";
import type { Planet, PlanetType } from "../universe/planets.ts";
import type { Vec3 } from "../universe/position.ts";
import { ASTRONOMICAL_UNIT, EARTH_RADIUS, SOLAR_RADIUS } from "../universe/units.ts";

export interface CodexMetric {
  readonly label: string;
  readonly value: string;
}

export interface CodexEntry {
  readonly id: number;
  readonly kind: Body["kind"];
  readonly name: string;
  readonly summary: string;
  readonly tags: readonly string[];
  readonly metrics: readonly CodexMetric[];
  readonly ly: Vec3;
  readonly starId?: number;
  readonly planetIndex?: number;
  readonly planetType?: PlanetType;
  readonly discoveredAt: number;
  bookmarked: boolean;
  note: string;
}

export interface ExtractContext {
  readonly inEclipse: boolean;
  readonly nowMs: number;
}

function planetTags(planet: Planet): string[] {
  const tags: string[] = [planet.type];
  if (planet.ring) {
    tags.push("ringed");
  }
  if (planet.atmosphere) {
    tags.push("atmosphere");
  }
  if (planet.type === "gas-giant") {
    tags.push("gas giant");
  } else if (planet.type === "ice-giant") {
    tags.push("ice giant");
  } else if (planet.type === "lava") {
    tags.push("volcanic");
  }
  return tags;
}

function bodyMetricsAndTags(
  body: Body,
  inEclipse: boolean,
): { metrics: CodexMetric[]; tags: string[]; starId?: number; planetIndex?: number; planetType?: PlanetType } {
  const tags: string[] = [];
  const metrics: CodexMetric[] = [];

  if (body.kind === "planet") {
    tags.push(...planetTags(body));
    const earthRadii = (body.radius / EARTH_RADIUS).toFixed(2);
    metrics.push(
      { label: "Class", value: describe(body) },
      { label: "Radius", value: `${earthRadii} R⊕ (${formatDistance(body.radius)})` },
      { label: "Orbit", value: formatDistance(body.orbit) },
      { label: "Spin Period", value: `${(body.spinPeriod / 3600).toFixed(1)} h` },
      { label: "Atmosphere", value: body.atmosphere ? "Present" : "Trace / None" },
    );
    if (body.ring) {
      metrics.push({
        label: "Ring System",
        value: `${body.ring.inner.toFixed(2)}–${body.ring.outer.toFixed(2)} R`,
      });
    }
    if (inEclipse) {
      tags.push("in eclipse");
    }
    return { metrics, tags, starId: body.star.id, planetIndex: body.index, planetType: body.type };
  }

  if (body.kind === "star") {
    if (body.stage === "giant") {
      tags.push(body.luminosity > 1e4 ? "supergiant" : "giant star");
    } else if (body.stage === "white-dwarf") {
      tags.push("white dwarf");
    } else {
      tags.push("main-sequence");
    }
    metrics.push(
      { label: "Spectral Class", value: describe(body) },
      { label: "Radius", value: `${(body.radius / SOLAR_RADIUS).toFixed(2)} R☉` },
      { label: "Mass", value: `${body.mass.toFixed(2)} M☉` },
      { label: "Temperature", value: `${Math.round(body.temperature).toLocaleString("en-US")} K` },
      { label: "Luminosity", value: `${formatQuantity(body.luminosity)} L☉` },
    );
    return { metrics, tags };
  }

  if (body.kind === "black-hole") {
    tags.push("black hole");
    if (body.mass >= 1e5) {
      tags.push("supermassive");
    } else if (body.mass >= 100) {
      tags.push("intermediate-mass");
    }
    if (body.disk) {
      tags.push("accreting");
    } else {
      tags.push("dormant");
    }
    metrics.push(
      { label: "Classification", value: describe(body) },
      { label: "Mass", value: `${formatQuantity(body.mass)} M☉` },
      { label: "Horizon Radius", value: formatDistance(body.radius) },
      {
        label: "Accretion Disk",
        value: body.disk ? `Active (${Math.round(body.disk.temperature).toLocaleString("en-US")} K)` : "Dormant",
      },
    );
    return { metrics, tags };
  }

  tags.push("volumetric nebula", body.variant);
  if (inEclipse) {
    tags.push("in eclipse");
  }
  const starDistance = Math.hypot(body.localOffset[0], body.localOffset[1], body.localOffset[2]) / ASTRONOMICAL_UNIT;
  metrics.push(
    { label: "Type", value: describe(body) },
    { label: "Cloud Diameter", value: formatDistance(body.radius * 2) },
    { label: "System Offset", value: `${starDistance.toFixed(3)} AU from host star` },
  );
  return { metrics, tags };
}

export function extractCodexEntry(body: Body, context: ExtractContext): CodexEntry {
  const { metrics, tags, starId, planetIndex, planetType } = bodyMetricsAndTags(body, context.inEclipse);
  const ly: Vec3 = body.kind === "planet" ? [...body.star.ly] : [...body.ly];
  return {
    id: body.id,
    kind: body.kind,
    name: nameOf(body),
    summary: describe(body),
    tags,
    metrics,
    ly,
    ...(starId !== undefined ? { starId } : {}),
    ...(planetIndex !== undefined ? { planetIndex } : {}),
    ...(planetType !== undefined ? { planetType } : {}),
    discoveredAt: context.nowMs,
    bookmarked: false,
    note: "",
  };
}
