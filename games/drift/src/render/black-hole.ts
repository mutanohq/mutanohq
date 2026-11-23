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
import { SPEED_OF_LIGHT } from "../universe/units.ts";
import { BLACKBODY, NOISE } from "./glsl.ts";

// Inside this many Schwarzschild radii the light paths are integrated; outside, the weak-field deflection
// 2Rs/b stands in, off by about 2.9/b² radians, which is under 0.02 degrees past the march sphere.
const MARCH_RADIUS = 100;
// Enough for a ray to fall in from the march sphere, wind round the photon sphere, and climb back out.
const MAX_STEPS = 200;
// The fastest the disk is drawn turning at its inner edge, in radians per second. A stellar black hole's
// disk really turns hundreds of times a second, which would only flicker.
const MAX_DISK_SPIN = 0.55;
// The disk's brightness at its hottest radius, before the Doppler beaming, and the power of the shift g the
// beaming goes as: g^3 for a line, g^4 integrated over the spectrum. Strong contrast highlights the searing
// approaching side against the ember receding side.
const DISK_EXPOSURE = 1.15;
const DISK_BEAMING = 4.2;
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
  uniform vec2 diskEdges;
  uniform float diskTemperature;
  uniform float diskVisibility;
  // The speed of light over the Schwarzschild radius: the disk's real angular speed scale, per second.
  uniform float spinScale;
  uniform float clock;
  // How much bluer and brighter the light reaching a camera held still in the well is: 1/sqrt(1 - Rs/r).
  uniform float observerBoost;
  // Proximity dread factor in [0, 1] driving optical edge distortion and oppressive vignette.
  uniform float dread;
  // Smooth blend from raw rendered frame to lensed output as the hole grows on screen.
  uniform float lensStrength;
  varying vec2 vUv;

  const float MARCH_RADIUS = ${MARCH_RADIUS.toFixed(1)};
  const float MAX_DISK_SPIN = ${MAX_DISK_SPIN.toFixed(3)};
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

  float diskProfile(float r) {
    // Temperature of a thin disk around its inner edge, scaled so its peak is 1.
    float x = r / diskEdges.x;
    float shape = pow(x, -0.75) * pow(max(1.0 - sqrt(1.0 / x), 0.0), 0.25);
    return shape / 0.4882;
  }

  // h is the ray's angular momentum per unit energy, traced backward from the camera.
  vec4 diskSample(vec3 c, vec3 h) {
    float r = length(c);
    if (r < diskEdges.x || r > diskEdges.y) return vec4(0.0);
    vec3 e1 = normalize(abs(diskNormal.y) < 0.9 ? cross(diskNormal, vec3(0.0, 1.0, 0.0)) : cross(diskNormal, vec3(1.0, 0.0, 0.0)));
    vec3 e2 = cross(diskNormal, e1);
    float angle = atan(dot(c, e2), dot(c, e1));
    float omega = sqrt(0.5 / (r * r * r));
    float spin = min(omega * spinScale, MAX_DISK_SPIN * pow(diskEdges.x / r, 1.5));
    float swirl = angle - spin * clock + 2.2 * log(r);
    // Gas sheared into rings: fine across the radius, long along the orbit.
    vec3 q = vec3(cos(swirl) * 2.0, sin(swirl) * 2.0, r * 6.0);
    float gas = fbm(q, 6);
    float streaks = fbm(vec3(cos(swirl) * 2.0, sin(swirl) * 2.0, r * 11.0), 3);
    float edge = smoothstep(diskEdges.x, diskEdges.x * 1.08, r) * (1.0 - smoothstep(diskEdges.y * 0.6, diskEdges.y, r));
    float rings = smoothstep(0.25, 0.75, gas) * (0.6 + 0.6 * streaks);
    float density = edge * clamp(0.15 + 1.2 * rings, 0.0, 1.0);
    // Gas on a circular orbit sending light along h: its Doppler shift, its time running slow, and the
    // camera's own blueshift from hovering in the well. The photon travels along -v, so the side orbiting
    // toward the camera has h against the disk's spin, and comes out bright.
    float g = sqrt(1.0 - 1.5 / r) / (1.0 + omega * dot(h, diskNormal)) * observerBoost;
    float profile = diskProfile(r);
    float temperature = diskTemperature * profile * g;
    vec3 light = blackbody(temperature) * DISK_EXPOSURE * profile * profile * (pow(g, DISK_BEAMING) + 0.02);
    float alpha = clamp(density * 2.5, 0.0, 1.0) * diskVisibility;
    // The inner sheet is opaque almost everywhere, so its rings show in the light it gives, not in its cover.
    return vec4(light * alpha * (0.4 + 1.2 * rings), alpha);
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
    vec3 d = normalize(viewToWorld * vec3((vUv * 2.0 - 1.0) * tanHalf, -1.0));
    vec3 x = -hole;
    float distance = length(hole);
    float s = dot(hole, d);
    float b = length(cross(hole, d));
    vec4 disk = vec4(0.0);
    bool captured = false;
    float minR = distance;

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
        float dt = clamp(0.05 * r / length(v), 0.005, 60.0);
        vec3 a = -1.5 * h2 * x / pow(r, 5.0);
        vec3 next = x + v * dt + 0.5 * a * dt * dt;
        float rn = length(next);
        vec3 an = -1.5 * h2 * next / pow(max(rn, 0.5), 5.0);
        v += 0.5 * (a + an) * dt;
        if (hasDisk > 0.5) {
          float d0 = dot(x, diskNormal);
          float d1 = dot(next, diskNormal);
          if (d0 * d1 < 0.0) {
            vec3 crossing = mix(x, next, d0 / (d0 - d1));
            vec4 emitted = diskSample(crossing, h);
            disk.rgb += (1.0 - disk.a) * emitted.rgb;
            disk.a += (1.0 - disk.a) * emitted.a;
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
      // Razor-thin photon sphere ring just outside r = 1.5 Rs contrasting against pure black.
      float ringGap = max(minR - 1.5, 0.0);
      float photon = exp(-pow(ringGap * 7.5, 2.0)) * (1.8 + 1.4 * hasDisk) * (0.4 + 0.6 * dread);
      vec3 photonTint = hasDisk > 0.5 ? blackbody(diskTemperature * 1.35) : vec3(0.82, 0.9, 1.0);
      behind += photonTint * photon;
    }
    vec3 finalColor = disk.rgb + (1.0 - disk.a) * behind;
    if (dread > 0.001) {
      vec2 centered = vUv * 2.0 - 1.0;
      float edge = dot(centered, centered);
      float vignette = smoothstep(0.35, 1.55, edge);
      finalColor *= mix(1.0, 0.35, vignette * dread * 0.72);
      finalColor.r *= 1.0 + edge * dread * 0.08;
      finalColor.b *= 1.0 - edge * dread * 0.05;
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
        diskEdges: { value: [3, 12] },
        diskTemperature: { value: 6000 },
        diskVisibility: { value: 1 },
        spinScale: { value: 1 },
        clock: { value: 0 },
        observerBoost: { value: 1 },
        dread: { value: 0 },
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
      uniforms["diskNormal"]!.value = hole.disk.normal;
      uniforms["diskEdges"]!.value = [hole.disk.inner, hole.disk.outer];
      uniforms["diskTemperature"]!.value = hole.disk.temperature;
      const diskPixels = hole.disk.outer / (Math.hypot(...offset) / hole.radius) / pixelAngle;
      uniforms["diskVisibility"]!.value = Math.min(1, Math.max(0, (diskPixels - 1) / 3));
    }
    uniforms["spinScale"]!.value = SPEED_OF_LIGHT / hole.radius;
    const radii = Math.hypot(...offset) / hole.radius;
    const maxPixels = largest / pixelAngle;
    const strength = Math.min(1, Math.max(0, (maxPixels - ACTIVE_PIXELS) / (FULL_LENS_PIXELS - ACTIVE_PIXELS)));
    uniforms["observerBoost"]!.value = radii < MARCH_RADIUS ? 1 / Math.sqrt(1 - 1 / Math.max(radii, 1.01)) : 1;
    uniforms["dread"]!.value = options.dread;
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
