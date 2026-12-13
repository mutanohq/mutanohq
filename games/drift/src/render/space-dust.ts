import { AdditiveBlending, BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments } from "three";

import type { Vec3 } from "../universe/position.ts";
import { createRandom } from "../universe/random.ts";

const DUST_COUNT = 260;
const BOX_SIZE = 160;
const HALF_BOX = BOX_SIZE * 0.5;

function wrap(value: number): number {
  return ((((value + HALF_BOX) % BOX_SIZE) + BOX_SIZE) % BOX_SIZE) - HALF_BOX;
}

// Local wrapping space-dust motes around the camera so ship velocity and direction are immediately legible.
export class SpaceDust {
  readonly object: LineSegments;
  readonly #centers: Float32Array;
  readonly #positions: Float32Array;
  readonly #colors = new Float32Array(DUST_COUNT * 6);
  readonly #geometry: BufferGeometry;
  readonly #material: LineBasicMaterial;

  constructor(seed: number) {
    const rand = createRandom(seed ^ 0x71c3);
    this.#centers = new Float32Array(DUST_COUNT * 3);
    this.#positions = new Float32Array(DUST_COUNT * 6);
    for (let i = 0; i < DUST_COUNT; i++) {
      this.#centers[i * 3] = (rand() - 0.5) * BOX_SIZE;
      this.#centers[i * 3 + 1] = (rand() - 0.5) * BOX_SIZE;
      this.#centers[i * 3 + 2] = (rand() - 0.5) * BOX_SIZE;
    }
    this.#geometry = new BufferGeometry();
    this.#geometry.setAttribute("position", new BufferAttribute(this.#positions, 3));
    this.#geometry.setAttribute("color", new BufferAttribute(this.#colors, 3));
    this.#material = new LineBasicMaterial({
      color: 0xb8c8dc,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.object = new LineSegments(this.#geometry, this.#material);
    this.object.frustumCulled = false;
  }

  update(
    velocity: Vec3,
    {
      pulseLevel,
      density: nebulaDensity,
      color: nebulaColor,
      dt,
    }: {
      pulseLevel: number;
      density: number;
      color: Vec3;
      dt: number;
    },
  ): void {
    const speed = Math.hypot(velocity[0], velocity[1], velocity[2]);
    if (speed < 1) {
      this.object.visible = false;
      return;
    }
    this.object.visible = true;
    const dx = velocity[0] / speed;
    const dy = velocity[1] / speed;
    const dz = velocity[2] / speed;

    // Logarithmic visual speed keeps dust drifting naturally from low-orbit skims to Pulse Drive.
    const visualSpeed = Math.min(240, Math.log10(1 + speed / 200) * 24) * (1 + pulseLevel * 0.5);
    const speedFactor = Math.min(1, visualSpeed / 240);
    const streak = 0.18 + 2.4 * speedFactor + 2.6 * pulseLevel;

    this.#material.opacity = 0.04 + 0.12 * speedFactor + 0.34 * nebulaDensity;
    this.#material.color.setRGB(
      0.72 + (nebulaColor[0] - 0.72) * nebulaDensity * 0.8,
      0.78 + (nebulaColor[1] - 0.78) * nebulaDensity * 0.8,
      0.88 + (nebulaColor[2] - 0.88) * nebulaDensity * 0.8,
    );

    const step = visualSpeed * dt;
    for (let i = 0; i < DUST_COUNT; i++) {
      const ci = i * 3;
      const x = wrap(this.#centers[ci]! - dx * step);
      const y = wrap(this.#centers[ci + 1]! - dy * step);
      const z = wrap(this.#centers[ci + 2]! - dz * step);
      this.#centers[ci] = x;
      this.#centers[ci + 1] = y;
      this.#centers[ci + 2] = z;

      const pi = i * 6;
      this.#positions[pi] = x;
      this.#positions[pi + 1] = y;
      this.#positions[pi + 2] = z;
      this.#positions[pi + 3] = x + dx * streak;
      this.#positions[pi + 4] = y + dy * streak;
      this.#positions[pi + 5] = z + dz * streak;
      // Hide the wrap at the box edges and fade close passes before they streak across the lens.
      const distance = Math.hypot(x, y, z);
      const fade = Math.max(0, Math.min(1, (HALF_BOX - distance) / 18, (distance - 6) / 12));
      this.#colors.fill(fade, pi, pi + 3);
    }
    (this.#geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
    (this.#geometry.getAttribute("color") as BufferAttribute).needsUpdate = true;
  }
}
