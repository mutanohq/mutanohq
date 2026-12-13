import {
  type CubeTexture,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  ShaderMaterial,
  WebGLCubeRenderTarget,
  type WebGLRenderer,
} from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

import type { Planet } from "../../universe/planets.ts";
import { LUT_VERTEX } from "./glsl/atmosphere.ts";
import { noiseUniforms, PLANET_NOISE } from "./glsl/noise.ts";
import { BAKE_SIZE, FIELDS } from "./glsl/surfaces.ts";

// Each texel's direction from the planet's centre, by the cube map conventions of OpenGL, and the coarse
// octaves of the asked field there.
const BAKE_FRAGMENT = /* glsl */ `
  ${PLANET_NOISE}
  ${FIELDS}
  uniform int face;
  uniform int field;

  vec3 faceDirection(vec2 uv) {
    float u = uv.x;
    float v = uv.y;
    if (face == 0) return vec3(1.0, -v, -u);
    if (face == 1) return vec3(-1.0, -v, u);
    if (face == 2) return vec3(u, 1.0, v);
    if (face == 3) return vec3(u, -1.0, -v);
    if (face == 4) return vec3(u, -v, 1.0);
    return vec3(-u, -v, -1.0);
  }

  void main() {
    vec3 n = normalize(faceDirection(gl_FragCoord.xy / ${BAKE_SIZE.toFixed(1)} * 2.0 - 1.0));
    gl_FragColor = field == 2 ? coarseClouds(n, 0.0) : coarseField(field, n, 0.0);
  }
`;

export const bakeMaterial = new ShaderMaterial({
  uniforms: { ...noiseUniforms(), face: { value: 0 }, field: { value: 0 }, kind: { value: 0 }, seed: { value: 0 } },
  vertexShader: LUT_VERTEX,
  fragmentShader: BAKE_FRAGMENT,
  depthTest: false,
  depthWrite: false,
});
const quad = new FullScreenQuad(bakeMaterial);

function bakeTarget(): WebGLCubeRenderTarget {
  return new WebGLCubeRenderTarget(BAKE_SIZE, {
    type: HalfFloatType,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
    generateMipmaps: true,
  });
}

// One planet's coarse noise, baked into three cube maps (its two surface fields and its clouds) when the
// planet grows large on screen. About 50 MB of video memory, so only the largest planets in view get one.
export class PlanetBake {
  planet: Planet | null = null;
  // Whether the maps still hold some other planet, or nothing.
  stale = true;
  readonly #targets = [bakeTarget(), bakeTarget(), bakeTarget()] as const;

  get fieldA(): CubeTexture {
    return this.#targets[0].texture;
  }

  get fieldB(): CubeTexture {
    return this.#targets[1].texture;
  }

  get clouds(): CubeTexture {
    return this.#targets[2].texture;
  }

  // Safe to call mid-frame, such as from onBeforeRender: the renderer's target is restored afterwards.
  build(renderer: WebGLRenderer, kind: number, seed: number, cloudy: boolean): void {
    const target = renderer.getRenderTarget();
    const activeFace = renderer.getActiveCubeFace();
    const level = renderer.getActiveMipmapLevel();
    const u = bakeMaterial.uniforms;
    u["kind"]!.value = kind;
    u["seed"]!.value = seed;
    for (const [field, output] of this.#targets.entries()) {
      if (field === 2 && !cloudy) {
        continue;
      }
      u["field"]!.value = field;
      for (let face = 0; face < 6; face++) {
        u["face"]!.value = face;
        renderer.setRenderTarget(output, face);
        quad.render(renderer);
      }
    }
    renderer.setRenderTarget(target, activeFace, level);
    this.stale = false;
  }
}
