import { AdditiveBlending, Group, Mesh, PlaneGeometry, ShaderMaterial } from "three";

import type { Nebula } from "../universe/nebulae.ts";
import { offsetTo, type Position, type Vec3 } from "../universe/position.ts";
import { createRandom } from "../universe/random.ts";
import { LIGHT_YEAR } from "../universe/units.ts";
import { LOG_DEPTH_FRAGMENT, LOG_DEPTH_FRAGMENT_PARS, LOG_DEPTH_VERTEX, LOG_DEPTH_VERTEX_PARS, NOISE } from "./glsl.ts";

const NEBULA_SLOTS = 8;
const LAYERS_PER_NEBULA = 6;
const FAR_FADE_START = 150 * LIGHT_YEAR;
const FAR_FADE_END = 85 * LIGHT_YEAR;

const quad = new PlaneGeometry(2, 2);

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface PuffSeed {
  readonly offset: Vec3;
  readonly scale: number;
  readonly spin: number;
}

function layerSeeds(seed: number): readonly PuffSeed[] {
  const random = createRandom(seed ^ 0x91e1);
  const seeds: PuffSeed[] = [];
  for (let i = 0; i < LAYERS_PER_NEBULA; i++) {
    const theta = random() * Math.PI * 2;
    const phi = Math.acos(2 * random() - 1);
    const dist = i === 0 ? 0.12 : 0.25 + 0.45 * random();
    seeds.push({
      offset: [Math.sin(phi) * Math.cos(theta) * dist, Math.cos(phi) * dist, Math.sin(phi) * Math.sin(theta) * dist],
      scale: i === 0 ? 0.85 : 0.45 + 0.35 * random(),
      spin: random() * Math.PI * 2,
    });
  }
  return seeds;
}

function puffMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      primaryColor: { value: [0.5, 0.15, 0.1] },
      secondaryColor: { value: [0.2, 0.25, 0.4] },
      seedOffset: { value: [0, 0, 0] },
      opacity: { value: 1 },
      spin: { value: 0 },
      clock: { value: 0 },
    },
    vertexShader: /* glsl */ `
      ${LOG_DEPTH_VERTEX_PARS}
      varying vec2 vQuad;
      void main() {
        vQuad = position.xy;
        vec4 centre = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float radius = length(modelMatrix[0].xyz);
        vec4 view = centre + vec4(vQuad * radius, 0.0, 0.0);
        gl_Position = projectionMatrix * view;
        ${LOG_DEPTH_VERTEX}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOG_DEPTH_FRAGMENT_PARS}
      ${NOISE}
      uniform vec3 primaryColor;
      uniform vec3 secondaryColor;
      uniform vec3 seedOffset;
      uniform float opacity;
      uniform float spin;
      uniform float clock;
      varying vec2 vQuad;

      void main() {
        float r = length(vQuad);
        if (r >= 1.0) discard;
        float c = cos(spin);
        float s = sin(spin);
        vec2 uv = mat2(c, s, -s, c) * vQuad;
        vec3 p = vec3(uv * 2.4, clock * 0.002) + seedOffset;
        vec3 warp = vec3(
          fbm(p * 1.4, 3),
          fbm(p * 1.4 + vec3(5.2, 1.3, 8.7), 3),
          fbm(p * 1.4 + vec3(2.1, 7.4, 3.3), 3)
        ) - 0.5;
        float density = fbm(p * 2.1 + warp * 1.35, 5);
        float filaments = pow(max(1.0 - abs(density * 2.0 - 1.0), 0.0), 2.4);
        float envelope = pow(1.0 - smoothstep(0.05, 1.0, r), 2.1);
        float alpha = envelope * (0.25 * density + 0.75 * filaments) * opacity;
        vec3 color = mix(secondaryColor, primaryColor, smoothstep(0.25, 0.75, density));
        gl_FragColor = vec4(color * alpha * 0.36, 1.0);
        ${LOG_DEPTH_FRAGMENT}
      }
    `,
  });
}

interface NebulaSlot {
  readonly group: Group;
  readonly puffs: readonly Mesh<PlaneGeometry, ShaderMaterial>[];
  nebulaId: number | null;
  seeds: readonly PuffSeed[];
}

// World-space 3D nebulae built from layered volumetric-feeling billboards that parallax around the ship
// and smoothly fade as the pilot flies inside them.
export class NebulaField {
  readonly object = new Group();
  readonly #slots: NebulaSlot[] = [];

  constructor() {
    for (let i = 0; i < NEBULA_SLOTS; i++) {
      const group = new Group();
      const puffs: Mesh<PlaneGeometry, ShaderMaterial>[] = [];
      for (let j = 0; j < LAYERS_PER_NEBULA; j++) {
        const mesh = new Mesh(quad, puffMaterial());
        mesh.frustumCulled = false;
        mesh.renderOrder = 1;
        group.add(mesh);
        puffs.push(mesh);
      }
      group.visible = false;
      this.object.add(group);
      this.#slots.push({ group, puffs, nebulaId: null, seeds: [] });
    }
  }

  update(nebulae: readonly Nebula[], position: Position, clock: number): void {
    const ranked = nebulae
      .map((nebula) => {
        const offset = offsetTo(position, nebula.ly);
        const distance = Math.hypot(offset[0], offset[1], offset[2]);
        return { nebula, offset, distance };
      })
      .filter(({ distance }) => distance < FAR_FADE_START)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, NEBULA_SLOTS);

    for (const [i, slot] of this.#slots.entries()) {
      const entry = ranked[i];
      slot.group.visible = entry !== undefined;
      if (!entry) {
        continue;
      }
      const { nebula, offset, distance } = entry;
      if (slot.nebulaId !== nebula.id) {
        slot.nebulaId = nebula.id;
        slot.seeds = layerSeeds(nebula.seed);
      }
      slot.group.position.set(offset[0], offset[1], offset[2]);
      const farFade = smoothstep(FAR_FADE_START, FAR_FADE_END, distance);

      for (const [j, puff] of slot.puffs.entries()) {
        const seed = slot.seeds[j]!;
        const px = seed.offset[0] * nebula.radius;
        const py = seed.offset[1] * nebula.radius;
        const pz = seed.offset[2] * nebula.radius;
        const puffRadius = seed.scale * nebula.radius;
        const puffDist = Math.hypot(offset[0] + px, offset[1] + py, offset[2] + pz);
        // Gently fade a puff as the ship enters its core so camera clipping never flashes.
        const nearFade = smoothstep(puffRadius * 0.25, puffRadius * 1.15, puffDist);
        const opacity = farFade * nearFade;
        puff.visible = opacity > 0.005;
        if (!puff.visible) {
          continue;
        }
        puff.position.set(px, py, pz);
        puff.scale.setScalar(puffRadius);
        const u = puff.material.uniforms;
        u["primaryColor"]!.value = nebula.primaryColor;
        u["secondaryColor"]!.value = nebula.secondaryColor;
        u["seedOffset"]!.value = [
          ((nebula.seed + j * 131) % 997) * 0.13,
          (((nebula.seed >>> 8) + j * 257) % 991) * 0.17,
          (((nebula.seed >>> 16) + j * 389) % 983) * 0.19,
        ];
        u["opacity"]!.value = opacity;
        u["spin"]!.value = seed.spin;
        u["clock"]!.value = clock;
      }
    }
  }
}
