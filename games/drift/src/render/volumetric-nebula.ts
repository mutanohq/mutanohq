import {
  BackSide,
  CustomBlending,
  Group,
  Matrix3,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  type PerspectiveCamera,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  Vector4,
} from "three";

import type { Nebula } from "../universe/nebulae.ts";
import { nebulaDensityAt } from "../universe/nebulae.ts";
import { type Position, type Vec3 } from "../universe/position.ts";
import { turbulence, TURBULENCE } from "./turbulence.ts";

const NEBULA_SLOTS = 2;
const MAX_OCCLUDERS = 6;
const MARCH_STEPS = 36;

const sphere = new SphereGeometry(1, 32, 16);

export interface NebulaOccluder {
  readonly offset: Vec3;
  readonly radius: number;
}

export interface VolumetricNebulaState {
  readonly density: number;
  readonly color: Vec3;
}

function makeOccluders(): Vector4[] {
  return Array.from({ length: MAX_OCCLUDERS }, () => new Vector4(0, 0, 0, 0));
}

function volumetricMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    side: BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    uniforms: {
      centreView: { value: new Vector3() },
      viewToWorld: { value: new Matrix3() },
      primaryColor: { value: [0.55, 0.16, 0.12] },
      secondaryColor: { value: [0.18, 0.32, 0.5] },
      sunDirView: { value: new Vector3(1, 0, 0) },
      seedOffset: { value: [0, 0, 0] },
      fade: { value: 1 },
      clock: { value: 0 },
      turbulentField: { value: turbulence },
      darkCloud: { value: false },
      occluderCount: { value: 0 },
      marchSteps: { value: MARCH_STEPS },
      occluders: { value: makeOccluders() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vViewPos;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vViewPos = view.xyz;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      ${TURBULENCE}
      uniform bool darkCloud;
      uniform vec3 centreView;
      uniform mat3 viewToWorld;
      uniform vec3 primaryColor;
      uniform vec3 secondaryColor;
      uniform vec3 sunDirView;
      uniform vec3 seedOffset;
      uniform float fade;
      uniform float clock;
      uniform int occluderCount;
      uniform int marchSteps;
      uniform vec4 occluders[${MAX_OCCLUDERS}];
      varying vec3 vViewPos;

      vec2 raySphere(vec3 c, float r, vec3 d) {
        float b = dot(d, c);
        vec3 perp = c - b * d;
        float h2 = r * r - dot(perp, perp);
        if (h2 <= 0.0) return vec2(-1.0);
        float k = sqrt(h2);
        return vec2(b - k, b + k);
      }

      void main() {
        vec3 d = normalize(vViewPos);
        vec2 span = raySphere(centreView, 1.0, d);
        if (span.y <= 0.0) discard;

        float tStart = max(span.x, 0.0);
        float tEnd = span.y;

        // Analytical occlusion by resolved planets and stars so solid bodies slice cleanly through the gas.
        for (int i = 0; i < ${MAX_OCCLUDERS}; i++) {
          if (i >= occluderCount) break;
          vec4 occ = occluders[i];
          vec2 hit = raySphere(occ.xyz, occ.w, d);
          if (hit.y > 0.0) {
            float tOcc = max(hit.x, 0.0);
            tEnd = min(tEnd, tOcc);
          }
        }
        if (tEnd <= tStart) discard;

        float stepLen = (tEnd - tStart) / float(marchSteps);
        float jitter = 0.5 + 0.48 * (field(vec3(gl_FragCoord.xy, 0.5)) - 0.5);
        vec3 accum = vec3(0.0);
        float transmittance = 1.0;
        float forwardScatter = 0.65 + 0.55 * pow(max(dot(d, sunDirView), 0.0), 3.0);

        for (int i = 0; i < marchSteps; i++) {
          float t = tStart + (float(i) + jitter) * stepLen;
          vec3 localView = t * d - centreView;
          float r2 = dot(localView, localView);
          if (r2 >= 1.0) continue;

          // Transform into the nebula's world-stable frame so orbiting/turning never rotates the cloud.
          vec3 local = viewToWorld * localView;
          vec3 p = local * 2.25 + seedOffset + vec3(0.0, clock * 0.0012, 0.0);
          vec3 warp = vec3(cloudsAt(p), cloudsAt(p.yzx + 7.1), cloudsAt(p.zxy - 4.3)) - 0.5;
          // The proxy bounds the march. Bend the gas into loose lobes well
          // inside it so the edge never traces the silhouette of the sphere.
          vec3 lobe = local + 0.77 * warp;
          float envelope = (1.0 - smoothstep(0.18, 0.96, dot(lobe, lobe)))
            * (1.0 - smoothstep(0.62, 1.0, r2));
          vec3 flow = p * 2.1 + warp * 1.55;
          float n = cloudsAt(flow);
          float wisps = cloudsAt(flow * 3.4 + 2.25 * n);
          float folds = n + 0.28 * (wisps - 0.5);
          float filaments = exp(-22.0 * abs(folds - 0.57));
          float density = envelope * smoothstep(0.36, 0.69, folds + 0.32 * warp.y) * fade;
          if (density < 0.003) continue;

          // Dark dust knots absorb light while bright filaments scatter starlight.
          float dust = smoothstep(0.51, 0.77, folds + warp.x * 0.55);
          vec3 gasColor = mix(secondaryColor, primaryColor, smoothstep(0.32, 0.68, wisps + warp.z));
          vec3 sampleLight = gasColor * (0.34 + 1.7 * filaments) * forwardScatter
            * (1.0 - 0.92 * dust) * (darkCloud ? 0.26 : 1.0);
          float sigma = density * (1.15 + 5.4 * dust + (darkCloud ? 2.4 : 0.0));
          float stepTrans = exp(-sigma * stepLen);
          accum += transmittance * sampleLight * (1.0 - stepTrans) / max(sigma, 1e-4) * density;
          transmittance *= stepTrans;
          if (transmittance < 0.04) break;
        }

        gl_FragColor = vec4(accum, 1.0 - transmittance);
      }
    `,
  });
}

// Raymarched 3D volumetric nebulae surrounding planetary systems with analytical planet/star occlusion.
export class VolumetricNebulae {
  readonly object = new Group();
  readonly #slots: Mesh<SphereGeometry, ShaderMaterial>[] = [];
  readonly #centreView = new Vector3();
  readonly #viewToWorld = new Matrix3();
  readonly #sunDirView = new Vector3();

  constructor() {
    for (let i = 0; i < NEBULA_SLOTS; i++) {
      const mesh = new Mesh(sphere, volumetricMaterial());
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 5;
      this.object.add(mesh);
      this.#slots.push(mesh);
    }
  }

  update(
    nebulae: readonly { readonly nebula: Nebula; readonly offset: Vec3 }[],
    occluders: readonly NebulaOccluder[],
    camera: PerspectiveCamera,
    sunDirectionWorld: Vec3,
    position: Position,
    clock: number,
  ): VolumetricNebulaState {
    camera.updateMatrixWorld();
    this.#viewToWorld.setFromMatrix4(camera.matrixWorld);
    this.#sunDirView
      .set(sunDirectionWorld[0], sunDirectionWorld[1], sunDirectionWorld[2])
      .applyMatrix4(camera.matrixWorldInverse)
      .normalize();

    const ranked = nebulae
      .map((entry) => ({
        ...entry,
        distance: Math.hypot(entry.offset[0], entry.offset[1], entry.offset[2]),
      }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, NEBULA_SLOTS);

    let maxDensity = 0;
    let dominantColor: Vec3 = [0.6, 0.6, 0.7];

    for (const [i, slot] of this.#slots.entries()) {
      const entry = ranked[i];
      slot.visible = entry !== undefined;
      if (!entry) {
        continue;
      }
      const { nebula, offset, distance } = entry;
      // Smooth far fade-in well inside system range so clouds never pop into view.
      const fade = Math.min(1, Math.max(0, (4.5e10 - distance) / 2.2e10));
      slot.visible = fade > 0.005;
      if (!slot.visible) {
        continue;
      }
      const densityHere = nebulaDensityAt(offset, nebula.radius);
      if (densityHere > maxDensity) {
        maxDensity = densityHere;
        dominantColor = nebula.primaryColor;
      }

      slot.position.set(offset[0], offset[1], offset[2]);
      slot.scale.setScalar(nebula.radius);

      const u = slot.material.uniforms;
      this.#centreView
        .set(offset[0], offset[1], offset[2])
        .applyMatrix4(camera.matrixWorldInverse)
        .divideScalar(nebula.radius);
      (u["centreView"]!.value as Vector3).copy(this.#centreView);
      (u["viewToWorld"]!.value as Matrix3).copy(this.#viewToWorld);
      u["primaryColor"]!.value = nebula.primaryColor;
      u["secondaryColor"]!.value = nebula.secondaryColor;
      (u["sunDirView"]!.value as Vector3).copy(this.#sunDirView);
      u["seedOffset"]!.value = [
        ((nebula.seed >>> 0) % 997) * 0.13,
        ((nebula.seed >>> 10) % 991) * 0.17,
        ((nebula.seed >>> 20) % 983) * 0.19,
      ];
      u["fade"]!.value = fade;
      u["clock"]!.value = clock;
      u["darkCloud"]!.value = nebula.variant === "dark";

      const occArray = u["occluders"]!.value as Vector4[];
      const count = Math.min(MAX_OCCLUDERS, occluders.length);
      u["occluderCount"]!.value = count;
      for (let j = 0; j < count; j++) {
        const occ = occluders[j]!;
        this.#centreView.set(occ.offset[0], occ.offset[1], occ.offset[2]).applyMatrix4(camera.matrixWorldInverse);
        occArray[j]!.set(
          this.#centreView.x / nebula.radius,
          this.#centreView.y / nebula.radius,
          this.#centreView.z / nebula.radius,
          occ.radius / nebula.radius,
        );
      }
      // Also reference position to avoid unused lint if signature keeps position for future world-space anchors.
      void position;
    }

    return { density: maxDensity, color: dominantColor };
  }
}
