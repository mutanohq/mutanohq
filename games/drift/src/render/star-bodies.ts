import { AdditiveBlending, BackSide, Group, Mesh, ShaderMaterial, SphereGeometry } from "three";

import type { Star } from "../universe/bodies.ts";
import type { Vec3 } from "../universe/position.ts";
import { LOG_DEPTH_FRAGMENT, LOG_DEPTH_FRAGMENT_PARS, LOG_DEPTH_VERTEX, LOG_DEPTH_VERTEX_PARS } from "./glsl.ts";
import { turbulence, TURBULENCE } from "./turbulence.ts";

// How bright a star's surface is drawn: well past white, so the bloom spreads it.
const SURFACE_BRIGHTNESS = 6;
// Radius of the gas shell in star radii.
const CORONA_EXTENT = 3.2;

const sphere = new SphereGeometry(1, 160, 96);
const shell = new SphereGeometry(CORONA_EXTENT, 48, 32);

function surfaceMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      color: { value: [1, 1, 1] },
      brightness: { value: SURFACE_BRIGHTNESS },
      turbulentField: { value: turbulence },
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
      ${TURBULENCE}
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
        vec3 n = normalize(vSurface);
        vec3 p = n * cellScale + vec3(time * 0.025, 0.0, time * 0.011);
        vec3 flow = vec3(cloudsAt(p * 0.14), cloudsAt(p.yzx * 0.19), cloudsAt(p.zxy * 0.12)) - 0.5;
        vec3 q = p + 6.5 * flow;
        float activity = cloudsAt(q * 0.43);
        float cells = cloudsAt(q * 1.35);
        float fine = cloudsAt(q * 3.2 + cells * 1.9);
        float granules = smoothstep(0.25, 0.72, cells * 0.56 + fine * 0.44);
        float lanes = 1.0 - smoothstep(0.01, 0.13, abs(activity - 0.55));
        float spot = smoothstep(0.65, 0.84, cloudsAt(n * 9.0 + flow * 1.4) + 0.13 * (cells - 0.5));
        float heat = mix(0.33, 1.3, granules) + 0.44 * lanes + 1.9 * max(0.0, activity - 0.55);
        heat *= 1.0 - 0.91 * spot;
        vec3 cool = color * vec3(0.93, 0.32, 0.11);
        vec3 tint = mix(cool, color, smoothstep(0.1, 1.42, heat) * (0.4 + 0.6 * mu));
        gl_FragColor = vec4(tint * brightness * limb * heat, 1.0);
        ${LOG_DEPTH_FRAGMENT}
      }
    `,
  });
}

function coronaMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    side: BackSide,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { color: { value: [1, 1, 1] }, time: { value: 0 }, turbulentField: { value: turbulence } },
    vertexShader: /* glsl */ `
      ${LOG_DEPTH_VERTEX_PARS}
      varying vec3 vRay;
      varying vec3 vCentre;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vRay = view.xyz;
        vCentre = modelViewMatrix[3].xyz / length(modelMatrix[0].xyz);
        gl_Position = projectionMatrix * view;
        ${LOG_DEPTH_VERTEX}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOG_DEPTH_FRAGMENT_PARS}
      ${TURBULENCE}
      uniform vec3 color;
      uniform float time;
      varying vec3 vRay;
      varying vec3 vCentre;
      void main() {
        // Find the nearest point on the viewing ray in stellar radii. Its
        // distance is one at the true limb, even off axis or inside the gas.
        vec3 ray = normalize(vRay);
        float along = dot(vCentre, ray);
        vec3 p = max(0.0, along) * ray - vCentre;
        float rho = length(p);
        if (rho < 0.995) discard;
        float height = max(0.0, rho - 1.0);
        vec3 axis = normalize(p * mat3(viewMatrix));
        float stream = cloudsAt(axis * 6.0 + height * 2.0 - time * 0.05);
        float filament = cloudsAt(axis * 38.0 + height * 7.0 - time * 0.19 + 2.1 * stream);
        float arches = cloudsAt(axis * rho * 16.0 + time * 0.08 + 0.9 * filament);
        float plume = smoothstep(0.45, 0.74, stream) * smoothstep(0.34, 0.75, filament);
        float glow = (0.25 + 1.6 * plume) * exp(-height * 6.0)
          + 1.9 * smoothstep(0.44, 0.8, arches) * exp(-height * 16.0)
          + 0.065 * stream / (rho * rho * rho);
        float fade = 1.0 - smoothstep(${(CORONA_EXTENT * 0.55).toFixed(1)}, ${CORONA_EXTENT.toFixed(1)}, rho);
        float path = smoothstep(-0.45, 0.45, along);
        gl_FragColor = vec4(color * vec3(1.0, 0.72, 0.53) * glow * fade * path, 1.0);
        ${LOG_DEPTH_FRAGMENT}
      }
    `,
  });
}

interface StarSlot {
  readonly group: Group;
  readonly surface: Mesh<SphereGeometry, ShaderMaterial>;
  readonly corona: Mesh<SphereGeometry, ShaderMaterial>;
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
      const corona = new Mesh(shell, coronaMaterial());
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
      // Adapt to a nearby photosphere before bloom washes out the ship and surface detail.
      const coverage = Math.min(1, (3 * star.radius) / Math.hypot(...offset));
      surface["brightness"]!.value = SURFACE_BRIGHTNESS / (1 + 3.6 * coverage);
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
