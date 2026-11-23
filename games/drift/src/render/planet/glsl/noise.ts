// Gradient noise that holds up from orbit down to a few hundred metres over a planet. Lattice cells are
// hashed as integers, so the noise keeps its precision at the 2^15 and finer frequencies low orbit needs,
// and a planet's seed goes into the hash instead of shifting the domain, where a large offset would eat the
// float's precision. Each call returns the value and its analytic gradient as vec4(value, d/dp).
//
// The hash is pcg3d from Jarzynski and Olano, "Hash Functions for GPU Rendering", JCGT 9(3), 2020.
export const PLANET_NOISE = /* glsl */ `
  uvec3 pcg3d(uvec3 v) {
    v = v * 1664525u + 1013904223u;
    v.x += v.y * v.z;
    v.y += v.z * v.x;
    v.z += v.x * v.y;
    v ^= v >> 16u;
    v.x += v.y * v.z;
    v.y += v.z * v.x;
    v.z += v.x * v.y;
    return v;
  }

  vec3 latticeGradient(ivec3 cell, uvec3 seed) {
    vec3 g = vec3(pcg3d(uvec3(cell) ^ seed) >> 8u) * (2.0 / 16777215.0) - 1.0;
    return g * inversesqrt(max(dot(g, g), 1e-6));
  }

  uvec3 noiseSeed(uint seed) {
    return pcg3d(uvec3(seed, seed ^ 0x9e3779b9u, seed + 0x7f4a7c15u));
  }

  // Quintic-interpolated gradient noise in about [-1, 1].
  vec4 gradientNoise(vec3 p, uvec3 seed) {
    vec3 fl = floor(p);
    ivec3 i = ivec3(fl);
    vec3 f = p - fl;
    vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec3 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);

    vec3 ga = latticeGradient(i, seed);
    vec3 gb = latticeGradient(i + ivec3(1, 0, 0), seed);
    vec3 gc = latticeGradient(i + ivec3(0, 1, 0), seed);
    vec3 gd = latticeGradient(i + ivec3(1, 1, 0), seed);
    vec3 ge = latticeGradient(i + ivec3(0, 0, 1), seed);
    vec3 gf = latticeGradient(i + ivec3(1, 0, 1), seed);
    vec3 gg = latticeGradient(i + ivec3(0, 1, 1), seed);
    vec3 gh = latticeGradient(i + ivec3(1, 1, 1), seed);

    float va = dot(ga, f);
    float vb = dot(gb, f - vec3(1.0, 0.0, 0.0));
    float vc = dot(gc, f - vec3(0.0, 1.0, 0.0));
    float vd = dot(gd, f - vec3(1.0, 1.0, 0.0));
    float ve = dot(ge, f - vec3(0.0, 0.0, 1.0));
    float vf = dot(gf, f - vec3(1.0, 0.0, 1.0));
    float vg = dot(gg, f - vec3(0.0, 1.0, 1.0));
    float vh = dot(gh, f - vec3(1.0, 1.0, 1.0));

    float k1 = vb - va;
    float k2 = vc - va;
    float k3 = ve - va;
    float k4 = va - vb - vc + vd;
    float k5 = va - vc - ve + vg;
    float k6 = va - vb - ve + vf;
    float k7 = -va + vb + vc - vd + ve - vf - vg + vh;

    float value = va + u.x * k1 + u.y * k2 + u.z * k3 + u.x * u.y * k4 + u.y * u.z * k5 + u.z * u.x * k6
      + u.x * u.y * u.z * k7;
    vec3 gradient = ga + u.x * (gb - ga) + u.y * (gc - ga) + u.z * (ge - ga)
      + u.x * u.y * (ga - gb - gc + gd) + u.y * u.z * (ga - gc - ge + gg) + u.z * u.x * (ga - gb - ge + gf)
      + u.x * u.y * u.z * (-ga + gb + gc - gd + ge - gf - gg + gh)
      + du * (vec3(k1, k2, k3) + u.yzx * vec3(k4, k5, k6) + u.zxy * vec3(k6, k4, k5) + u.yzx * u.zxy * k7);
    return vec4(value, gradient);
  }

  // A fixed rotation between octaves, so their lattices do not line up into a visible grid.
  const mat3 OCTAVE_TURN = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);

  // Fractal sum of octaves \`first\` to \`last\` - 1 of at most 16. \`footprint\` is a pixel's width in p's units:
  // octaves finer than about two pixels fade out instead of aliasing, so close up adds octaves and far away
  // costs few. Splitting the sum lets a planet bake its coarse octaves once and add the fine ones per pixel.
  vec4 fbmRange(vec3 p, uint seed, int first, int last, float footprint) {
    vec4 sum = vec4(0.0);
    float amplitude = 0.5;
    float frequency = 1.0;
    mat3 turn = mat3(1.0);
    for (int i = 0; i < 16; i++) {
      if (i >= first) {
        float fade = clamp(2.0 - 4.0 * frequency * footprint, 0.0, 1.0);
        if (i >= last || fade <= 0.0) break;
        vec4 n = gradientNoise(turn * p * frequency, noiseSeed(seed + uint(i) * 0x632be5abu));
        sum += amplitude * fade * vec4(n.x, frequency * (transpose(turn) * n.yzw));
      }
      amplitude *= 0.5;
      frequency *= 2.0;
      turn = OCTAVE_TURN * turn;
    }
    return sum;
  }

  vec4 fbm(vec3 p, uint seed, int octaves, float footprint) {
    return fbmRange(p, seed, 0, octaves, footprint);
  }
`;
