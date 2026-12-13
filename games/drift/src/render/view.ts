import type { PerspectiveCamera, Scene, WebGLRenderer } from "three";

import { blackHoleDread } from "../flight/tides.ts";
import type { BlackHole } from "../universe/bodies.ts";
import type { Nebula } from "../universe/nebulae.ts";
import { planetOffset } from "../universe/planets.ts";
import { absoluteLy, offsetTo, type Position, type Vec3 } from "../universe/position.ts";
import type { UniverseSource } from "../universe/source.ts";
import { VISIBLE_FLUX } from "../universe/stars.ts";
import { LIGHT_YEAR } from "../universe/units.ts";
import { SYSTEM_RANGE } from "../universe/universe.ts";
import { BlackHoleLens } from "./black-hole.ts";
import { ParallaxStarfield } from "./parallax-stars.ts";
import { PlanetBodies, type ResolvedPlanet } from "./planet/bodies.ts";
import { LuminousPoints, pointEnergy } from "./points.ts";
import type { ShipPlanetBody } from "./ship-light.ts";
import { createSky, type SkyHandle } from "./sky.ts";
import { SpaceDust } from "./space-dust.ts";
import { type ResolvedStar, StarBodies } from "./star-bodies.ts";
import { type NebulaOccluder, VolumetricNebulae } from "./volumetric-nebula.ts";
import { WarpEffect } from "./warp-effect.ts";

// Enough for every star in reach, with room for clusters.
const POINT_CAPACITY = 120_000;
const STAR_SLOTS = 6;
const PLANET_SLOTS = 10;
// A body gets a mesh once its radius spans this many pixels, and its point fades out cleanly.
const RESOLVE_PIXELS = 0.35;
const POINT_FADE_START = 0.6;
const POINT_GONE_PIXELS = 3.2;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function normalized(vector: Vec3): Vec3 {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  return [vector[0] / length, vector[1] / length, vector[2] / length];
}

export interface DrawOptions {
  readonly renderer: WebGLRenderer;
  readonly camera: PerspectiveCamera;
  readonly universe: UniverseSource;
  readonly position: Position;
  readonly velocity: Vec3;
  readonly dt: number;
  // The universe clock, in seconds, that moves planets along their orbits.
  readonly time: number;
  // Seconds since the session started, for animation.
  readonly clock: number;
  // The angle one pixel spans, in radians.
  readonly pixelAngle: number;
  readonly boostLevel?: number;
  readonly pulseLevel?: number;
  readonly supercruiseLevel?: number;
  // Interstellar hyperdrive stretch [0, 1], travel direction, and speed.
  readonly warpStretch?: number;
  readonly warpDirection?: Vec3 | null;
  readonly warpSpeed?: number;
  readonly blackHoleReveal?: { readonly fog: number; readonly clear: number };
}

export interface ViewFrame {
  readonly hole: BlackHole | null;
  // Largest body's apparent angular radius on screen, in radians.
  readonly maxAngularRadius: number;
  // Local planetary bodies used for ship eclipse occlusion and planet-shine bounce light.
  readonly systemPlanets: readonly ShipPlanetBody[];
  readonly nebulaDensity: number;
}

// Everything drawn in the scene around the camera, which stays at the origin while the universe is placed
// by its offsets from the ship.
export class SpaceView {
  readonly scene: Scene;
  readonly lens: BlackHoleLens;
  readonly #sky: SkyHandle;
  readonly #points = new LuminousPoints(POINT_CAPACITY);
  readonly #parallax: ParallaxStarfield;
  readonly #stars = new StarBodies(STAR_SLOTS);
  readonly #planets = new PlanetBodies(PLANET_SLOTS);
  readonly #nebulae = new VolumetricNebulae();
  readonly #dust: SpaceDust;
  readonly #warp: WarpEffect;

  constructor(scene: Scene, seed: number, near: number, far: number) {
    this.scene = scene;
    this.lens = new BlackHoleLens(near, far);
    this.#sky = createSky(seed);
    this.#parallax = new ParallaxStarfield(seed);
    this.#dust = new SpaceDust(seed);
    this.#warp = new WarpEffect(seed);
    scene.add(
      this.#sky.mesh,
      this.#parallax.object,
      this.#points.object,
      this.#stars.object,
      this.#planets.object,
      this.#nebulae.object,
      this.#dust.object,
      this.#warp.object,
    );
  }

  setPixelRatio(ratio: number): void {
    this.#points.setPixelRatio(ratio);
    this.#parallax.setPixelRatio(ratio);
  }

  // Lays the scene out for one frame. Returns the drawn black hole, angular size, planets, and nebula density.
  draw(options: DrawOptions): ViewFrame {
    const { universe, position, time, pixelAngle } = options;
    const stretch = options.warpStretch ?? 0;
    const boostLevel = options.boostLevel ?? 0;
    const pulseLevel = options.pulseLevel ?? 0;
    const supercruiseLevel = options.supercruiseLevel ?? 0;
    this.#sky.setTravelOffset(absoluteLy(position));
    const points = this.#points;
    points.setDimFactor(1 - 0.55 * Math.min(1, stretch));
    points.begin();
    this.#warp.update({ stretch, supercruiseLevel, direction: options.warpDirection, dt: options.dt, pixelAngle });

    let maxAngularRadius = 0;
    const resolvedStars: (ResolvedStar & { pixels: number })[] = [];
    const systems: { star: (typeof universe.stars)[number]; offset: Vec3 }[] = [];
    for (const star of universe.stars) {
      const offset = offsetTo(position, star.ly);
      // Loaded star offsets are well within the range where squaring is safe.
      const distance = Math.sqrt(offset[0] * offset[0] + offset[1] * offset[1] + offset[2] * offset[2]);
      const distanceLy = distance / LIGHT_YEAR;
      const angular = star.radius / Math.max(distance, 1);
      const pixels = angular / pixelAngle;
      if (pixels > RESOLVE_PIXELS) {
        resolvedStars.push({ star, offset, pixels });
        maxAngularRadius = Math.max(maxAngularRadius, Math.asin(Math.min(1, angular)));
      }
      if (distanceLy < SYSTEM_RANGE) {
        systems.push({ star, offset });
      }
      const flux = star.luminosity / (distanceLy * distanceLy) / VISIBLE_FLUX;
      const share = 1 - smoothstep(POINT_FADE_START, POINT_GONE_PIXELS, pixels);
      points.add(offset[0], offset[1], offset[2], star.color, pointEnergy(flux) * share);
    }

    const resolvedPlanets: ResolvedPlanet[] = [];
    const systemPlanets: ShipPlanetBody[] = [];
    const systemNebulae: { readonly nebula: Nebula; readonly offset: Vec3 }[] = [];
    let primarySunDir: Vec3 = [1, 0, 0];
    let nearestStarDist = Infinity;

    for (const { star, offset: starOffset } of systems) {
      const starDist = Math.hypot(starOffset[0], starOffset[1], starOffset[2]);
      if (starDist > 0 && starDist < nearestStarDist) {
        nearestStarDist = starDist;
        primarySunDir = normalized(starOffset);
      }
      for (const planet of universe.planetsOf(star)) {
        const orbit = planetOffset(planet, time);
        const offset: Vec3 = [starOffset[0] + orbit[0], starOffset[1] + orbit[1], starOffset[2] + orbit[2]];
        const distance = Math.hypot(offset[0], offset[1], offset[2]);
        const light = normalized([-orbit[0], -orbit[1], -orbit[2]]);
        const angular = planet.radius / Math.max(distance, 1);
        const pixels = angular / pixelAngle;
        if (pixels > RESOLVE_PIXELS) {
          resolvedPlanets.push({ planet, offset, light, pixels });
          maxAngularRadius = Math.max(maxAngularRadius, Math.asin(Math.min(1, angular)));
        }
        const tone = planet.atmosphere ?? planet.palette[1];
        const color: Vec3 = [tone[0] * star.color[0], tone[1] * star.color[1], tone[2] * star.color[2]];
        systemPlanets.push({ offset, radius: planet.radius, color, starDirection: light });

        const toShip = normalized([-offset[0], -offset[1], -offset[2]]);
        const phase = (1 + light[0] * toShip[0] + light[1] * toShip[1] + light[2] * toShip[2]) / 2;
        const reflected = (star.luminosity * planet.albedo * planet.radius ** 2) / (4 * planet.orbit ** 2);
        const distanceLy = distance / LIGHT_YEAR;
        const rangeFade = 1 - smoothstep(SYSTEM_RANGE * 0.68, SYSTEM_RANGE, distanceLy);
        const glintBoost = 3.2 * (1 - smoothstep(SYSTEM_RANGE * 0.5, SYSTEM_RANGE, distanceLy));
        const flux = Math.max((reflected * phase * rangeFade) / (distanceLy * distanceLy) / VISIBLE_FLUX, glintBoost);
        const share = 1 - smoothstep(POINT_FADE_START, POINT_GONE_PIXELS, pixels);
        points.add(offset[0], offset[1], offset[2], color, pointEnergy(flux) * share);
      }
      for (const nebula of universe.nebulaeOf(star)) {
        systemNebulae.push({
          nebula,
          offset: [
            starOffset[0] + nebula.localOffset[0],
            starOffset[1] + nebula.localOffset[1],
            starOffset[2] + nebula.localOffset[2],
          ],
        });
      }
    }

    let nearestRadii = Infinity;
    const holes = universe.blackHoles.map((hole) => {
      const offset = offsetTo(position, hole.ly);
      const distance = Math.hypot(offset[0], offset[1], offset[2]);
      const radii = distance / hole.radius;
      nearestRadii = Math.min(nearestRadii, radii);
      const apparent = Math.max(Math.sqrt(2 / Math.max(radii, 1)), (hole.disk?.outer ?? 1.5) / Math.max(radii, 1));
      if (apparent > 0.02) {
        maxAngularRadius = Math.max(maxAngularRadius, Math.min(1.3, apparent * 0.5));
      }
      return { hole, offset };
    });
    for (const { hole, offset } of holes) {
      if (!hole.disk) {
        continue;
      }
      const distance = Math.hypot(offset[0], offset[1], offset[2]);
      const distanceLy = distance / LIGHT_YEAR;
      const flux = hole.disk.luminosity / (distanceLy * distanceLy) / VISIBLE_FLUX;
      const share = BlackHoleLens.pointShare(hole, distance, pixelAngle);
      points.add(offset[0], offset[1], offset[2], hole.color, pointEnergy(flux) * share);
    }
    points.end();

    const byPixels = (a: { pixels: number }, b: { pixels: number }): number => b.pixels - a.pixels;
    const topStars = resolvedStars.sort(byPixels);
    const topPlanets = resolvedPlanets.sort(byPixels);
    this.#stars.update(topStars, options.clock);
    this.#planets.update(topPlanets, time, options.clock);

    const occluders: NebulaOccluder[] = [
      ...topPlanets.slice(0, 4).map((p) => ({ offset: p.offset, radius: p.planet.radius })),
      ...topStars.slice(0, 2).map((s) => ({ offset: s.offset, radius: s.star.radius })),
    ];
    const nebulaState = this.#nebulae.update(
      systemNebulae,
      occluders,
      options.camera,
      primarySunDir,
      position,
      options.clock,
    );
    const travelSpeed = stretch > 0.01 ? (options.warpSpeed ?? 1e14) : Math.hypot(...options.velocity);
    const travelVelocity: Vec3 =
      stretch > 0.01 && options.warpDirection
        ? [
            options.warpDirection[0] * travelSpeed,
            options.warpDirection[1] * travelSpeed,
            options.warpDirection[2] * travelSpeed,
          ]
        : options.velocity;
    this.#parallax.update({
      velocity: travelVelocity,
      boostLevel,
      pulseLevel,
      supercruiseLevel,
      warpStretch: stretch,
      dt: options.dt,
    });
    this.#dust.update(travelVelocity, {
      pulseLevel,
      density: nebulaState.density,
      color: nebulaState.color,
      dt: options.dt,
    });

    const dread = blackHoleDread(nearestRadii);
    const ambientMist = 0.8 * smoothstep(220, 95, nearestRadii) * smoothstep(11, 32, nearestRadii);
    const drawnHole = this.lens.update({
      renderer: options.renderer,
      scene: this.scene,
      camera: options.camera,
      holes,
      pixelAngle,
      clock: options.clock,
      dread,
      revealFog: options.blackHoleReveal?.fog ?? 0,
      revealClear: options.blackHoleReveal?.clear ?? 0,
      ambientMist,
    });
    return {
      hole: drawnHole,
      maxAngularRadius,
      systemPlanets,
      nebulaDensity: nebulaState.density,
    };
  }
}
