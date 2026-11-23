import { BackSide, Mesh, ShaderMaterial, SphereGeometry } from "three";

import { LOG_DEPTH_FRAGMENT, LOG_DEPTH_FRAGMENT_PARS, LOG_DEPTH_VERTEX, LOG_DEPTH_VERTEX_PARS, NOISE } from "./glsl.ts";

// Far enough to sit behind everything, near enough for the camera's far plane.
const SKY_RADIUS = 1e25;

// The sky behind every star: faint dust and far galaxies, fixed to directions because they are too far for
// the ship ever to move against them.
export function createSky(seed: number): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: {
      seedOffset: { value: [((seed >>> 0) % 997) * 1.37, ((seed >>> 10) % 991) * 0.71, ((seed >>> 20) % 983) * 1.13] },
    },
    vertexShader: /* glsl */ `
      ${LOG_DEPTH_VERTEX_PARS}
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        ${LOG_DEPTH_VERTEX}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOG_DEPTH_FRAGMENT_PARS}
      ${NOISE}
      uniform vec3 seedOffset;
      varying vec3 vDirection;

      vec3 galaxy(vec3 direction) {
        const float GRID = 36.0;
        vec3 p = direction * GRID;
        vec3 cell = floor(p);
        float presence = hash13(cell + seedOffset);
        if (presence > 0.05) return vec3(0.0);
        vec3 centre = cell + 0.3 + 0.4 * vec3(hash13(cell + 1.7), hash13(cell + 4.1), hash13(cell + 8.3));
        vec3 axisA = normalize(vec3(hash13(cell + 2.2), hash13(cell + 5.5), hash13(cell + 9.9)) - 0.5);
        vec3 axisB = normalize(cross(axisA, direction));
        vec3 d = p - centre;
        float size = 0.025 + 0.07 * hash13(cell + 3.3);
        float flatness = 0.25 + 0.75 * hash13(cell + 6.6);
        float a = dot(d, axisA) / size;
        float b = dot(d, axisB) / (size * flatness);
        float r2 = a * a + b * b;
        float core = exp(-r2 * 6.0);
        float halo = exp(-sqrt(r2) * 3.0) * 0.35;
        vec3 tint = mix(vec3(1.0, 0.85, 0.7), vec3(0.75, 0.85, 1.0), hash13(cell + 7.7));
        return tint * (core + halo) * (0.015 + 0.05 * presence * 20.0);
      }

      void main() {
        vec3 direction = normalize(vDirection);
        float dust = fbm(direction * 2.5 + seedOffset, 5);
        float wisps = fbm(direction * 7.0 + seedOffset * 1.3, 4);
        float glow = pow(max(dust - 0.35, 0.0), 2.0) * (0.6 + wisps);
        vec3 tint = mix(vec3(0.35, 0.4, 0.75), vec3(0.75, 0.45, 0.5), fbm(direction * 1.3 + seedOffset * 0.7, 3));
        vec3 color = tint * glow * 0.012 + galaxy(direction);
        gl_FragColor = vec4(color, 1.0);
        ${LOG_DEPTH_FRAGMENT}
      }
    `,
  });
  const sky = new Mesh(new SphereGeometry(1, 64, 32), material);
  sky.scale.setScalar(SKY_RADIUS);
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  return sky;
}
