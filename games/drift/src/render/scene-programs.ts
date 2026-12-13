import {
  BufferGeometry,
  Float32BufferAttribute,
  Frustum,
  Matrix4,
  Mesh,
  type PerspectiveCamera,
  type Scene,
  ShaderMaterial,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";

import { bakeMaterial } from "./planet/bake.ts";
import { multiScatteringMaterial, transmittanceMaterial } from "./planet/luts.ts";

interface Preparation {
  renderer: Pick<WebGLRenderer, "getRenderTarget" | "setRenderTarget" | "compileAsync">;
  camera: PerspectiveCamera;
  scene: Scene;
  ship: Scene;
  target: WebGLRenderTarget;
}

// Three's scene-wide compile also visits hidden pool slots and offscreen planets.
// Prepare only the programs this camera can draw, using the composer's output format.
export class ScenePrograms {
  readonly #prepared = new WeakMap<ShaderMaterial, number>();
  readonly #frustum = new Frustum();
  readonly #projection = new Matrix4();
  #first = true;
  readonly #lens: ShaderMaterial;

  constructor(lens: ShaderMaterial) {
    this.#lens = lens;
  }

  prepare(options: Preparation): Promise<unknown> | null {
    const { renderer, camera, scene, target } = options;
    const jobs: Promise<unknown>[] = [];
    this.#frustum.setFromProjectionMatrix(
      this.#projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const previous = renderer.getRenderTarget();
    try {
      // The planet bakes and the warp reveal run outside the scene graph.
      // Queue them with the first sky so the lens cannot stall mid-jump.
      if (this.#first) {
        this.#first = false;
        renderer.setRenderTarget(target);
        // Match FullScreenQuad's position and UV attributes. Three caches a
        // different program for an empty geometry or a mesh with normals.
        const quad = new BufferGeometry();
        quad.setAttribute("position", new Float32BufferAttribute([], 3));
        quad.setAttribute("uv", new Float32BufferAttribute([], 2));
        for (const material of [bakeMaterial, transmittanceMaterial, multiScatteringMaterial, this.#lens]) {
          jobs.push(renderer.compileAsync(new Mesh(quad, material), camera, scene));
        }
        jobs.push(renderer.compileAsync(options.ship, camera));
      }
      scene.traverseVisible((object) => {
        if (!(object instanceof Mesh) || !(object.material instanceof ShaderMaterial)) {
          return;
        }
        const material = object.material;
        if (this.#prepared.get(material) === material.version) {
          return;
        }
        object.updateWorldMatrix(true, false);
        if (object.frustumCulled && !this.#frustum.intersectsObject(object)) {
          return;
        }
        if (jobs.length === 0) {
          renderer.setRenderTarget(target);
        }
        jobs.push(renderer.compileAsync(object, camera, scene));
        this.#prepared.set(material, material.version);
      });
    } finally {
      if (renderer.getRenderTarget() !== previous) {
        renderer.setRenderTarget(previous);
      }
    }
    // Let a failed preparation fall through to Three's normal first-draw
    // diagnostics once the other programs have finished compiling.
    return jobs.length ? Promise.allSettled(jobs) : null;
  }
}
