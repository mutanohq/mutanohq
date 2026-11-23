import { AdditiveBlending, Group, Mesh, PlaneGeometry, ShaderMaterial, SphereGeometry } from "three";

import type { Star } from "../universe/bodies.ts";
import type { Vec3 } from "../universe/position.ts";
import { LOG_DEPTH_FRAGMENT, LOG_DEPTH_FRAGMENT_PARS, LOG_DEPTH_VERTEX, LOG_DEPTH_VERTEX_PARS, NOISE } from "./glsl.ts";

// How bright a star's surface is drawn: well past white, so the bloom spreads it.
const SURFACE_BRIGHTNESS = 6;
// The corona quad's half-width, in star radii.
const CORONA_EXTENT = 3.2;

const sphere = new SphereGeometry(1, 96, 48);
const quad = new PlaneGeometry(2, 2);

function surfaceMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      color: { value: [1, 1, 1] },
      brightness: { value: SURFACE_BRIGHTNESS },
      cellScale: { value: 40 },
      time: { value: 0 },
    },
    vertexShader: /* glsl */ `
      ${LOG_DEPTH_VERTEX_PARS}
      varying vec3 vSurface;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vSurface = position;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = -view.xyz;
        gl_Position = projectionMatrix * view;
        ${LOG_DEPTH_VERTEX}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOG_DEPTH_FRAGMENT_PARS}
      ${NOISE}
      uniform vec3 color;
      uniform float brightness;
      uniform float cellScale;
      uniform float time;
      varying vec3 vSurface;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float mu = clamp(dot(normalize(vNormal), normalize(vView)), 0.0, 1.0);
        // Limb darkening: the edge shows cooler, higher gas.
        float limb = 1.0 - 0.62 * (1.0 - mu) - 0.2 * (1.0 - mu) * (1.0 - mu);
        vec3 p = normalize(vSurface) * cellScale;
        float cells = fbm(p + vec3(0.0, 0.0, time * 0.03), 4);
        float flow = fbm(p * 0.15 - vec3(time * 0.004), 3);
        float granulation = 0.82 + 0.36 * cells * (0.7 + 0.6 * flow);
        vec3 tint = mix(color, color * vec3(1.0, 0.75, 0.5), (1.0 - mu) * 0.5);
        gl_FragColor = vec4(tint * brightness * limb * granulation, 1.0);
        ${LOG_DEPTH_FRAGMENT}
      }
    `,
  });
}

function coronaMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { color: { value: [1, 1, 1] }, time: { value: 0 } },
    vertexShader: /* glsl */ `
      ${LOG_DEPTH_VERTEX_PARS}
      varying vec2 vQuad;
      void main() {
        vQuad = position.xy * ${CORONA_EXTENT.toFixed(1)};
        // Face the camera: offset the corner in view space around the star's centre.
        vec4 centre = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float radius = length(modelMatrix[0].xyz);
        vec4 view = centre + vec4(vQuad * radius, 0.0, 0.0);
        gl_Position = projectionMatrix * view;
        ${LOG_DEPTH_VERTEX}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOG_DEPTH_FRAGMENT_PARS}
      ${NOISE}
      uniform vec3 color;
      uniform float time;
      varying vec2 vQuad;
      void main() {
        float rho = length(vQuad);
        if (rho < 0.98) discard;
        float angle = atan(vQuad.y, vQuad.x);
        float streaks = 0.65 + 0.7 * fbm(vec3(cos(angle) * 5.0, sin(angle) * 5.0, rho * 0.8 - time * 0.015), 3);
        float glow = 0.85 * exp(-(rho - 1.0) * 7.5) + 0.09 * streaks / (rho * rho * rho);
        float fade = 1.0 - smoothstep(${(CORONA_EXTENT * 0.55).toFixed(1)}, ${CORONA_EXTENT.toFixed(1)}, rho);
        gl_FragColor = vec4(color * glow * fade, 1.0);
        ${LOG_DEPTH_FRAGMENT}
      }
    `,
  });
}

interface StarSlot {
  readonly group: Group;
  readonly surface: Mesh<SphereGeometry, ShaderMaterial>;
  readonly corona: Mesh<PlaneGeometry, ShaderMaterial>;
}

export interface ResolvedStar {
  readonly star: Star;
  readonly offset: Vec3;
}

// The few stars close enough to show a disk: a burning surface and the glow around it. A fixed pool of
// meshes is reused, nearest stars first.
export class StarBodies {
  readonly object = new Group();
  readonly #slots: StarSlot[] = [];

  constructor(capacity: number) {
    for (let i = 0; i < capacity; i++) {
      const group = new Group();
      const surface = new Mesh(sphere, surfaceMaterial());
      const corona = new Mesh(quad, coronaMaterial());
      corona.frustumCulled = false;
      group.add(surface, corona);
      group.visible = false;
      this.object.add(group);
      this.#slots.push({ group, surface, corona });
    }
  }

  get capacity(): number {
    return this.#slots.length;
  }

  update(stars: readonly ResolvedStar[], time: number): void {
    for (const [i, slot] of this.#slots.entries()) {
      const entry = stars[i];
      slot.group.visible = entry !== undefined;
      if (!entry) {
        continue;
      }
      const { star, offset } = entry;
      slot.group.position.set(offset[0], offset[1], offset[2]);
      slot.group.scale.setScalar(star.radius);
      const surface = slot.surface.material.uniforms;
      surface["color"]!.value = star.color;
      surface["time"]!.value = time;
      // Giants churn in fewer, larger cells; white dwarfs show almost none.
      surface["cellScale"]!.value = star.stage === "giant" ? 9 : star.stage === "white-dwarf" ? 160 : 40;
      const corona = slot.corona.material.uniforms;
      corona["color"]!.value = star.color;
      corona["time"]!.value = time;
    }
  }
}
