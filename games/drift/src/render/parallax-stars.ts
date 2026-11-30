import { AdditiveBlending, BufferAttribute, BufferGeometry, Group, LineSegments, Points, ShaderMaterial } from "three";

import type { Vec3 } from "../universe/position.ts";
import { createRandom } from "../universe/random.ts";
import { LOG_DEPTH_FRAGMENT, LOG_DEPTH_FRAGMENT_PARS, LOG_DEPTH_VERTEX, LOG_DEPTH_VERTEX_PARS } from "./glsl.ts";

interface ShellSpec {
  readonly count: number;
  readonly box: number;
  readonly speedScale: number;
  readonly energyScale: number;
}

const SHELLS: readonly ShellSpec[] = [
  { count: 240, box: 280, speedScale: 0.24, energyScale: 0.62 },
  { count: 460, box: 520, speedScale: 0.085, energyScale: 0.42 },
  { count: 500, box: 900, speedScale: 0.024, energyScale: 0.26 },
];

const TOTAL_STARS = SHELLS.reduce((sum, s) => sum + s.count, 0);

const PALETTE: readonly Vec3[] = [
  [0.72, 0.85, 1.0],
  [0.95, 0.96, 1.0],
  [1.0, 0.91, 0.76],
  [1.0, 0.78, 0.56],
  [0.64, 0.78, 1.0],
];

function wrap(value: number, box: number): number {
  const half = box * 0.5;
  return ((((value + half) % box) + box) % box) - half;
}

export interface ParallaxInput {
  readonly velocity: Vec3;
  readonly boostLevel: number;
  readonly pulseLevel: number;
  readonly supercruiseLevel: number;
  readonly warpStretch: number;
  readonly dt: number;
}

// Multi-depth wrapping shells of sharp HDR stars and faint velocity trails so drifting and warping feel spatial.
export class ParallaxStarfield {
  readonly object = new Group();
  readonly #coords = new Float32Array(TOTAL_STARS * 3);
  readonly #shellIndex = new Uint8Array(TOTAL_STARS);
  readonly #baseEnergy = new Float32Array(TOTAL_STARS);
  readonly #pointPos = new Float32Array(TOTAL_STARS * 3);
  readonly #pointEnergy = new Float32Array(TOTAL_STARS);
  readonly #linePos = new Float32Array(TOTAL_STARS * 6);
  readonly #lineAlpha = new Float32Array(TOTAL_STARS * 2);
  readonly #pointGeo = new BufferGeometry();
  readonly #lineGeo = new BufferGeometry();
  readonly #pointMat: ShaderMaterial;
  readonly #lineMat: ShaderMaterial;

  constructor(seed: number) {
    const rand = createRandom(seed ^ 0x91e5);
    const pointColors = new Float32Array(TOTAL_STARS * 3);
    const lineColors = new Float32Array(TOTAL_STARS * 6);

    let cursor = 0;
    for (let s = 0; s < SHELLS.length; s++) {
      const shell = SHELLS[s]!;
      for (let i = 0; i < shell.count; i++) {
        const idx = cursor++;
        this.#shellIndex[idx] = s;
        const x = (rand() - 0.5) * shell.box;
        const y = (rand() - 0.5) * shell.box;
        const z = (rand() - 0.5) * shell.box;
        this.#coords[idx * 3] = x;
        this.#coords[idx * 3 + 1] = y;
        this.#coords[idx * 3 + 2] = z;
        this.#pointPos[idx * 3] = x;
        this.#pointPos[idx * 3 + 1] = y;
        this.#pointPos[idx * 3 + 2] = z;

        const r = Math.hypot(x, y, z) / (shell.box * 0.5);
        const edge = 1 - Math.min(1, Math.max(0, (r - 0.65) / (0.96 - 0.65)));
        const energy = shell.energyScale * (0.35 + 1.45 * rand() ** 3.2);
        this.#baseEnergy[idx] = energy;
        this.#pointEnergy[idx] = energy * edge * edge * (3 - 2 * edge);

        const tint = PALETTE[Math.floor(rand() * PALETTE.length)]!;
        pointColors[idx * 3] = tint[0];
        pointColors[idx * 3 + 1] = tint[1];
        pointColors[idx * 3 + 2] = tint[2];

        const li = idx * 6;
        lineColors[li] = tint[0];
        lineColors[li + 1] = tint[1];
        lineColors[li + 2] = tint[2];
        lineColors[li + 3] = tint[0];
        lineColors[li + 4] = tint[1];
        lineColors[li + 5] = tint[2];
      }
    }

    this.#pointGeo.setAttribute("position", new BufferAttribute(this.#pointPos, 3));
    this.#pointGeo.setAttribute("color", new BufferAttribute(pointColors, 3));
    this.#pointGeo.setAttribute("energy", new BufferAttribute(this.#pointEnergy, 1));

    this.#pointMat = new ShaderMaterial({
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
        void main() {
          float len = length(position);
          float nearFade = smoothstep(4.0, 14.0, len);
          vec3 farPos = len > 1e-4 ? (position / len) * 1e22 : vec3(0.0, 0.0, -1e22);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(farPos, 1.0);
          ${LOG_DEPTH_VERTEX}
          vColor = color;
          vPeak = clamp(energy * nearFade * 1.4, 0.0, 2.2);
          vSigma = 0.52 * pixelRatio;
          vSize = ceil(4.0 * vSigma + 1.0);
          gl_PointSize = energy * nearFade <= 0.002 ? 0.0 : vSize;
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
          float r2 = dot(p, p);
          float core = vPeak * exp(-r2 / (2.0 * vSigma * vSigma));
          gl_FragColor = vec4(vColor * core, 1.0);
          ${LOG_DEPTH_FRAGMENT}
        }
      `,
    });

    this.#lineGeo.setAttribute("position", new BufferAttribute(this.#linePos, 3));
    this.#lineGeo.setAttribute("color", new BufferAttribute(lineColors, 3));
    this.#lineGeo.setAttribute("alpha", new BufferAttribute(this.#lineAlpha, 1));
    this.#lineMat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        ${LOG_DEPTH_VERTEX_PARS}
        attribute vec3 color;
        attribute float alpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float len = length(position);
          float nearFade = smoothstep(4.0, 14.0, len);
          vec3 farPos = len > 1e-4 ? (position / len) * 1e22 : vec3(0.0, 0.0, -1e22);
          vColor = color;
          vAlpha = alpha * nearFade;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(farPos, 1.0);
          ${LOG_DEPTH_VERTEX}
        }
      `,
      fragmentShader: /* glsl */ `
        ${LOG_DEPTH_FRAGMENT_PARS}
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          gl_FragColor = vec4(vColor * vAlpha, 1.0);
          ${LOG_DEPTH_FRAGMENT}
        }
      `,
    });

    const pts = new Points(this.#pointGeo, this.#pointMat);
    pts.frustumCulled = false;
    const lines = new LineSegments(this.#lineGeo, this.#lineMat);
    lines.frustumCulled = false;
    lines.visible = false;
    this.object.add(pts, lines);
  }

  setPixelRatio(ratio: number): void {
    this.#pointMat.uniforms["pixelRatio"]!.value = ratio;
  }

  update(input: ParallaxInput): void {
    const speed = Math.hypot(input.velocity[0], input.velocity[1], input.velocity[2]);
    const linesObj = this.object.children[1]!;
    if (speed < 1 && input.warpStretch <= 0.005) {
      linesObj.visible = false;
      return;
    }
    const dx = speed > 0 ? input.velocity[0] / speed : 0;
    const dy = speed > 0 ? input.velocity[1] / speed : 0;
    const dz = speed > 0 ? input.velocity[2] / speed : -1;

    const baseLog = speed > 1 ? Math.log10(1 + speed / 150) * 18 : 0;
    const driveDrive = 1 + input.boostLevel * 0.45 + input.pulseLevel * 1.45 + input.supercruiseLevel * 2.2;
    const visualSpeed = Math.min(480, baseLog * driveDrive) + input.warpStretch * 560;
    const streakStrength = Math.min(
      1,
      Math.max(0, visualSpeed / 420) * 0.65 + input.pulseLevel * 0.25 + input.warpStretch * 0.7,
    );
    const showLines = streakStrength > 0.08;
    linesObj.visible = showLines;

    const stepDt = input.dt * visualSpeed;
    for (let i = 0; i < TOTAL_STARS; i++) {
      const shell = SHELLS[this.#shellIndex[i]!]!;
      const step = stepDt * shell.speedScale;
      const ci = i * 3;
      const x = wrap(this.#coords[ci]! - dx * step, shell.box);
      const y = wrap(this.#coords[ci + 1]! - dy * step, shell.box);
      const z = wrap(this.#coords[ci + 2]! - dz * step, shell.box);
      this.#coords[ci] = x;
      this.#coords[ci + 1] = y;
      this.#coords[ci + 2] = z;

      const rNorm = Math.hypot(x, y, z) / (shell.box * 0.5);
      const u = Math.min(1, Math.max(0, (0.96 - rNorm) / (0.96 - 0.65)));
      const fade = u * u * (3 - 2 * u);
      const e = this.#baseEnergy[i]! * fade;

      this.#pointPos[ci] = x;
      this.#pointPos[ci + 1] = y;
      this.#pointPos[ci + 2] = z;
      this.#pointEnergy[i] = e;

      if (showLines) {
        const streakLen = (1.6 + 18 * streakStrength) * shell.speedScale * 4.2;
        const li = i * 6;
        this.#linePos[li] = x;
        this.#linePos[li + 1] = y;
        this.#linePos[li + 2] = z;
        this.#linePos[li + 3] = x - dx * streakLen;
        this.#linePos[li + 4] = y - dy * streakLen;
        this.#linePos[li + 5] = z - dz * streakLen;
        this.#lineAlpha[i * 2] = Math.min(0.42, e * 0.55 * streakStrength);
        this.#lineAlpha[i * 2 + 1] = 0;
      }
    }
    (this.#pointGeo.getAttribute("position") as BufferAttribute).needsUpdate = true;
    (this.#pointGeo.getAttribute("energy") as BufferAttribute).needsUpdate = true;
    if (showLines) {
      (this.#lineGeo.getAttribute("position") as BufferAttribute).needsUpdate = true;
      (this.#lineGeo.getAttribute("alpha") as BufferAttribute).needsUpdate = true;
    }
  }
}
