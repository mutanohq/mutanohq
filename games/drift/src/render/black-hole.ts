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
import { BLACKBODY } from "./glsl.ts";
import { turbulence, TURBULENCE } from "./turbulence.ts";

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
const MAX_STEPS = 176;
// Balanced Doppler contrast so both halves of the horizontal ring and both lensed arches shine like Gargantua.
const DISK_EXPOSURE = 4.6;
const DISK_BEAMING = 2.25;
const SKY_RESOLUTION = 1024;
// The pass starts fading in once lensing or the disk spans this many pixels, eliminating abrupt pop-in.
const ACTIVE_PIXELS = 0.4;
const FULL_LENS_PIXELS = 3.5;

const fragmentShader = /* glsl */ `
  ${TURBULENCE}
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
  // Advect two overlapping patches. Reset each one while its weight is zero
  // so differential rotation cannot wind the texture into lines over time.
  vec3 stream(vec3 c, float age) {
    float r = max(length(c), diskEdges.x);
    float angle = atan(dot(c, diskBasis2), dot(c, diskBasis1))
      - age * 0.38 * pow(diskEdges.x / r, 1.5);
    return vec3(cos(angle), sin(angle), r);
  }

  vec3 gasAt(vec3 flow) {
    float billow = cloudsAt(flow * vec3(6.0, 6.0, 1.8));
    vec3 eddies = flow * vec3(24.0, 24.0, 5.8);
    float gas = cloudsAt(eddies + 2.4 * billow);
    float fine = cloudsAt(eddies * 3.6 + 3.5 * gas);
    return vec3(billow, gas, fine);
  }

  float sheetHeight(vec3 p) {
    float r = length(p);
    float edge = 1.0 - smoothstep(diskEdges.x, diskEdges.x * 2.4, r);
    if (edge <= 0.0) return 0.0;
    vec2 q = vec2(dot(p, diskBasis1), dot(p, diskBasis2));
    float angle = -0.29 * clock;
    q = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * q;
    return edge * (field(vec3(q * 1.8, clock * 0.19)) - 0.5) * 0.078;
  }

  vec4 diskSample(vec3 c, vec3 h, int crossings) {
    float r = length(c);
    if (r < diskEdges.x * 0.94 || r > diskEdges.y) return vec4(0.0);
    float rSafe = max(r, diskEdges.x * 0.95);
    float omega = sqrt(0.5 / (rSafe * rSafe * rSafe));
    // Mass-independent Keplerian flow so stellar and supermassive rings visibly swirl alike.
    float cycle = fract(clock / 7.0);
    vec3 a = gasAt(stream(c, (cycle - 0.5) * 7.0));
    vec3 b = gasAt(stream(c, (fract(cycle + 0.5) - 0.5) * 7.0));
    vec3 textureGas = mix(a, b, smoothstep(0.0, 0.5, abs(cycle - 0.5)));
    float billow = textureGas.x;
    float gas = textureGas.y;
    float fine = textureGas.z;
    float density = 0.46 * billow + 0.34 * gas + 0.2 * fine;

    float gRaw = sqrt(max(1.0 - 1.5 / rSafe, 0.08)) / max(1.0 + omega * dot(h, diskNormal), 0.38);
    float g = clamp(gRaw * mix(1.0, min(observerBoost, 1.35), 0.45), 0.65, 1.42);

    // Zone A: blazing fiery plasma core & streaked vertical arches (inner -> plasmaOuter).
    float plasmaOuter = diskEdges.x * 1.65;
    float ridge = r + (billow - 0.5) * 0.95 + (gas - 0.5) * 0.38;
    float innerEnv = smoothstep(diskEdges.x * 0.94, diskEdges.x, r)
      * smoothstep(diskEdges.x * 0.94, diskEdges.x * 1.08, ridge)
      * (1.0 - smoothstep(diskEdges.x * 1.12, plasmaOuter, ridge));
    float innerHot = exp(-max(ridge - diskEdges.x, 0.0) * 1.75);
    float streak = smoothstep(0.31, 0.69, density) * (0.5 + fine);
    float heat = clamp(innerHot * 0.65 + streak * 0.7, 0.0, 1.0) * pow(g, 0.65);
    vec3 copper = vec3(0.82, 0.12, 0.05);
    vec3 amber = vec3(1.0, 0.42, 0.21);
    vec3 cream = vec3(1.0, 0.92, 0.76);
    vec3 tempTint = mix(vec3(1.0), blackbody(diskTemperature), 0.35);
    vec3 plasmaCol = mix(copper, amber, smoothstep(0.05, 0.68, heat));
    plasmaCol = mix(plasmaCol, cream, smoothstep(0.65, 1.0, heat)) * tempTint;

    float haloBoost = crossings > 0 ? 1.65 : 1.0;
    vec3 plasmaLight = plasmaCol * DISK_EXPOSURE * (0.05 + 3.2 * streak * streak + 0.48 * innerHot) * pow(g, DISK_BEAMING) * haloBoost;
    float plasmaAlpha = clamp(innerEnv * (0.1 + 1.12 * streak + 0.21 * innerHot), 0.0, 0.95);

    // Zone B: cool dark-to-silver stormy cloud sheet spanning the outer disk.
    float outerEnv = smoothstep(plasmaOuter * 0.70, plasmaOuter * 1.02, r) * (1.0 - smoothstep(diskEdges.y * 0.52, diskEdges.y, r));
    float mistBands = smoothstep(0.29, 0.7, density);
    float warmProximity = 1.0 - smoothstep(plasmaOuter * 0.75, plasmaOuter * 1.45, r);
    vec3 coolMist = mix(vec3(0.001, 0.0015, 0.003), vec3(0.031, 0.052, 0.081), mistBands);
    coolMist += vec3(0.23, 0.11, 0.065) * warmProximity * mistBands * mistBands;
    float outerAlpha = outerEnv * (0.18 + 0.6 * mistBands);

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

  // Extinction accumulates through the approaching dust. Bright plasma can
  // break through the thinner parts before the foreground clears.
  vec3 shroud(vec3 light, vec3 ray, float glow) {
    if (revealFog <= 0.0 && ambientMist <= 0.0) return light;
    vec3 drift = vec3(clock * 0.069, 0.0, -clock * 0.087);
    vec3 p = ray * (3.8 + 1.2 * revealClear) + drift;
    float billow = cloudsAt(p);
    float wisp = cloudsAt(p * 3.4 + billow * 2.7 + drift);
    float curls = cloudsAt(p * 9.0 + wisp * 3.5);
    float density = smoothstep(0.16, 0.82, 0.48 * billow + 0.36 * wisp + 0.16 * curls);
    float veil = smoothstep(0.19, 0.76, density);
    // Stagger the closing and reopening of gaps without a second, uniform
    // fade over the whole sky. Thin strands transmit the disk first.
    float gap = 1.0 - revealFog;
    float through = gap / (gap + revealFog * mix(0.28, 1.85, veil));
    float ambient = exp(-(0.18 + 2.4 * veil) * 1.25 * ambientMist);
    float cloud = through * through;
    float transmission = ambient * cloud;
    float scatter = 4.0 * transmission * (1.0 - transmission);
    // Unlit dust gathers gradually. Only disk light should flare in thin fog.
    float lit = (1.0 - ambient) * cloud + (1.0 - cloud) * revealClear * revealFog;
    vec3 smoke = vec3(0.028, 0.044, 0.069) * (0.35 + density) * (4.0 * transmission * lit);
    vec3 forward = mix(vec3(0.17, 0.23, 0.31), vec3(0.95, 0.61, 0.34), glow);
    float backlight = revealFog * (0.012 + 0.084 * wisp) * density;
    float dust = (1.0 - ambient) * cloud + (1.0 - cloud) * revealFog;
    return light * transmission + smoke + forward * glow * (scatter * (0.25 + wisp) + backlight)
      + vec3(0.036, 0.057, 0.089) * density * (0.2 + wisp) * dust;
  }

  void main() {
    vec3 rayDir = normalize(viewToWorld * vec3((vUv * 2.0 - 1.0) * tanHalf, -1.0));
    vec3 raw = texture2D(tDiffuse, vUv).rgb;
    if (lensStrength <= 0.0) {
      gl_FragColor = vec4(shroud(raw, rayDir, 0.0), 1.0);
      return;
    }
    vec3 d = rayDir;
    vec3 x = -hole;
    float distance = length(hole);
    float s = dot(hole, d);
    float b = length(cross(hole, d));
    vec4 disk = vec4(0.0);
    vec3 volGlow = vec3(0.0);
    bool captured = false;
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
      float dPlane = dot(x, diskNormal) - hasDisk * sheetHeight(x);
      for (int i = 0; i < ${MAX_STEPS}; i++) {
        float r = length(x);
        if (r < 1.0) { captured = true; break; }
        if (r > MARCH_RADIUS && dot(x, v) > 0.0) break;
        if (disk.a > 0.98) break;

        float vLen = max(length(v), 1e-4);
        float dt = 0.115 * r / vLen;
        if (r < 5.0) {
          dt = 0.038 * r / vLen;
        }
        float absPlane = abs(dPlane);
        // Interpolate crossings below. Shrinking steps along a grazing ray exhausts the march
        // before it reaches the far side of the disk, cutting both arches off at the equator.
        if (r < 12.0) dt = min(dt, 0.065 * r / vLen);

        vec3 a = -1.5 * h2 * x / pow(r, 5.0);
        vec3 next = x + v * dt + 0.5 * a * dt * dt;
        float rn = length(next);
        vec3 an = -1.5 * h2 * next / pow(max(rn, 0.5), 5.0);
        v += 0.5 * (a + an) * dt;

        if (hasDisk > 0.5) {
          float d1 = dot(next, diskNormal) - sheetHeight(next);
          if (dPlane * d1 < 0.0) {
            vec3 crossing = mix(x, next, dPlane / (dPlane - d1));
            vec4 emitted = diskSample(crossing, h, crossings);
            disk.rgb += (1.0 - disk.a) * emitted.rgb;
            disk.a += (1.0 - disk.a) * emitted.a;
            crossings += 1;
          }
          dPlane = d1;
          float plasmaOuter = diskEdges.x * 1.65;
          if (r > diskEdges.x * 0.96 && r < plasmaOuter) {
            float H_plasma = 0.055 + 0.018 * r;
            if (absPlane < H_plasma * 2.5) {
              float radialEnv = smoothstep(diskEdges.x * 0.96, diskEdges.x * 1.06, r) * (1.0 - smoothstep(diskEdges.x * 1.12, plasmaOuter, r));
              float stepDist = min(length(next - x), 1.2);
              float haze = exp(-(absPlane * absPlane) / (H_plasma * H_plasma)) * radialEnv * stepDist * 0.25 * diskVisibility;
              volGlow += (1.0 - disk.a) * vec3(1.0, 0.58, 0.2) * haze;
            }
          }
          if (r > plasmaOuter * 0.80 && r < diskEdges.y) {
            float H_mist = 0.08 + 0.023 * r;
            if (absPlane < H_mist * 2.5) {
              float mistEnv = smoothstep(plasmaOuter * 0.80, plasmaOuter * 1.08, r) * (1.0 - smoothstep(diskEdges.y * 0.55, diskEdges.y, r));
              float stepDist = min(length(next - x), 1.5);
              vec3 p = vec3(dot(x, diskBasis1), dot(x, diskBasis2), dot(x, diskNormal) * 2.5);
              float turn = clock * 0.045;
              p.xy = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * p.xy;
              float vapor = cloudsAt(p * 6.0);
              float cloud = smoothstep(0.26, 0.76, cloudsAt(p * 18.0 + vapor * 3.0));
              float mist = exp(-dPlane * dPlane / (H_mist * H_mist)) * mistEnv * stepDist * cloud * diskVisibility;
              vec3 lit = mix(vec3(0.035, 0.055, 0.09), vec3(0.52, 0.3, 0.15), min(1.0, exp(-1.25 * (r - plasmaOuter))));
              volGlow += (1.0 - disk.a) * lit * mist * (0.16 + 0.48 * vapor);
              disk.a += (1.0 - disk.a) * (1.0 - exp(-mist * 0.23));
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
    // The critical impact parameter is 3 sqrt(3) / 2. Filter the filament in pixel units,
    // independently of how many integration steps a particular ray needed.
    float ringGap = b * observerBoost - 2.598076;
    float pixel = max(fwidth(ringGap), 0.0001);
    if (s > 0.0 && enters) {
      float edge = abs(ringGap) / pixel;
      vec3 normal = normalize(cross(hole, rayDir) + vec3(1e-8));
      float approach = dot(normal, diskNormal);
      float emission = 0.012 + 1.65 * pow(cloudsAt(normal * 4.0 + clock * 0.1), 4.0)
        + 3.2 * pow(abs(approach), 7.0);
      float photon = (1.85 * exp(-edge * edge * 1.65) + 0.06 * exp(-edge * 0.18))
        * mix(0.14, emission * (1.0 + approach * 0.45), hasDisk) * (1.0 - smoothstep(0.15, 1.0, pixel));
      vec3 photonTint = hasDisk > 0.5 ? vec3(1.0, 0.53, 0.22) : vec3(0.75, 0.86, 1.0);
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

    float equator = exp(-abs(dot(rayDir, diskNormal)) * 21.0);
    float arc = exp(-abs(ringGap - 0.97) * 1.2) * max(0.0, s / distance);
    float glow = hasDisk * diskVisibility * lensStrength * min(1.0, 0.24 * equator + 0.9 * arc);
    float haze = cloudsAt(rayDir * 23.0 + clock * 0.14);
    float veil = smoothstep(0.31, 0.72, cloudsAt(rayDir * 8.0 + 1.9 * haze + clock * 0.064));
    float nearDisk = 1.0 - smoothstep(13.0, 32.0, distance);
    float halo = glow * nearDisk * (0.45 + 0.55 * veil);
    finalColor *= 1.0 - 0.84 * veil * nearDisk * hasDisk * diskVisibility;
    finalColor += vec3(0.52, 0.47, 0.43) * halo * halo * 0.38;
    gl_FragColor = vec4(shroud(mix(raw, finalColor, lensStrength), rayDir, glow), 1.0);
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
        turbulentField: { value: turbulence },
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
    // Transit can reach the dust before the target spans a pixel.
    const uniforms = this.pass.material.uniforms;
    uniforms["revealFog"]!.value = options.revealFog ?? 0;
    uniforms["revealClear"]!.value = options.revealClear ?? 0;
    uniforms["ambientMist"]!.value = options.ambientMist ?? 0;
    uniforms["clock"]!.value = clock;
    const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
    uniforms["tanHalf"]!.value = [tanHalf * camera.aspect, tanHalf];
    camera.updateMatrixWorld();
    this.#viewToWorld.setFromMatrix4(camera.matrixWorld);
    this.#worldToView.copy(this.#viewToWorld).transpose();
    this.pass.enabled = chosen !== null || (options.revealFog ?? 0) > 0;
    if (!chosen) {
      this.#skyReady = false;
      uniforms["lensStrength"]!.value = 0;
      return null;
    }
    const { hole, offset } = chosen;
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
    uniforms["lensStrength"]!.value = strength;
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
