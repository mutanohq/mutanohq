import {
  HalfFloatType,
  type IUniform,
  LinearFilter,
  ShaderMaterial,
  type Texture,
  WebGLRenderTarget,
  type WebGLRenderer,
} from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

import {
  LUT_VERTEX,
  MULTI_SCATTERING_FRAGMENT,
  MULTI_SCATTERING_SIZE,
  TRANSMITTANCE_FRAGMENT,
  TRANSMITTANCE_HEIGHT,
  TRANSMITTANCE_WIDTH,
} from "./glsl/atmosphere.ts";

// The uniforms ATMOSPHERE_PARS declares, other than its two LUTs.
export const ATMOSPHERE_UNIFORMS = [
  "groundRadius",
  "topRadius",
  "rayleighScattering",
  "rayleighHeight",
  "mieScattering",
  "mieExtinction",
  "mieHeight",
  "mieG",
  "absorptionExtinction",
  "absorptionLayer",
  "groundAlbedo",
] as const;

function lutMaterial(fragmentShader: string): ShaderMaterial {
  const uniforms: Record<string, IUniform> = { transmittanceLut: { value: null }, directionsPerAxis: { value: 8 } };
  for (const name of ATMOSPHERE_UNIFORMS) {
    uniforms[name] = { value: 0 };
  }
  return new ShaderMaterial({
    uniforms,
    vertexShader: LUT_VERTEX,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
  });
}

function lutTarget(width: number, height: number): WebGLRenderTarget {
  return new WebGLRenderTarget(width, height, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
    generateMipmaps: false,
  });
}

// Shared by every planet: a slot copies its values in just before building its own LUTs.
export const transmittanceMaterial = lutMaterial(TRANSMITTANCE_FRAGMENT);
export const multiScatteringMaterial = lutMaterial(MULTI_SCATTERING_FRAGMENT);
const transmittanceQuad = new FullScreenQuad(transmittanceMaterial);
const multiScatteringQuad = new FullScreenQuad(multiScatteringMaterial);

// A planet slot's atmosphere lookup tables, rebuilt on the GPU when the slot takes a new planet: well under a
// millisecond there, against the 20 samples per pixel they save every frame.
export class AtmosphereLuts {
  readonly #transmittance = lutTarget(TRANSMITTANCE_WIDTH, TRANSMITTANCE_HEIGHT);
  readonly #multiScattering = lutTarget(MULTI_SCATTERING_SIZE, MULTI_SCATTERING_SIZE);

  get transmittance(): Texture {
    return this.#transmittance.texture;
  }

  get multiScattering(): Texture {
    return this.#multiScattering.texture;
  }

  // Safe to call mid-frame, such as from onBeforeRender: the renderer's target is restored afterwards.
  build(renderer: WebGLRenderer, atmosphere: Record<string, IUniform>): void {
    const target = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const level = renderer.getActiveMipmapLevel();
    for (const [quad, output] of [
      [transmittanceQuad, this.#transmittance],
      [multiScatteringQuad, this.#multiScattering],
    ] as const) {
      const uniforms = (quad.material as ShaderMaterial).uniforms;
      for (const name of ATMOSPHERE_UNIFORMS) {
        uniforms[name]!.value = atmosphere[name]!.value;
      }
      // Never bound while it is being drawn into.
      uniforms["transmittanceLut"]!.value = output === this.#transmittance ? null : this.#transmittance.texture;
      renderer.setRenderTarget(output);
      quad.render(renderer);
    }
    renderer.setRenderTarget(target, face, level);
  }
}
