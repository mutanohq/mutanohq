import {
  type Camera,
  CubeCamera,
  HalfFloatType,
  Matrix3,
  type PerspectiveCamera,
  type Scene,
  ShaderMaterial,
  WebGLCubeRenderTarget,
  type WebGLRenderer,
} from "three";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

import type { BlackHole } from "../universe/bodies.ts";
import type { Vec3 } from "../universe/position.ts";
import { BLACKBODY, NOISE } from "./glsl.ts";

function normalized(vector: Vec3): Vec3 {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  return length === 0 ? [0, 1, 0] : [vector[0] / length, vector[1] / length, vector[2] / length];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

// Inside this many Schwarzschild radii the light paths are integrated; outside, the weak-field deflection
// 2Rs/b stands in, off by about 2.9/b² radians, which is under 0.02 degrees past the march sphere.
const MARCH_RADIUS = 120;
// Enough for a ray to fall in from the march sphere, wind round the photon sphere, and climb back out.
const MAX_STEPS = 220;
// Balanced Doppler contrast so both halves of the horizontal ring and both lensed arches shine like Gargantua.
const DISK_EXPOSURE = 0.85;
const DISK_BEAMING = 1.45;
const SKY_RESOLUTION = 1024;
// The pass starts fading in once lensing or the disk spans this many pixels, eliminating abrupt pop-in.
const ACTIVE_PIXELS = 0.4;
const FULL_LENS_PIXELS = 3.5;

const fragmentShader = /* glsl */ `
  ${NOISE}
  ${BLACKBODY}
  uniform sampler2D tDiffuse;
  uniform samplerCube tSky;
  uniform mat3 viewToWorld;
  uniform mat3 worldToView;
  uniform vec2 tanHalf;
  // From the camera to the hole, in Schwarzschild radii, in world axes.
  uniform vec3 hole;
  uniform float hasDisk;
  uniform vec3 diskNormal;
  uniform vec3 diskBasis1;
  uniform vec3 diskBasis2;
  uniform vec2 diskEdges;
  uniform float diskTemperature;
  uniform float diskVisibility;
  uniform float clock;
  // How much bluer and brighter the light reaching a camera held still in the well is: 1/sqrt(1 - Rs/r).
  uniform float observerBoost;
  // Proximity dread factor in [0, 1] driving optical edge distortion and oppressive vignette.
  uniform float dread;
  // Backlit volumetric cosmic fog veil during black-hole reveal and ambient outer mist.
  uniform float revealFog;
  uniform float revealClear;
  uniform float ambientMist;
  // Smooth blend from raw rendered frame to lensed output as the hole grows on screen.
  uniform float lensStrength;
  varying vec2 vUv;

  const float MARCH_RADIUS = ${MARCH_RADIUS.toFixed(1)};
  const float DISK_EXPOSURE = ${DISK_EXPOSURE.toFixed(3)};
  const float DISK_BEAMING = ${DISK_BEAMING.toFixed(3)};

  // Bends a straight ray from position x (relative to the hole) along unit direction d by the weak-field
  // deflection it collects from x out to infinity.
  vec3 outerLeg(vec3 x, vec3 d) {
    float s = -dot(x, d);
    vec3 towardHole = -x - d * s;
    float b = length(towardHole);
    if (b < 1e-6) return d;
    float angle = (1.0 + s / sqrt(s * s + b * b)) / b;
    return normalize(d * cos(angle) + (towardHole / b) * sin(angle));
  }

  // h is the ray's angular momentum per unit energy, traced backward from the camera.
  vec4 diskSample(vec3 c, vec3 h, int crossings) {
    float r = length(c);
    if (r < diskEdges.x * 0.94 || r > diskEdges.y) return vec4(0.0);
    float rSafe = max(r, diskEdges.x * 0.95);
    float omega = sqrt(0.5 / (rSafe * rSafe * rSafe));
    // Mass-independent Keplerian flow so stellar and supermassive rings visibly swirl alike.
    float visualOmega = 1.65 * pow(diskEdges.x / rSafe, 1.25);
    float angle = atan(dot(c, diskBasis2), dot(c, diskBasis1));
    float swirl1 = angle - visualOmega * clock + 3.2 * log(rSafe);
    float swirl2 = angle - (visualOmega * 0.55) * clock + 1.8 * log(rSafe);

    vec3 q1 = vec3(cos(swirl1) * 2.4, sin(swirl1) * 2.4, r * 3.8);
    vec3 q2 = vec3(cos(swirl2) * 4.2, sin(swirl2) * 4.2, r * 8.0);
    float gas = fbm(q1, 4);
    float fine = fbm(q2, 3);

    float gRaw = sqrt(max(1.0 - 1.5 / rSafe, 0.08)) / max(1.0 + omega * dot(h, diskNormal), 0.38);
    float g = clamp(gRaw * mix(1.0, min(observerBoost, 1.35), 0.45), 0.65, 1.42);

    // Zone A: blazing fiery plasma core & streaked vertical arches (inner -> plasmaOuter).
    float plasmaOuter = min(diskEdges.y * 0.44, diskEdges.x * 2.35);
    float innerEnv = smoothstep(diskEdges.x * 0.96, diskEdges.x * 1.12, r) * (1.0 - smoothstep(plasmaOuter * 0.62, plasmaOuter * 1.12, r));
    float innerHot = exp(-max(r - diskEdges.x, 0.0) * 0.55);
    float strata = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(r * 3.8 + gas * 4.5), 1.6);
    float streak = smoothstep(0.18, 0.85, 0.55 * gas + 0.45 * fine) * strata;

    float heat = clamp(innerHot * 0.62 + streak * 0.55, 0.0, 1.0) * pow(g, 0.85);
    vec3 copper = vec3(0.72, 0.19, 0.04);
    vec3 amber = vec3(1.0, 0.56, 0.16);
    vec3 cream = vec3(1.0, 0.90, 0.70);
    vec3 tempTint = mix(vec3(1.0), blackbody(diskTemperature), 0.35);
    vec3 plasmaCol = mix(copper, amber, smoothstep(0.05, 0.68, heat));
    plasmaCol = mix(plasmaCol, cream, smoothstep(0.65, 1.0, heat)) * tempTint;

    float haloBoost = crossings > 0 ? 1.2 : 1.0;
    vec3 plasmaLight = plasmaCol * DISK_EXPOSURE * (0.42 + 1.45 * streak + 0.85 * innerHot) * pow(g, DISK_BEAMING) * haloBoost;
    float plasmaAlpha = clamp(innerEnv * (0.28 + 1.35 * streak + 0.45 * innerHot), 0.0, 0.95);

    // Zone B: cool dark-to-silver stormy cloud sheet spanning the outer disk.
    float outerEnv = smoothstep(plasmaOuter * 0.70, plasmaOuter * 1.02, r) * (1.0 - smoothstep(diskEdges.y * 0.52, diskEdges.y, r));
    float mistBands = smoothstep(0.24, 0.80, 0.60 * gas + 0.40 * fine);
    float warmProximity = 1.0 - smoothstep(plasmaOuter * 0.75, plasmaOuter * 1.45, r);
    vec3 coolMist = mix(vec3(0.04, 0.048, 0.062), vec3(0.22, 0.25, 0.29), mistBands);
    coolMist += vec3(0.55, 0.30, 0.11) * warmProximity * mistBands * 0.35;
    float outerAlpha = clamp(outerEnv * (0.18 + 0.62 * mistBands), 0.0, 0.76);

    float totalAlpha = clamp(plasmaAlpha + outerAlpha * (1.0 - plasmaAlpha), 0.0, 0.96) * diskVisibility;
    vec3 totalLight = (plasmaLight * plasmaAlpha + coolMist * outerAlpha * (1.0 - plasmaAlpha)) * diskVisibility;
    return vec4(totalLight, totalAlpha);
  }

  vec3 background(vec3 direction) {
    vec3 view = worldToView * direction;
    vec3 sky = textureCube(tSky, direction).rgb;
    if (view.z < -1e-4) {
      vec2 uv = (view.xy / -view.z) / tanHalf * 0.5 + 0.5;
      vec2 inside = smoothstep(vec2(0.0), vec2(0.03), uv) * smoothstep(vec2(0.0), vec2(0.03), 1.0 - uv);
      sky = mix(sky, texture2D(tDiffuse, uv).rgb, inside.x * inside.y);
    }
    // Starlight falling into the well arrives blueshifted, brighter as the fourth power of the shift; the
    // tint only hints at the colour change, which a true shift of each star's spectrum would overdo.
    float boost = min(pow(observerBoost, 4.0), 3.0);
    vec3 tint = mix(vec3(1.0), vec3(0.85, 0.95, 1.2), clamp((observerBoost - 1.0) * 2.0, 0.0, 1.0));
    return sky * boost * tint;
  }

  void main() {
    vec3 rayDir = normalize(viewToWorld * vec3((vUv * 2.0 - 1.0) * tanHalf, -1.0));
    vec3 d = rayDir;
    vec3 x = -hole;
    float distance = length(hole);
    float s = dot(hole, d);
    float b = length(cross(hole, d));
    vec4 disk = vec4(0.0);
    vec3 volGlow = vec3(0.0);
    bool captured = false;
    float minR = distance;
    int crossings = 0;

    bool enters = distance < MARCH_RADIUS || (s > 0.0 && b < MARCH_RADIUS);
    if (!enters) {
      d = outerLeg(x, d);
    } else {
      if (distance > MARCH_RADIUS) {
        vec3 entry = x + d * (s - sqrt(MARCH_RADIUS * MARCH_RADIUS - b * b));
        vec3 bent = outerLeg(x, d);
        vec3 remaining = outerLeg(entry, d);
        d = normalize(d + (bent - remaining));
        x = entry;
      }
      float r0 = length(x);
      if (distance < MARCH_RADIUS) {
        // The pixel's direction is measured by a camera held still in the well, whose radial rulers are
        // stretched; in the coordinates the march runs in, its radial component shrinks.
        vec3 rhat = x / r0;
        d = normalize(d - rhat * dot(d, rhat) * (1.0 - sqrt(1.0 - 1.0 / r0)));
      }
      vec3 c0 = cross(x, d);
      // Scaled so |v|^2 - |h|^2/r^3 = 1 all along the path, which makes |h| the ray's impact parameter.
      vec3 v = d * inversesqrt(1.0 - dot(c0, c0) / (r0 * r0 * r0));
      vec3 h = cross(x, v);
      float h2 = dot(h, h);
      minR = r0;
      for (int i = 0; i < ${MAX_STEPS}; i++) {
        float r = length(x);
        minR = min(minR, r);
        if (r < 1.0) { captured = true; break; }
        if (r > MARCH_RADIUS && dot(x, v) > 0.0) break;
        if (disk.a > 0.98) break;

        float vLen = max(length(v), 1e-4);
        float dt = clamp(0.05 * r / vLen, 0.005, 60.0);
        if (r < 5.0) {
          dt = min(dt, max(0.005, 0.032 * r / vLen));
        }
        float dPlane = dot(x, diskNormal);
        float absPlane = abs(dPlane);
        if (hasDisk > 0.5 && absPlane < 2.4 && r < diskEdges.y * 1.15) {
          dt = min(dt, max(0.012, 0.35 * max(absPlane, 0.12) / vLen));
        }

        vec3 a = -1.5 * h2 * x / pow(r, 5.0);
        vec3 next = x + v * dt + 0.5 * a * dt * dt;
        float rn = length(next);
        vec3 an = -1.5 * h2 * next / pow(max(rn, 0.5), 5.0);
        v += 0.5 * (a + an) * dt;

        if (hasDisk > 0.5) {
          float d1 = dot(next, diskNormal);
          if (dPlane * d1 < 0.0) {
            vec3 crossing = mix(x, next, dPlane / (dPlane - d1));
            vec4 emitted = diskSample(crossing, h, crossings);
            disk.rgb += (1.0 - disk.a) * emitted.rgb;
            disk.a += (1.0 - disk.a) * emitted.a;
            crossings += 1;
          }
          float plasmaOuter = min(diskEdges.y * 0.44, diskEdges.x * 2.35);
          if (r > diskEdges.x * 0.96 && r < plasmaOuter) {
            float H_plasma = 0.07 + 0.015 * r;
            if (absPlane < H_plasma * 2.5) {
              float radialEnv = smoothstep(diskEdges.x * 0.96, diskEdges.x * 1.12, r) * (1.0 - smoothstep(plasmaOuter * 0.62, plasmaOuter, r));
              float stepDist = min(length(next - x), 1.2);
              float haze = exp(-(absPlane * absPlane) / (H_plasma * H_plasma)) * radialEnv * stepDist * 0.018 * diskVisibility;
              volGlow += (1.0 - disk.a) * vec3(1.0, 0.58, 0.2) * haze;
            }
          }
          if (r > plasmaOuter * 0.80 && r < diskEdges.y) {
            float H_mist = 0.10 + 0.028 * r;
            if (absPlane < H_mist * 2.5) {
              float mistEnv = smoothstep(plasmaOuter * 0.80, plasmaOuter * 1.08, r) * (1.0 - smoothstep(diskEdges.y * 0.55, diskEdges.y, r));
              float stepDist = min(length(next - x), 1.5);
              float mist = exp(-(absPlane * absPlane) / (H_mist * H_mist)) * mistEnv * stepDist * 0.012 * diskVisibility;
              volGlow += (1.0 - disk.a) * vec3(0.11, 0.13, 0.16) * mist;
            }
          }
        }
        x = next;
      }
      // A ray still near the photon sphere when the steps run out would only have wound in further.
      if (length(x) < 3.0) captured = true;
      d = outerLeg(x, normalize(v));
    }

    vec3 behind = captured ? vec3(0.0) : background(d);
    if (!captured && enters) {
      // Needle-sharp golden photon sphere ring just outside r = 1.5 Rs contrasting against pure black.
      float ringGap = max(minR - 1.5, 0.0);
      float photon = exp(-pow(ringGap * 22.0, 2.0)) * (hasDisk > 0.5 ? 2.2 : 1.1);
      vec3 photonTint = hasDisk > 0.5 ? vec3(1.0, 0.84, 0.56) : vec3(0.75, 0.86, 1.0);
      behind += photonTint * photon;
    }
    vec3 finalColor = disk.rgb + volGlow + (1.0 - disk.a) * behind;
    if (dread > 0.001) {
      vec2 centered = vUv * 2.0 - 1.0;
      float edge = dot(centered, centered);
      float vignette = smoothstep(0.35, 1.55, edge);
      finalColor *= mix(1.0, 0.35, vignette * dread * 0.72);
      finalColor.r *= 1.0 + edge * dread * 0.08;
      finalColor.b *= 1.0 - edge * dread * 0.05;
    }

    if (revealFog > 0.002 || ambientMist > 0.002) {
      vec3 holeDir = distance > 1e-6 ? hole / distance : vec3(0.0, 0.0, -1.0);
      vec3 pCloud1 = rayDir * 2.6 + vec3(revealClear * 1.4 + clock * 0.07, -revealClear * 0.35 - clock * 0.04, clock * 0.03);
      vec3 pCloud2 = rayDir * 5.8 + vec3(revealClear * 2.3 + clock * 0.11, revealClear * 0.45, -clock * 0.05);
      float c1 = fbm(pCloud1, 4);
      float c2 = fbm(pCloud2, 3);
      float cloudTex = 0.62 * c1 + 0.38 * c2;
      float centerDist = acos(clamp(dot(rayDir, holeDir), -1.0, 1.0));
      float threshold = mix(0.18, 1.15, smoothstep(0.0, 1.0, revealClear)) - centerDist * 0.22 * smoothstep(0.15, 0.85, revealClear);
      float veilMask = smoothstep(threshold - 0.16, threshold + 0.26, cloudTex);
      float cloudCover = clamp(revealFog * veilMask * 0.97 + ambientMist * smoothstep(0.42, 0.82, cloudTex) * 0.35, 0.0, 0.97);
      float luma = dot(finalColor, vec3(0.299, 0.587, 0.114));
      float edgeRim = smoothstep(0.05, 0.55, cloudCover) * (1.0 - smoothstep(0.55, 0.96, cloudCover));
      vec3 darkCloud = vec3(0.005, 0.006, 0.009);
      vec3 silverSmoke = vec3(0.18, 0.21, 0.25) * edgeRim * (0.25 + 0.75 * smoothstep(0.0, 1.2, luma));
      vec3 amberBleed = (hasDisk > 0.5 ? vec3(0.95, 0.52, 0.18) : vec3(0.45, 0.62, 0.92)) * smoothstep(0.4, 2.2, luma) * edgeRim * 0.42;
      finalColor = finalColor * (1.0 - cloudCover) + (darkCloud + silverSmoke + amberBleed) * cloudCover;
    }

    vec3 raw = texture2D(tDiffuse, vUv).rgb;
    gl_FragColor = vec4(mix(raw, finalColor, lensStrength), 1.0);
  }
`;

// Bends the rendered image around the nearest black hole that is big enough on screen, and draws its
// accretion disk: light paths are traced through the hole's curved space, so the disk's far side rises over
// the shadow, and what lies behind is taken from the rendered frame or, off screen, from a sky cubemap.
export class BlackHoleLens {
  readonly pass: ShaderPass;
  readonly #cubeTarget: WebGLCubeRenderTarget;
  readonly #cubeCamera: CubeCamera;
  readonly #viewToWorld = new Matrix3();
  readonly #worldToView = new Matrix3();
  #skyReady = false;
  #skyFace = 0;

  constructor(near: number, far: number) {
    this.#cubeTarget = new WebGLCubeRenderTarget(SKY_RESOLUTION, { type: HalfFloatType });
    this.#cubeCamera = new CubeCamera(near, far, this.#cubeTarget);
    const material = new ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tSky: { value: this.#cubeTarget.texture },
        viewToWorld: { value: this.#viewToWorld },
        worldToView: { value: this.#worldToView },
        tanHalf: { value: [1, 1] },
        hole: { value: [0, 0, -1e9] },
        hasDisk: { value: 0 },
        diskNormal: { value: [0, 1, 0] },
        diskBasis1: { value: [1, 0, 0] },
        diskBasis2: { value: [0, 0, 1] },
        diskEdges: { value: [2.6, 22] },
        diskTemperature: { value: 5800 },
        diskVisibility: { value: 1 },
        clock: { value: 0 },
        observerBoost: { value: 1 },
        dread: { value: 0 },
        revealFog: { value: 0 },
        revealClear: { value: 0 },
        ambientMist: { value: 0 },
        lensStrength: { value: 1 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader,
    });
    this.pass = new ShaderPass(material);
    this.pass.enabled = false;
  }

  // Picks the hole to draw for this frame and prepares the pass, or turns it off when none is big enough.
  // `pixelAngle` is the angle one pixel spans, in radians.
  update(options: {
    readonly renderer: WebGLRenderer;
    readonly scene: Scene;
    readonly camera: PerspectiveCamera;
    readonly holes: readonly { readonly hole: BlackHole; readonly offset: Vec3 }[];
    readonly pixelAngle: number;
    readonly clock: number;
    readonly dread: number;
    readonly revealFog?: number;
    readonly revealClear?: number;
    readonly ambientMist?: number;
  }): BlackHole | null {
    const { renderer, scene, camera, holes, pixelAngle, clock } = options;
    let chosen: { readonly hole: BlackHole; readonly offset: Vec3 } | null = null;
    let largest = ACTIVE_PIXELS * pixelAngle;
    for (const entry of holes) {
      const distance = Math.hypot(...entry.offset) / entry.hole.radius;
      const einstein = Math.sqrt(2 / distance);
      const disk = (entry.hole.disk?.outer ?? 0) / distance;
      const size = Math.max(einstein, disk);
      if (size > largest) {
        largest = size;
        chosen = entry;
      }
    }
    this.pass.enabled = chosen !== null;
    if (!chosen) {
      this.#skyReady = false;
      return null;
    }
    const { hole, offset } = chosen;
    const uniforms = this.pass.material.uniforms;
    uniforms["hole"]!.value = offset.map((value) => value / hole.radius);
    uniforms["hasDisk"]!.value = hole.disk ? 1 : 0;
    if (hole.disk) {
      const n = normalized(hole.disk.normal);
      const ref: Vec3 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const e1 = normalized(cross(n, ref));
      const e2 = normalized(cross(n, e1));
      uniforms["diskNormal"]!.value = n;
      uniforms["diskBasis1"]!.value = e1;
      uniforms["diskBasis2"]!.value = e2;
      uniforms["diskEdges"]!.value = [hole.disk.inner, hole.disk.outer];
      uniforms["diskTemperature"]!.value = hole.disk.temperature;
      const diskPixels = hole.disk.outer / (Math.hypot(...offset) / hole.radius) / pixelAngle;
      uniforms["diskVisibility"]!.value = Math.min(1, Math.max(0, (diskPixels - 1) / 3));
    }
    const radii = Math.hypot(...offset) / hole.radius;
    const maxPixels = largest / pixelAngle;
    const strength = Math.min(1, Math.max(0, (maxPixels - ACTIVE_PIXELS) / (FULL_LENS_PIXELS - ACTIVE_PIXELS)));
    uniforms["observerBoost"]!.value = radii < MARCH_RADIUS ? 1 / Math.sqrt(1 - 1 / Math.max(radii, 1.01)) : 1;
    uniforms["dread"]!.value = options.dread;
    uniforms["revealFog"]!.value = options.revealFog ?? 0;
    uniforms["revealClear"]!.value = options.revealClear ?? 0;
    uniforms["ambientMist"]!.value = options.ambientMist ?? 0;
    uniforms["lensStrength"]!.value = strength;
    uniforms["clock"]!.value = clock;
    const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
    uniforms["tanHalf"]!.value = [tanHalf * camera.aspect, tanHalf];
    camera.updateMatrixWorld();
    this.#viewToWorld.setFromMatrix4(camera.matrixWorld);
    this.#worldToView.copy(this.#viewToWorld).transpose();
    this.#updateSky(renderer, scene);
    return hole;
  }

  // Renders the whole sky when the pass turns on, then one face a frame: the sky barely moves between frames,
  // and six scene renders a frame would cost more than the lens itself.
  #updateSky(renderer: WebGLRenderer, scene: Scene): void {
    if (!this.#skyReady) {
      this.#cubeCamera.update(renderer, scene);
      this.#skyReady = true;
      return;
    }
    const target = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const level = renderer.getActiveMipmapLevel();
    renderer.setRenderTarget(this.#cubeTarget, this.#skyFace);
    renderer.render(scene, this.#cubeCamera.children[this.#skyFace] as Camera);
    renderer.setRenderTarget(target, face, level);
    this.#skyFace = (this.#skyFace + 1) % 6;
  }

  // How much of a hole's point of light to keep: it gives way to the drawn disk as the disk resolves.
  static pointShare(hole: BlackHole, distance: number, pixelAngle: number): number {
    if (!hole.disk) {
      return 1;
    }
    const diskPixels = (hole.disk.outer * hole.radius) / distance / pixelAngle;
    return 1 - Math.min(1, Math.max(0, (diskPixels - 1) / 3));
  }
}
