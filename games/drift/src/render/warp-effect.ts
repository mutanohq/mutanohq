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

const INNER_STREAKS = 360;
const OUTER_STREAKS = 360;
const STREAK_COUNT = INNER_STREAKS + OUTER_STREAKS;
const CYLINDER_LENGTH = 560;

const PALETTE: readonly Vec3[] = [
  [0.72, 0.88, 1.0],
  [0.95, 0.96, 1.0],
  [1.0, 0.88, 0.72],
  [0.64, 0.78, 1.0],
];

// Two-shell spectral starlight tunnel aligned along the interstellar warp or Supercruise axis.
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
    const colors = new Float32Array(STREAK_COUNT * 6);

    for (let i = 0; i < STREAK_COUNT; i++) {
      const inner = i < INNER_STREAKS;
      const minR = inner ? 15 : 68;
      const maxR = inner ? 68 : 175;
      const angle = rand() * Math.PI * 2;
      const radius = minR + (maxR - minR) * Math.sqrt(rand());
      const z = (rand() - 0.5) * CYLINDER_LENGTH;
      const speed = (inner ? 0.95 : 0.5) + 0.75 * rand();
      this.#seeds[i * 4] = Math.cos(angle) * radius;
      this.#seeds[i * 4 + 1] = Math.sin(angle) * radius;
      this.#seeds[i * 4 + 2] = z;
      this.#seeds[i * 4 + 3] = speed;

      const tint = PALETTE[Math.floor(rand() * PALETTE.length)]!;
      const headShade = inner ? 0.95 : 0.72;
      const tailShade = inner ? 0.35 : 0.18;
      const ci = i * 6;
      colors[ci] = tint[0] * headShade;
      colors[ci + 1] = tint[1] * headShade;
      colors[ci + 2] = tint[2] * headShade;
      colors[ci + 3] = tint[0] * tailShade;
      colors[ci + 4] = tint[1] * tailShade;
      colors[ci + 5] = tint[2] * tailShade;
    }
    this.#geometry = new BufferGeometry();
    this.#geometry.setAttribute("position", new BufferAttribute(this.#positions, 3));
    this.#geometry.setAttribute("color", new BufferAttribute(colors, 3));
    this.#material = new LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.object = new LineSegments(this.#geometry, this.#material);
    this.object.frustumCulled = false;
    this.object.visible = false;
  }

  update(stretch: number, supercruiseLevel: number, direction: Vec3 | null, clock: number): void {
    const cruiseStreak = supercruiseLevel > 0.35 ? ((supercruiseLevel - 0.35) / 0.65) * 0.28 : 0;
    const intensity = Math.max(stretch, cruiseStreak);
    if (intensity <= 0.002 || !direction) {
      this.object.visible = false;
      return;
    }
    this.object.visible = true;
    this.#dir.set(direction[0], direction[1], direction[2]).normalize();
    this.#quat.setFromUnitVectors(this.#forward, this.#dir);
    this.object.quaternion.copy(this.#quat);

    const streakLen = 6 + 175 * intensity;
    const travel = clock * (220 + 2100 * intensity);
    this.#material.opacity = Math.min(0.88, intensity * 0.95);
    const activeCount = stretch > 0.02 ? STREAK_COUNT : Math.floor(INNER_STREAKS * 0.5) + OUTER_STREAKS;
    for (let i = 0; i < STREAK_COUNT; i++) {
      const idx = i * 6;
      if (i < INNER_STREAKS && i >= activeCount && stretch <= 0.02) {
        this.#positions[idx] = 0;
        this.#positions[idx + 1] = 0;
        this.#positions[idx + 2] = 1e4;
        this.#positions[idx + 3] = 0;
        this.#positions[idx + 4] = 0;
        this.#positions[idx + 5] = 1e4;
        continue;
      }
      const x = this.#seeds[i * 4]!;
      const y = this.#seeds[i * 4 + 1]!;
      const baseZ = this.#seeds[i * 4 + 2]!;
      const speed = this.#seeds[i * 4 + 3]!;
      // Move streaks from ahead (-Z) toward behind (+Z).
      const z =
        ((((baseZ + travel * speed) % CYLINDER_LENGTH) + CYLINDER_LENGTH) % CYLINDER_LENGTH) - CYLINDER_LENGTH * 0.5;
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
