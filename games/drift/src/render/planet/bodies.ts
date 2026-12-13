import {
  type Camera,
  Group,
  type IUniform,
  Matrix3,
  Matrix4,
  Mesh,
  Quaternion,
  RingGeometry,
  type ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from "three";

import { PEAK_HEIGHT, type Planet } from "../../universe/planets.ts";
import type { Vec3 } from "../../universe/position.ts";
import { turbulence } from "../turbulence.ts";
import { PlanetBake } from "./bake.ts";
import { noiseUniforms } from "./glsl/noise.ts";
import { AtmosphereLuts } from "./luts.ts";
import { shellMaterial, surfaceMaterial } from "./materials.ts";
import { JETS, type PlanetLook, planetLook, SURFACE_KINDS, VORTICES } from "./params.ts";
import { ringMaterial } from "./ring.ts";

// How brightly starlight falls on a planet. Fixed rather than physical, the way an eye adapts: a world at
// Neptune's distance would otherwise be a black disk.
const LIGHT_INTENSITY = 1.5;
// The proxies' facets dip up to about 0.5% inside the sphere through their vertices; scaled out by this, they
// enclose the sphere they stand in for.
const PROXY_MARGIN = 1.01;
// The largest solid worlds on screen, up to this many, get their coarse noise baked once their radius spans
// this many pixels: their relief is traced from then on, and they cost a fraction as much to draw.
const BAKES = 2;
const BAKE_PIXELS = 36;

const proxy = new SphereGeometry(1, 48, 24);
const Y_AXIS = new Vector3(0, 1, 0);

export interface ResolvedPlanet {
  readonly planet: Planet;
  readonly offset: Vec3;
  // Unit vector from the planet toward its star.
  readonly light: Vec3;
  // The planet's radius on screen, in pixels.
  readonly pixels: number;
}

interface PlanetSlot {
  readonly group: Group;
  readonly surface: Mesh<SphereGeometry, ShaderMaterial>;
  readonly shell: Mesh<SphereGeometry, ShaderMaterial>;
  readonly ring: Mesh<RingGeometry, ShaderMaterial>;
  readonly uniforms: Record<string, IUniform>;
  readonly luts: AtmosphereLuts;
  planet: Planet | null;
  look: PlanetLook | null;
  light: Vec3;
  // The planet's turn about its axis, in radians.
  spin: number;
  lutsStale: boolean;
  bake: PlanetBake | null;
}

function slotUniforms(luts: AtmosphereLuts): Record<string, IUniform> {
  return {
    centre: { value: new Vector3() },
    altitude: { value: 1 },
    viewToPlanet: { value: new Matrix3() },
    cameraKm: { value: new Vector3() },
    sunDirection: { value: new Vector3(1, 0, 0) },
    sunColor: { value: new Vector3(1, 1, 1) },
    radiusMetres: { value: 1 },
    pixelAngle: { value: 0.001 },
    hasAtmosphere: { value: false },
    ...noiseUniforms(),
    turbulentField: { value: turbulence },
    seed: { value: 0 },
    c0: { value: [1, 1, 1] },
    c1: { value: [1, 1, 1] },
    c2: { value: [1, 1, 1] },
    clouds: { value: 0 },
    clock: { value: 0 },
    jets: { value: new Float32Array(JETS * 3) },
    vortices: { value: new Float32Array(VORTICES * 4) },
    vortexTints: { value: new Float32Array(VORTICES) },
    bandContrast: { value: 1 },
    wind: { value: 0 },
    groundRadius: { value: 1 },
    topRadius: { value: 2 },
    rayleighScattering: { value: [0, 0, 0] },
    rayleighHeight: { value: 1 },
    mieScattering: { value: [0, 0, 0] },
    mieExtinction: { value: [0, 0, 0] },
    mieHeight: { value: 1 },
    mieG: { value: 0.8 },
    absorptionExtinction: { value: [0, 0, 0] },
    absorptionLayer: { value: [0, 1] },
    groundAlbedo: { value: 0.3 },
    peak: { value: 0 },
    hasRing: { value: false },
    ringInner: { value: 1 },
    ringOuter: { value: 2 },
    ringSeedOffset: { value: [0, 0, 0] },
    bakedA: { value: null },
    bakedB: { value: null },
    bakedClouds: { value: null },
    transmittanceLut: { value: luts.transmittance },
    multiScatteringLut: { value: luts.multiScattering },
  };
}

// Where the ring's noise is read: its value noise keeps its precision only within a few thousand units.
function ringOffset(seed: number): Vec3 {
  return [(seed % 1000) * 0.37, ((seed >>> 10) % 1000) * 0.29, ((seed >>> 20) % 1000) * 0.31];
}

const scratch = {
  centre: new Vector3(),
  sun: new Vector3(),
  spin: new Quaternion(),
  rotation: new Quaternion(),
  planetToWorld: new Matrix4(),
  worldToView: new Matrix3(),
  planetToView: new Matrix3(),
  size: new Vector2(),
};

// The planets close enough to show a disk, drawn from a fixed pool of slots. Each body is traced as an exact
// sphere inside a proxy mesh, so it stays round from any distance down to a few hundred kilometres.
export class PlanetBodies {
  readonly object = new Group();
  readonly #slots: PlanetSlot[] = [];
  readonly #bakes = Array.from({ length: BAKES }, () => new PlanetBake());

  constructor(capacity: number) {
    for (let i = 0; i < capacity; i++) {
      const luts = new AtmosphereLuts();
      const uniforms = slotUniforms(luts);
      const group = new Group();
      const surface = new Mesh(proxy, surfaceMaterial(uniforms));
      const shell = new Mesh(proxy, shellMaterial(uniforms));
      const ring = new Mesh(new RingGeometry(1, 2, 256, 1), ringMaterial());
      ring.rotation.x = -Math.PI / 2;
      // Created in this order so the sky draws before a ring at the same depth, and the ring over it.
      group.add(surface, shell, ring);
      group.visible = false;
      this.object.add(group);
      const slot: PlanetSlot = {
        group,
        surface,
        shell,
        ring,
        uniforms,
        luts,
        planet: null,
        look: null,
        light: [1, 0, 0],
        spin: 0,
        lutsStale: false,
        bake: null,
      };
      const prepare = (renderer: WebGLRenderer, _scene: unknown, camera: Camera): void => {
        this.#prepare(slot, renderer, camera);
      };
      surface.onBeforeRender = prepare;
      shell.onBeforeRender = prepare;
      this.#slots.push(slot);
    }
  }

  get capacity(): number {
    return this.#slots.length;
  }

  // `time` is the universe clock that turns the planets; `clock` the session's, for drifting weather.
  // `planets` come largest on screen first.
  update(planets: readonly ResolvedPlanet[], time: number, clock: number): void {
    this.#assignBakes(planets);
    for (const [i, slot] of this.#slots.entries()) {
      const entry = planets[i];
      slot.group.visible = entry !== undefined;
      if (!entry) {
        continue;
      }
      const { planet, offset, light } = entry;
      if (slot.planet !== planet) {
        this.#assign(slot, planet);
      }
      slot.bake = this.#bakes.find((bake) => bake.planet === planet) ?? null;
      // A slot can gain or lose a bake without changing planets. Both giant types
      // use the same shader, with their own bands supplied through uniforms.
      const material = slot.surface.material;
      const kind = slot.look!.bands ? SURFACE_KINDS["gas-giant"] : slot.look!.kind;
      const baked = String(slot.bake !== null);
      if (material.defines["SURFACE_KIND"] !== kind || material.defines["HAS_BAKE"] !== baked) {
        material.defines["SURFACE_KIND"] = kind;
        material.defines["HAS_BAKE"] = baked;
        material.needsUpdate = true;
      }
      slot.group.position.set(offset[0], offset[1], offset[2]);
      slot.group.scale.setScalar(planet.radius);
      slot.spin = (2 * Math.PI * (time % planet.spinPeriod)) / planet.spinPeriod;
      slot.light = light;
      const lightColor = planet.star.color.map((channel) => channel * LIGHT_INTENSITY);
      (slot.uniforms["sunColor"]!.value as Vector3).fromArray(lightColor);
      slot.uniforms["clock"]!.value = clock;
      const ring = slot.ring.material.uniforms;
      ring["lightDirection"]!.value = light;
      ring["lightColor"]!.value = lightColor;
    }
  }

  // Hands the bakes to the largest solid worlds big enough to need one, keeping any a planet already holds.
  #assignBakes(planets: readonly ResolvedPlanet[]): void {
    const wanted = planets
      .slice(0, BAKES)
      .filter(({ planet, pixels }) => pixels >= BAKE_PIXELS && PEAK_HEIGHT[planet.type] > 0)
      .map(({ planet }) => planet);
    for (const planet of wanted) {
      if (this.#bakes.some((bake) => bake.planet === planet)) {
        continue;
      }
      const free = this.#bakes.find((bake) => bake.planet === null || !wanted.includes(bake.planet));
      if (free) {
        free.planet = planet;
        free.stale = true;
      }
    }
  }

  #assign(slot: PlanetSlot, planet: Planet): void {
    const look = planetLook(planet);
    slot.planet = planet;
    slot.look = look;
    // Tilt the spin axis away from the orbit's pole, toward a direction set by the orbit's node.
    slot.group.rotation.set(planet.axialTilt, planet.node, 0, "YXZ");
    const u = slot.uniforms;
    u["seed"]!.value = look.seed;
    u["c0"]!.value = look.palette[0];
    u["c1"]!.value = look.palette[1];
    u["c2"]!.value = look.palette[2];
    u["clouds"]!.value = look.clouds;
    u["radiusMetres"]!.value = planet.radius;
    u["peak"]!.value = PEAK_HEIGHT[planet.type];
    if (look.bands) {
      (u["jets"]!.value as Float32Array).set(look.bands.jets);
      (u["vortices"]!.value as Float32Array).set(look.bands.vortices);
      (u["vortexTints"]!.value as Float32Array).set(look.bands.vortexTints);
      u["bandContrast"]!.value = look.bands.contrast;
      u["wind"]!.value = look.bands.wind;
    }
    const air = look.atmosphere;
    u["hasAtmosphere"]!.value = air !== null;
    slot.surface.scale.setScalar((1 + PEAK_HEIGHT[planet.type]) * PROXY_MARGIN);
    slot.shell.visible = air !== null;
    if (air) {
      u["groundRadius"]!.value = air.ground;
      u["topRadius"]!.value = air.top;
      u["rayleighScattering"]!.value = air.rayleighScattering;
      u["rayleighHeight"]!.value = air.rayleighHeight;
      u["mieScattering"]!.value = air.mieScattering;
      u["mieExtinction"]!.value = air.mieExtinction;
      u["mieHeight"]!.value = air.mieHeight;
      u["mieG"]!.value = air.mieG;
      u["absorptionExtinction"]!.value = air.absorption;
      u["absorptionLayer"]!.value = air.absorptionLayer;
      u["groundAlbedo"]!.value = air.groundAlbedo;
      slot.shell.scale.setScalar((air.top / air.ground) * PROXY_MARGIN);
      slot.lutsStale = true;
    }
    slot.ring.visible = planet.ring !== null;
    u["hasRing"]!.value = planet.ring !== null;
    if (planet.ring) {
      const rOffset = ringOffset(planet.seed);
      u["ringInner"]!.value = planet.ring.inner;
      u["ringOuter"]!.value = planet.ring.outer;
      u["ringSeedOffset"]!.value = rOffset;
      slot.ring.geometry.dispose();
      slot.ring.geometry = new RingGeometry(planet.ring.inner, planet.ring.outer, 256, 1);
      const ring = slot.ring.material.uniforms;
      ring["tint"]!.value = planet.palette[2];
      ring["offset"]!.value = rOffset;
    }
  }

  // Sets the view-dependent uniforms for whichever camera is about to draw the slot, in float64, and builds
  // the atmosphere's LUTs the first time the slot is drawn with a new planet.
  #prepare(slot: PlanetSlot, renderer: WebGLRenderer, camera: Camera): void {
    const planet = slot.planet;
    if (!planet) {
      return;
    }
    const u = slot.uniforms;
    const { centre, sun, spin, rotation, planetToWorld, worldToView, planetToView, size } = scratch;
    const radius = planet.radius;
    centre.copy(slot.group.position).applyMatrix4(camera.matrixWorldInverse);
    const distance = centre.length();
    (u["centre"]!.value as Vector3).copy(centre).divideScalar(radius);
    u["altitude"]!.value = (distance - radius) / radius;

    rotation.copy(slot.group.quaternion).multiply(spin.setFromAxisAngle(Y_AXIS, slot.spin));
    planetToWorld.makeRotationFromQuaternion(rotation);
    worldToView.setFromMatrix4(camera.matrixWorldInverse);
    planetToView.setFromMatrix4(planetToWorld).premultiply(worldToView);
    const viewToPlanet = (u["viewToPlanet"]!.value as Matrix3).copy(planetToView).transpose();
    (u["cameraKm"]!.value as Vector3)
      .copy(centre)
      .negate()
      .applyMatrix3(viewToPlanet)
      .setLength(distance / 1000);
    sun.fromArray(slot.light).applyQuaternion(rotation.invert());
    (u["sunDirection"]!.value as Vector3).copy(sun);

    const target = renderer.getRenderTarget();
    const height = target ? target.height : renderer.getDrawingBufferSize(size).y;
    // The projection's y scale is 1 / tan(fov / 2).
    u["pixelAngle"]!.value = 2 / (camera.projectionMatrix.elements[5]! * height);

    if (slot.lutsStale) {
      slot.lutsStale = false;
      slot.luts.build(renderer, u);
    }
    const bake = slot.bake;
    if (bake?.stale) {
      bake.build(renderer, slot.look!.kind, slot.look!.seed, slot.look!.clouds > 0);
    }
    u["bakedA"]!.value = bake?.fieldA ?? null;
    u["bakedB"]!.value = bake?.fieldB ?? null;
    u["bakedClouds"]!.value = bake?.clouds ?? null;
  }
}
