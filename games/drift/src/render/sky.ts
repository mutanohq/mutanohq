import { BackSide, Mesh, ShaderMaterial, SphereGeometry } from "three";

import { LOG_DEPTH_FRAGMENT, LOG_DEPTH_FRAGMENT_PARS, LOG_DEPTH_VERTEX, LOG_DEPTH_VERTEX_PARS, NOISE } from "./glsl.ts";

// Far enough to sit behind everything, near enough for the camera's far plane.
const SKY_RADIUS = 1e25;

// Builds a tilted orthonormal basis for the galactic plane from the universe seed.
function galacticBasis(seed: number): {
  readonly normal: [number, number, number];
  readonly coreDir: [number, number, number];
} {
  const s1 = ((seed >>> 0) % 997) / 997;
  const s2 = ((seed >>> 10) % 991) / 991;
  const s3 = ((seed >>> 20) % 983) / 983;
  const theta = s1 * Math.PI * 2;
  const phi = 0.35 + s2 * 0.9;
  const nx = Math.sin(phi) * Math.cos(theta);
  const ny = Math.cos(phi);
  const nz = Math.sin(phi) * Math.sin(theta);
  // Tangent vector inside the plane pointing toward the galactic core.
  const ref: [number, number, number] = Math.abs(ny) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const tx = ny * ref[2] - nz * ref[1];
  const ty = nz * ref[0] - nx * ref[2];
  const tz = nx * ref[1] - ny * ref[0];
  const tl = Math.hypot(tx, ty, tz);
  const u: [number, number, number] = [tx / tl, ty / tl, tz / tl];
  const v: [number, number, number] = [ny * u[2] - nz * u[1], nz * u[0] - nx * u[2], nx * u[1] - ny * u[0]];
  const angle = s3 * Math.PI * 2;
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  return {
    normal: [nx, ny, nz],
    coreDir: [u[0] * ca + v[0] * sa, u[1] * ca + v[1] * sa, u[2] * ca + v[2] * sa],
  };
}

export interface SkyHandle {
  readonly mesh: Mesh;
  setTravelOffset(offset: readonly [number, number, number]): void;
}

// The sky behind every star: a tilted galactic band with dark occluding dust rifts, sparse austere nebulae,
// and ultra-faint distant galaxies that subtly parallax across deep interstellar distances.
export function createSky(seed: number): SkyHandle {
  const basis = galacticBasis(seed);
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: {
      seedOffset: { value: [((seed >>> 0) % 997) * 1.37, ((seed >>> 10) % 991) * 0.71, ((seed >>> 20) % 983) * 1.13] },
      galNormal: { value: basis.normal },
      octaves: { value: [3, 4, 5] },
      galCore: { value: basis.coreDir },
      travelOffset: { value: [0, 0, 0] },
    },
    vertexShader: /* glsl */ `
      ${LOG_DEPTH_VERTEX_PARS}
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        ${LOG_DEPTH_VERTEX}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOG_DEPTH_FRAGMENT_PARS}
      ${NOISE}
      uniform vec3 seedOffset;
      uniform vec3 galNormal;
      uniform ivec3 octaves;
      uniform vec3 galCore;
      uniform vec3 travelOffset;
      varying vec3 vDirection;

      vec3 galaxy(vec3 direction) {
        const float GRID = 36.0;
        vec3 p = direction * GRID;
        vec3 cell = floor(p);
        float presence = hash13(cell + seedOffset);
        if (presence > 0.04) return vec3(0.0);
        vec3 centre = cell + 0.3 + 0.4 * vec3(hash13(cell + 1.7), hash13(cell + 4.1), hash13(cell + 8.3));
        vec3 axisA = normalize(vec3(hash13(cell + 2.2), hash13(cell + 5.5), hash13(cell + 9.9)) - 0.5);
        vec3 axisB = normalize(cross(axisA, direction));
        vec3 d = p - centre;
        float size = 0.02 + 0.055 * hash13(cell + 3.3);
        float flatness = 0.25 + 0.75 * hash13(cell + 6.6);
        float a = dot(d, axisA) / size;
        float b = dot(d, axisB) / (size * flatness);
        float r2 = a * a + b * b;
        float core = exp(-r2 * 7.0);
        float halo = exp(-sqrt(r2) * 3.5) * 0.3;
        vec3 tint = mix(vec3(1.0, 0.84, 0.68), vec3(0.75, 0.85, 1.0), hash13(cell + 7.7));
        return tint * (core + halo) * (0.012 + 0.04 * presence * 25.0);
      }

      void main() {
        vec3 d = normalize(vDirection);
        vec3 drift = travelOffset * 0.00018;
        float lat = dot(d, galNormal);
        float coreAlign = max(dot(d, galCore), 0.0);

        // Galactic band: broad outer starlight haze plus warm dense bulge near the core direction.
        float band = exp(-lat * lat * 26.0);
        float bulge = exp(-lat * lat * 10.0) * pow(coreAlign, 4.0);
        vec3 warp = vec3(
          fbm(d * 3.0 + seedOffset + drift * 0.5, octaves.x),
          fbm(d * 3.0 + seedOffset + 13.7 + drift * 0.5, octaves.x),
          fbm(d * 3.0 + seedOffset + 29.1 + drift * 0.5, octaves.x)
        ) - 0.5;
        float starHaze = fbm(d * 6.5 + warp * 0.7 + seedOffset + drift, octaves.z);
        float fineClumps = fbm(d * 18.0 + seedOffset * 1.4 + drift * 1.4, octaves.x);

        // Dark molecular dust lanes along the galactic equator actively occlude the starlight behind them.
        float riftNoise = fbm(d * 7.5 + warp * 1.4 + seedOffset * 0.6 + drift, octaves.z);
        float riftDetail = fbm(d * 22.0 + seedOffset * 1.9 + drift * 1.6, octaves.x);
        float riftShape = smoothstep(0.42, 0.68, riftNoise * 0.75 + riftDetail * 0.25);
        float dustLane = exp(-lat * lat * 190.0) * riftShape;
        float occlusion = 1.0 - 0.88 * dustLane;

        vec3 armTint = mix(vec3(0.28, 0.38, 0.62), vec3(0.55, 0.45, 0.38), starHaze);
        vec3 coreTint = vec3(0.95, 0.72, 0.48);
        vec3 bandColor = (armTint * (0.01 + 0.022 * starHaze * (0.6 + 0.8 * fineClumps)) * band
          + coreTint * (0.018 + 0.02 * starHaze) * bulge) * occlusion;

        // Ultra-subtle distant background glow; reachable 3D nebulae live in world space instead.
        float nebMask = smoothstep(0.62, 0.86, fbm(d * 2.1 + seedOffset * 0.4 + drift * 0.8, octaves.y));
        float filaments = pow(max(1.0 - abs(fbm(d * 9.0 + warp + seedOffset + drift, octaves.y) * 2.0 - 1.0), 0.0), 3.0);
        vec3 nebTint = mix(vec3(0.45, 0.14, 0.12), vec3(0.14, 0.26, 0.46), fbm(d * 1.7 + seedOffset * 1.1, octaves.x));
        vec3 nebula = nebTint * nebMask * (0.008 + 0.012 * filaments) * (0.25 + 0.75 * band) * (1.0 - 0.65 * dustLane);

        vec3 color = bandColor + nebula + galaxy(d) * occlusion;
        gl_FragColor = vec4(color, 1.0);
        ${LOG_DEPTH_FRAGMENT}
      }
    `,
  });
  const sky = new Mesh(new SphereGeometry(1, 64, 32), material);
  sky.scale.setScalar(SKY_RADIUS);
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  return {
    mesh: sky,
    setTravelOffset: (offset) => {
      material.uniforms["travelOffset"]!.value = [offset[0], offset[1], offset[2]];
    },
  };
}
