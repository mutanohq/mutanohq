// GLSL shared by the shaders.

// Hash-based value noise and fractal noise over it. Inputs should stay within a few thousand units, where
// the hash keeps its precision.
export const NOISE = /* glsl */ `
  float hash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }

  float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }

  float fbm(vec3 p, int octaves) {
    float sum = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 8; i++) {
      if (i >= octaves) break;
      sum += amplitude * noise3(p);
      p = p * 2.03 + vec3(17.1, 3.7, 9.2);
      amplitude *= 0.5;
    }
    return sum;
  }
`;

// The twin of blackbodyColor in universe/spectral.ts: linear RGB, brightest channel 1.
export const BLACKBODY = /* glsl */ `
  vec3 blackbody(float kelvin) {
    float t = clamp(kelvin, 1000.0, 40000.0) / 100.0;
    float r = t <= 66.0 ? 1.0 : clamp(329.698727446 * pow(t - 60.0, -0.1332047592) / 255.0, 0.0, 1.0);
    float g = t <= 66.0
      ? clamp((99.4708025861 * log(t) - 161.1195681661) / 255.0, 0.0, 1.0)
      : clamp(288.1221695283 * pow(t - 60.0, -0.0755148492) / 255.0, 0.0, 1.0);
    float b = t >= 66.0 ? 1.0 : (t <= 19.0 ? 0.0 : clamp((138.5177312231 * log(t - 10.0) - 305.0447927307) / 255.0, 0.0, 1.0));
    vec3 c = pow(vec3(r, g, b), vec3(2.2));
    return c / max(c.r, max(c.g, c.b));
  }
`;

// Logarithmic depth, which lets one depth buffer hold a planet a few kilometres away and a star across the
// galaxy. Shader materials include these by hand; three.js defines USE_LOGARITHMIC_DEPTH_BUFFER for them.
export const LOG_DEPTH_VERTEX_PARS = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
`;
export const LOG_DEPTH_VERTEX = /* glsl */ `
  #include <logdepthbuf_vertex>
`;
export const LOG_DEPTH_FRAGMENT_PARS = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
`;
export const LOG_DEPTH_FRAGMENT = /* glsl */ `
  #include <logdepthbuf_fragment>
`;
