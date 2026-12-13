import {
  AdditiveBlending,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from "three";

import type { Vec3 } from "../universe/position.ts";
import { createRandom } from "../universe/random.ts";

const STREAKS = 960;
const FORWARD = new Vector3(0, 0, -1);

// A moving column of luminous dust. Each quad follows its own projected path,
// with a narrow core and fading wings that soften subpixel motion.
export class WarpEffect {
  readonly object: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly #direction = new Vector3();
  readonly #travel = { value: 0 };
  readonly #intensity = { value: 0 };
  readonly #pixelAngle = { value: 0 };

  constructor(seed: number) {
    const rand = createRandom(seed ^ 0x42a9);
    const samples = new Float32Array(STREAKS * 4);
    for (let i = 0; i < STREAKS; i++) {
      const angle = rand() * Math.PI * 2;
      const radius = 18 + 168 * Math.sqrt(rand());
      samples.set([Math.cos(angle) * radius, Math.sin(angle) * radius, rand(), rand()], i * 4);
    }
    const plane = new PlaneGeometry(2, 2);
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(plane.index);
    geometry.setAttribute("position", plane.getAttribute("position"));
    geometry.setAttribute("particle", new InstancedBufferAttribute(samples, 4));
    // Keep this mesh available for startup compilation, even while idle.
    geometry.instanceCount = 0;
    const material = new ShaderMaterial({
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      side: DoubleSide,
      uniforms: { travel: this.#travel, intensity: this.#intensity, pixelAngle: this.#pixelAngle },
      vertexShader: /* glsl */ `
        attribute vec4 particle;
        uniform float travel;
        uniform float intensity;
        uniform float pixelAngle;
        varying vec2 local;
        varying vec3 energy;
        void main() {
          float speed = 0.65 + 0.75 * particle.w;
          float life = fract(particle.z + travel * speed);
          float head = 360.0 * life - 344.0;
          float along = 0.5 + 0.5 * position.y;
          float tail = (4.0 + 110.0 * intensity * intensity) * speed;
          vec2 side = normalize(vec2(-particle.y, particle.x));
          float width = (0.22 + 0.52 * particle.w) * (0.4 + 0.6 * along);
          float z = head - tail * (1.0 - along);
          // A subpixel core breaks into dots as it moves diagonally. Spread
          // its energy over a wider footprint at the far end of the trail.
          float extent = max(width, -z * pixelAngle * 3.5);
          vec3 p = vec3(particle.xy + side * extent * position.x, z);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          local = vec2(position.x, along);
          float fade = smoothstep(0.0, 0.26, life) * (1.0 - smoothstep(0.82, 1.0, life));
          vec3 tint = mix(vec3(0.36, 0.56, 1.0), vec3(1.0, 0.84, 0.64), particle.z * particle.z);
          energy = tint * intensity * fade * (0.09 + 1.25 * pow(particle.w, 6.0)) * width / extent;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 local;
        varying vec3 energy;
        void main() {
          float x2 = local.x * local.x;
          float profile = exp(-14.0 * x2) + 0.12 * exp(-3.0 * x2);
          float trail = local.y * local.y * (1.0 - smoothstep(0.84, 1.0, local.y));
          gl_FragColor = vec4(energy * profile * trail, 1.0);
        }
      `,
    });
    material.forceSinglePass = true;
    this.object = new Mesh(geometry, material);
    this.object.frustumCulled = false;
  }

  update(input: {
    stretch: number;
    supercruiseLevel: number;
    direction: Vec3 | null | undefined;
    dt: number;
    pixelAngle: number;
  }): void {
    const intensity = Math.max(input.stretch, (input.supercruiseLevel - 0.35) * 0.4);
    if (intensity <= 0.002 || !input.direction) {
      this.object.geometry.instanceCount = 0;
      return;
    }
    this.object.geometry.instanceCount = STREAKS;
    this.object.quaternion.setFromUnitVectors(FORWARD, this.#direction.fromArray(input.direction).normalize());
    // Integrate speed so a change in throttle never jumps particles ahead or reverses them.
    this.#travel.value += input.dt * (0.15 + 1.8 * intensity);
    this.#intensity.value = intensity;
    this.#pixelAngle.value = input.pixelAngle;
  }
}
