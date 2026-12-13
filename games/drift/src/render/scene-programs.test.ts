import {
  BoxGeometry,
  Group,
  Mesh,
  type Object3D,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
} from "three";
import { describe, expect, it } from "vitest";

import { ScenePrograms } from "./scene-programs.ts";

function setup() {
  const previous = new WebGLRenderTarget();
  const target = new WebGLRenderTarget();
  let current: WebGLRenderTarget | null = previous;
  const queued: Object3D[] = [];
  const renderer = {
    getRenderTarget: () => current,
    setRenderTarget: (next: WebGLRenderTarget | null) => {
      current = next;
    },
    compileAsync: (object: Object3D) => {
      expect(current).toBe(target);
      queued.push(object);
      return Promise.resolve(object);
    },
  };
  const camera = new PerspectiveCamera(65, 1, 1, 100);
  const scene = new Scene();
  const lens = new ShaderMaterial();
  const programs = new ScenePrograms(lens);
  const ship = new Scene();
  const prepare = () => programs.prepare({ renderer, camera, scene, ship, target });
  return { prepare, scene, queued, previous, renderer, lens };
}

describe("ScenePrograms", () => {
  it("prepares the fullscreen lens before the first jump can enter dust", async () => {
    const { prepare, queued, lens } = setup();
    await prepare();
    const quad = queued.find((object) => object instanceof Mesh && object.material === lens);
    expect(quad).toBeInstanceOf(Mesh);
    expect(prepare()).toBeNull();
  });

  it("prepares visible materials once and waits again when their program changes", async () => {
    const { prepare, scene, queued, previous, renderer } = setup();
    const planet = new Mesh(new BoxGeometry(), new ShaderMaterial());
    planet.position.z = -5;
    scene.add(planet);
    const ready = prepare();
    expect(ready).not.toBeNull();
    expect(renderer.getRenderTarget()).toBe(previous);
    await ready;
    expect(queued).toContain(planet);
    expect(prepare()).toBeNull();

    queued.length = 0;
    planet.material.needsUpdate = true;
    await prepare();
    expect(queued).toEqual([planet]);
  });

  it("leaves hidden and off-camera planets until they first come into view", async () => {
    const { prepare, scene, queued } = setup();
    const slot = new Group();
    const planet = new Mesh(new BoxGeometry(), new ShaderMaterial());
    scene.add(slot);
    slot.add(planet);
    slot.visible = false;
    slot.position.z = -5;
    await prepare();
    expect(queued).not.toContain(planet);
    slot.visible = true;
    slot.position.z = 5;
    expect(prepare()).toBeNull();
    slot.position.z = -5;
    await prepare();
    expect(queued).toContain(planet);
  });

  it("restores the previous render target even when a driver call fails", () => {
    const { prepare, previous, renderer } = setup();
    renderer.compileAsync = () => {
      throw new Error("Compile failed");
    };
    expect(prepare).toThrow("Compile failed");
    expect(renderer.getRenderTarget()).toBe(previous);
  });

  it("lets the regular draw proceed when parallel compilation is unavailable for a program", async () => {
    const { prepare, renderer } = setup();
    renderer.compileAsync = () => Promise.reject(new Error("Compile failed"));
    await prepare();
    expect(prepare()).toBeNull();
  });
});
