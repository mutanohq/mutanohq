import type { PerspectiveCamera, Scene, WebGLRenderer } from "three";

import type { BlackHole } from "../universe/bodies.ts";
import { planetOffset } from "../universe/planets.ts";
import { offsetTo, type Position, type Vec3 } from "../universe/position.ts";
import { VISIBLE_FLUX } from "../universe/stars.ts";
import { LIGHT_YEAR } from "../universe/units.ts";
import { SYSTEM_RANGE, type Universe } from "../universe/universe.ts";
import { BlackHoleLens } from "./black-hole.ts";
import { PlanetBodies, type ResolvedPlanet } from "./planet/bodies.ts";
import { LuminousPoints, pointEnergy } from "./points.ts";
import { createSky } from "./sky.ts";
import { type ResolvedStar, StarBodies } from "./star-bodies.ts";

// Enough for every star in reach, with room for clusters.
const POINT_CAPACITY = 120_000;
const STAR_SLOTS = 6;
const PLANET_SLOTS = 6;
// A body gets a mesh once its radius spans this many pixels, and its point is gone by the second.
const RESOLVE_PIXELS = 0.5;
const POINT_GONE_PIXELS = 4;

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
  readonly universe: Universe;
  readonly position: Position;
  // The universe clock, in seconds, that moves planets along their orbits.
  readonly time: number;
  // Seconds since the session started, for animation.
  readonly clock: number;
  // The angle one pixel spans, in radians.
  readonly pixelAngle: number;
}

// Everything drawn in the scene around the camera, which stays at the origin while the universe is placed
// by its offsets from the ship.
export class SpaceView {
  readonly scene: Scene;
  readonly lens: BlackHoleLens;
  readonly #points = new LuminousPoints(POINT_CAPACITY);
  readonly #stars = new StarBodies(STAR_SLOTS);
  readonly #planets = new PlanetBodies(PLANET_SLOTS);

  constructor(scene: Scene, seed: number, near: number, far: number) {
    this.scene = scene;
    this.lens = new BlackHoleLens(near, far);
    scene.add(createSky(seed), this.#points.object, this.#stars.object, this.#planets.object);
  }

  setPixelRatio(ratio: number): void {
    this.#points.setPixelRatio(ratio);
  }

  // Lays the scene out for one frame. Returns the black hole the lens is drawing, if any.
  draw(options: DrawOptions): BlackHole | null {
    const { universe, position, time, pixelAngle } = options;
    const points = this.#points;
    points.begin();

    const resolvedStars: (ResolvedStar & { pixels: number })[] = [];
    const systems: { star: (typeof universe.stars)[number]; offset: Vec3 }[] = [];
    for (const star of universe.stars) {
      const offset = offsetTo(position, star.ly);
      const distance = Math.hypot(offset[0], offset[1], offset[2]);
      const distanceLy = distance / LIGHT_YEAR;
      const pixels = star.radius / distance / pixelAngle;
      if (pixels > RESOLVE_PIXELS) {
        resolvedStars.push({ star, offset, pixels });
      }
      if (distanceLy < SYSTEM_RANGE) {
        systems.push({ star, offset });
      }
      const flux = star.luminosity / (distanceLy * distanceLy) / VISIBLE_FLUX;
      const share = 1 - smoothstep(RESOLVE_PIXELS, POINT_GONE_PIXELS, pixels);
      points.add(offset[0], offset[1], offset[2], star.color, pointEnergy(flux) * share);
    }

    const resolvedPlanets: ResolvedPlanet[] = [];
    for (const { star, offset: starOffset } of systems) {
      for (const planet of universe.planetsOf(star)) {
        const orbit = planetOffset(planet, time);
        const offset: Vec3 = [starOffset[0] + orbit[0], starOffset[1] + orbit[1], starOffset[2] + orbit[2]];
        const distance = Math.hypot(offset[0], offset[1], offset[2]);
        const light = normalized([-orbit[0], -orbit[1], -orbit[2]]);
        const pixels = planet.radius / distance / pixelAngle;
        if (pixels > RESOLVE_PIXELS) {
          resolvedPlanets.push({ planet, offset, light, pixels });
        }
        // Reflected starlight, with the lit fraction of the disk the ship sees.
        const toShip = normalized([-offset[0], -offset[1], -offset[2]]);
        const phase = (1 + light[0] * toShip[0] + light[1] * toShip[1] + light[2] * toShip[2]) / 2;
        const reflected = (star.luminosity * planet.albedo * planet.radius ** 2) / (4 * planet.orbit ** 2);
        const distanceLy = distance / LIGHT_YEAR;
        const flux = (reflected * phase) / (distanceLy * distanceLy) / VISIBLE_FLUX;
        const tone = planet.atmosphere ?? planet.palette[1];
        const color = [tone[0] * star.color[0], tone[1] * star.color[1], tone[2] * star.color[2]];
        const share = 1 - smoothstep(RESOLVE_PIXELS, POINT_GONE_PIXELS, pixels);
        points.add(offset[0], offset[1], offset[2], color, pointEnergy(flux) * share);
      }
    }

    const holes = universe.blackHoles.map((hole) => ({ hole, offset: offsetTo(position, hole.ly) }));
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
    this.#stars.update(resolvedStars.sort(byPixels), options.clock);
    this.#planets.update(resolvedPlanets.sort(byPixels), time, options.clock);

    return this.lens.update({
      renderer: options.renderer,
      scene: this.scene,
      camera: options.camera,
      holes,
      pixelAngle,
      clock: options.clock,
    });
  }
}
