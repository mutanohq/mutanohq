import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  LineBasicMaterial,
  LineSegments,
  Quaternion,
  Vector3,
} from "three";

import type { Vec3 } from "../universe/position.ts";
import { createRandom } from "../universe/random.ts";

const STREAK_COUNT = 480;
const CYLINDER_RADIUS = 120;
const CYLINDER_LENGTH = 500;
const MIN_RADIUS = 16;

// Radial starlight streaks aligned along the interstellar warp axis around the camera.
export class WarpEffect {
  readonly object: LineSegments;
  readonly #seeds: Float32Array;
  readonly #positions: Float32Array;
  readonly #geometry: BufferGeometry;
  readonly #material: LineBasicMaterial;
  readonly #forward = new Vector3(0, 0, -1);
  readonly #dir = new Vector3();
  readonly #quat = new Quaternion();

  constructor(seed: number) {
    const rand = createRandom(seed ^ 0x42a9);
    this.#seeds = new Float32Array(STREAK_COUNT * 4);
    this.#positions = new Float32Array(STREAK_COUNT * 6);
    for (let i = 0; i < STREAK_COUNT; i++) {
      const angle = rand() * Math.PI * 2;
      const radius = MIN_RADIUS + (CYLINDER_RADIUS - MIN_RADIUS) * Math.sqrt(rand());
      const z = (rand() - 0.5) * CYLINDER_LENGTH;
      const speed = 0.6 + 0.8 * rand();
      this.#seeds[i * 4] = Math.cos(angle) * radius;
      this.#seeds[i * 4 + 1] = Math.sin(angle) * radius;
      this.#seeds[i * 4 + 2] = z;
      this.#seeds[i * 4 + 3] = speed;
    }
    this.#geometry = new BufferGeometry();
    this.#geometry.setAttribute("position", new BufferAttribute(this.#positions, 3));
    this.#material = new LineBasicMaterial({
      color: 0xaad4ff,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.object = new LineSegments(this.#geometry, this.#material);
    this.object.frustumCulled = false;
    this.object.visible = false;
  }

  update(stretch: number, direction: Vec3 | null, clock: number): void {
    if (stretch <= 0.002 || !direction) {
      this.object.visible = false;
      return;
    }
    this.object.visible = true;
    this.#dir.set(direction[0], direction[1], direction[2]).normalize();
    this.#quat.setFromUnitVectors(this.#forward, this.#dir);
    this.object.quaternion.copy(this.#quat);

    const streakLen = 8 + 165 * stretch;
    const travel = clock * (240 + 1800 * stretch);
    this.#material.opacity = Math.min(0.85, stretch * 0.9);
    for (let i = 0; i < STREAK_COUNT; i++) {
      const x = this.#seeds[i * 4]!;
      const y = this.#seeds[i * 4 + 1]!;
      const baseZ = this.#seeds[i * 4 + 2]!;
      const speed = this.#seeds[i * 4 + 3]!;
      // Move streaks from ahead (-Z) toward behind (+Z).
      const z =
        ((((baseZ + travel * speed) % CYLINDER_LENGTH) + CYLINDER_LENGTH) % CYLINDER_LENGTH) - CYLINDER_LENGTH * 0.5;
      const idx = i * 6;
      this.#positions[idx] = x;
      this.#positions[idx + 1] = y;
      this.#positions[idx + 2] = z;
      this.#positions[idx + 3] = x;
      this.#positions[idx + 4] = y;
      this.#positions[idx + 5] = z + streakLen * speed;
    }
    (this.#geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
  }
}
