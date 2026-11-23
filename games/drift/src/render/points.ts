import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial } from "three";

import { LOG_DEPTH_FRAGMENT, LOG_DEPTH_FRAGMENT_PARS, LOG_DEPTH_VERTEX, LOG_DEPTH_VERTEX_PARS } from "./glsl.ts";

// Brightness at the faintest visible flux, before the fade-in.
const ENERGY_PER_FLUX = 0.08;
// Fluxes, as multiples of the visibility limit, over which a point fades in. A body at the edge of its
// population's reach is at most at the limit, so nothing pops into view as sectors load.
const FADE_START = 1;
const FADE_END = 2.5;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// How much light a point at `relativeFlux` times the visibility limit puts on screen; zero below the limit.
export function pointEnergy(relativeFlux: number): number {
  return ENERGY_PER_FLUX * relativeFlux * smoothstep(FADE_START, FADE_END, relativeFlux);
}

// Every unresolved light in the sky: stars, feeding black holes, and planets, each a small glow whose light
// is spread wider as it brightens, the way a lens spreads a bright star.
export class LuminousPoints {
  readonly object: Points;
  #positions: Float32Array;
  #colors: Float32Array;
  #energies: Float32Array;
  #count = 0;
  readonly #capacity: number;
  readonly #geometry: BufferGeometry;

  constructor(capacity: number) {
    this.#capacity = capacity;
    this.#positions = new Float32Array(capacity * 3);
    this.#colors = new Float32Array(capacity * 3);
    this.#energies = new Float32Array(capacity);
    this.#geometry = new BufferGeometry();
    this.#geometry.setAttribute("position", new BufferAttribute(this.#positions, 3));
    this.#geometry.setAttribute("color", new BufferAttribute(this.#colors, 3));
    this.#geometry.setAttribute("energy", new BufferAttribute(this.#energies, 1));
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { pixelRatio: { value: 1 } },
      vertexShader: /* glsl */ `
        ${LOG_DEPTH_VERTEX_PARS}
        attribute vec3 color;
        attribute float energy;
        uniform float pixelRatio;
        varying vec3 vColor;
        varying float vPeak;
        varying float vSigma;
        varying float vSize;
        const float PEAK_MAX = 6.0;
        const float SIGMA_MIN = 0.75;
        // Past this spread a bright star stops widening and its core brightens instead, so it stays a sharp
        // point under a halo the bloom draws, not a wide blob.
        const float SIGMA_MAX = 3.0;
        const float CORE_MAX = 24.0;
        void main() {
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          ${LOG_DEPTH_VERTEX}
          float peak = min(energy, PEAK_MAX);
          float spread = SIGMA_MIN * sqrt(energy / max(peak, 1e-6));
          peak = min(peak * max(spread / SIGMA_MAX, 1.0) * max(spread / SIGMA_MAX, 1.0), CORE_MAX);
          float sigma = min(spread, SIGMA_MAX) * pixelRatio;
          vColor = color;
          vPeak = peak;
          vSigma = sigma;
          vSize = ceil(6.0 * sigma + 2.0);
          gl_PointSize = energy <= 0.0 ? 0.0 : vSize;
        }
      `,
      fragmentShader: /* glsl */ `
        ${LOG_DEPTH_FRAGMENT_PARS}
        varying vec3 vColor;
        varying float vPeak;
        varying float vSigma;
        varying float vSize;
        void main() {
          vec2 p = (gl_PointCoord - 0.5) * vSize;
          float intensity = vPeak * exp(-dot(p, p) / (2.0 * vSigma * vSigma));
          gl_FragColor = vec4(vColor * intensity, 1.0);
          ${LOG_DEPTH_FRAGMENT}
        }
      `,
    });
    this.object = new Points(this.#geometry, material);
    this.object.frustumCulled = false;
  }

  setPixelRatio(ratio: number): void {
    (this.object.material as ShaderMaterial).uniforms["pixelRatio"]!.value = ratio;
  }

  begin(): void {
    this.#count = 0;
  }

  // Adds a point at a position in metres from the camera. Points past the capacity are dropped.
  add(x: number, y: number, z: number, color: readonly number[], energy: number): void {
    if (energy <= 0 || this.#count >= this.#capacity) {
      return;
    }
    const i = this.#count++;
    this.#positions[i * 3] = x;
    this.#positions[i * 3 + 1] = y;
    this.#positions[i * 3 + 2] = z;
    this.#colors[i * 3] = color[0]!;
    this.#colors[i * 3 + 1] = color[1]!;
    this.#colors[i * 3 + 2] = color[2]!;
    this.#energies[i] = energy;
  }

  end(): void {
    this.#geometry.setDrawRange(0, this.#count);
    for (const name of ["position", "color", "energy"]) {
      const attribute = this.#geometry.getAttribute(name) as BufferAttribute;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.#count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }
}
