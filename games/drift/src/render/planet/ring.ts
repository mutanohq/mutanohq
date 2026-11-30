import { DoubleSide, ShaderMaterial } from "three";

import {
  LOG_DEPTH_FRAGMENT,
  LOG_DEPTH_FRAGMENT_PARS,
  LOG_DEPTH_VERTEX,
  LOG_DEPTH_VERTEX_PARS,
  NOISE,
} from "../glsl.ts";

export function ringMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    uniforms: {
      tint: { value: [1, 1, 1] },
      lightDirection: { value: [1, 0, 0] },
      lightColor: { value: [1, 1, 1] },
      offset: { value: [0, 0, 0] },
    },
    vertexShader: /* glsl */ `
      ${LOG_DEPTH_VERTEX_PARS}
      varying vec3 vViewPosition;
      varying vec3 vCentre;
      varying float vRadius;
      varying float vDistance;
      void main() {
        vDistance = length(position.xy);
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vViewPosition = view.xyz;
        vCentre = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vRadius = length(modelMatrix[0].xyz);
        gl_Position = projectionMatrix * view;
        ${LOG_DEPTH_VERTEX}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOG_DEPTH_FRAGMENT_PARS}
      ${NOISE}
      uniform vec3 tint;
      uniform vec3 lightDirection;
      uniform vec3 lightColor;
      uniform vec3 offset;
      varying vec3 vViewPosition;
      varying vec3 vCentre;
      varying float vRadius;
      varying float vDistance;
      void main() {
        float r = vDistance;
        float fine = noise3(vec3(r * 90.0, offset.x, offset.y));
        float coarse = fbm(vec3(r * 9.0, offset.yz), 4);
        float density = smoothstep(0.25, 0.65, coarse) * (0.55 + 0.45 * fine);
        float gap = smoothstep(0.0, 0.02, abs(fract(r * 2.1 + offset.z) - 0.5) - 0.03);
        float alpha = clamp(density * gap * 0.9, 0.0, 0.95);
        // Deep penumbra shadow where the planet eclipses its rings.
        vec3 L = normalize((viewMatrix * vec4(lightDirection, 0.0)).xyz);
        vec3 toCentre = vCentre - vViewPosition;
        float along = dot(toCentre, L);
        float miss = length(toCentre - L * along);
        float shadow = along > 0.0 ? mix(0.015, 1.0, smoothstep(vRadius * 0.992, vRadius * 1.008, miss)) : 1.0;
        vec3 color = tint * (0.6 + 0.4 * coarse) * lightColor * shadow * 0.85;
        gl_FragColor = vec4(color, alpha);
        ${LOG_DEPTH_FRAGMENT}
      }
    `,
  });
}
