// Atmospheric scattering after Hillaire, "A Scalable and Production Ready Sky and Atmosphere Rendering
// Technique" (EGSR 2020): a transmittance LUT and a multiple-scattering LUT are built once per planet, and each
// pixel marches a short ray that reads them. Everything works in a planet-centred frame, in kilometres. The
// LUT parametrisation and the multiple-scattering integral are adapted from the reference implementation,
// https://github.com/sebh/UnrealEngineSkyAtmosphere, under this notice:
//
//   MIT License
//
//   Copyright (c) 2020 Epic Games, Inc.
//
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
//   associated documentation files (the "Software"), to deal in the Software without restriction, including
//   without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
//   copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the
//   following conditions:
//
//   The above copyright notice and this permission notice shall be included in all copies or substantial
//   portions of the Software.
//
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
//   LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO
//   EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
//   IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR
//   THE USE OR OTHER DEALINGS IN THE SOFTWARE.

export const TRANSMITTANCE_WIDTH = 256;
export const TRANSMITTANCE_HEIGHT = 64;
export const MULTI_SCATTERING_SIZE = 32;
// Samples per pixel along a view ray.
const VIEW_SAMPLES = 20;

// The medium, LUT addressing, and ray helpers that both the LUT builders and the materials use.
export const ATMOSPHERE_PARS = /* glsl */ `
  uniform float groundRadius;
  uniform float topRadius;
  uniform vec3 rayleighScattering;
  uniform float rayleighHeight;
  uniform vec3 mieScattering;
  uniform vec3 mieExtinction;
  uniform float mieHeight;
  uniform float mieG;
  uniform vec3 absorptionExtinction;
  uniform vec2 absorptionLayer;
  uniform float groundAlbedo;
  uniform sampler2D transmittanceLut;
  uniform sampler2D multiScatteringLut;

  const float INV_PI = 0.3183098862;
  const float INV_FOUR_PI = 0.0795774715;
  const vec2 TRANSMITTANCE_SIZE = vec2(${TRANSMITTANCE_WIDTH}.0, ${TRANSMITTANCE_HEIGHT}.0);
  const float MULTI_SCATTERING_SIZE = ${MULTI_SCATTERING_SIZE}.0;

  struct Medium {
    vec3 rayleigh;
    vec3 mie;
    vec3 scattering;
    vec3 extinction;
  };

  Medium mediumAt(float height) {
    height = max(height, 0.0);
    float rayleighDensity = exp(-height / rayleighHeight);
    float mieDensity = exp(-height / mieHeight);
    float absorptionDensity = max(0.0, 1.0 - abs(height - absorptionLayer.x) / absorptionLayer.y);
    Medium medium;
    medium.rayleigh = rayleighScattering * rayleighDensity;
    medium.mie = mieScattering * mieDensity;
    medium.scattering = medium.rayleigh + medium.mie;
    medium.extinction = medium.rayleigh + mieExtinction * mieDensity + absorptionExtinction * absorptionDensity;
    return medium;
  }

  // Near and far distances from o along unit d to a sphere at the origin, or vec2(-1.0) on a miss. The
  // difference of squares is factored so it keeps its precision thousands of kilometres from the centre.
  vec2 raySphere(vec3 o, vec3 d, float radius) {
    float b = dot(o, d);
    vec3 across = o - b * d;
    float discriminant = radius * radius - dot(across, across);
    if (discriminant < 0.0) return vec2(-1.0);
    float root = sqrt(discriminant);
    float centreDistance = length(o);
    float c = (centreDistance - radius) * (centreDistance + radius);
    float q = b >= 0.0 ? -b - root : -b + root;
    vec2 t = vec2(c / q, q);
    return t.x < t.y ? t : t.yx;
  }

  // The cosine below which the sun is behind the planet, seen from radius r.
  float horizonCosine(float r) {
    return -sqrt(max(0.0, (r - groundRadius) * (r + groundRadius)) / (r * r));
  }

  vec2 transmittanceUv(float r, float mu) {
    float horizon = sqrt((topRadius - groundRadius) * (topRadius + groundRadius));
    float rho = sqrt(max(0.0, (r - groundRadius) * (r + groundRadius)));
    float discriminant = (topRadius - r) * (topRadius + r) + r * r * mu * mu;
    float toTop = max(0.0, -r * mu + sqrt(max(discriminant, 0.0)));
    float dMin = topRadius - r;
    float dMax = rho + horizon;
    vec2 unit = vec2((toTop - dMin) / max(dMax - dMin, 1e-6), rho / horizon);
    return (clamp(unit, 0.0, 1.0) * (TRANSMITTANCE_SIZE - 1.0) + 0.5) / TRANSMITTANCE_SIZE;
  }

  vec3 transmittanceToTop(float r, float mu) {
    return texture(transmittanceLut, transmittanceUv(r, mu)).rgb;
  }

  vec3 multiScattering(float r, float muSun) {
    vec2 unit = clamp(vec2(muSun * 0.5 + 0.5, (r - groundRadius) / (topRadius - groundRadius)), 0.0, 1.0);
    return texture(multiScatteringLut, (unit * (MULTI_SCATTERING_SIZE - 1.0) + 0.5) / MULTI_SCATTERING_SIZE).rgb;
  }

  // Sunlight reaching radius r, with the planet's shadow softened over about the sun's width.
  vec3 sunTransmittance(float r, float muSun) {
    float horizon = horizonCosine(r);
    float lit = smoothstep(horizon - 0.004, horizon + 0.004, muSun);
    return lit > 0.0 ? transmittanceToTop(r, max(muSun, horizon)) * lit : vec3(0.0);
  }
`;

// Light scattered toward the eye between two distances along a ray, for unit sun illuminance, and the
// transmittance over that stretch. The samples crowd toward the ray's lowest point, where the air is dense,
// so a grazing ray through a thin atmosphere does not step over it.
export const ATMOSPHERE_MARCH = /* glsl */ `
  float rayleighPhase(float c) {
    return 3.0 / (16.0 * 3.1415926536) * (1.0 + c * c);
  }

  float miePhase(float c) {
    float g2 = mieG * mieG;
    return 3.0 / (8.0 * 3.1415926536) * (1.0 - g2) * (1.0 + c * c)
      / ((2.0 + g2) * pow(max(1.0 + g2 - 2.0 * mieG * c, 1e-4), 1.5));
  }

  void scatterAlong(vec3 o, vec3 d, float tStart, float tEnd, vec3 sun, out vec3 inscatter, out vec3 transmittance) {
    const int SAMPLES = ${VIEW_SAMPLES};
    float lowest = clamp(-dot(o, d), tStart, tEnd);
    float before = lowest - tStart;
    float after = tEnd - lowest;
    int nBefore = before <= 0.0 ? 0
      : after <= 0.0 ? SAMPLES
      : clamp(int(float(SAMPLES) * before / (before + after) + 0.5), 1, SAMPLES - 1);
    float nAfter = float(SAMPLES - nBefore);
    float c = dot(d, sun);
    float phaseR = rayleighPhase(c);
    float phaseM = miePhase(c);
    inscatter = vec3(0.0);
    transmittance = vec3(1.0);
    for (int i = 0; i < SAMPLES; i++) {
      float a;
      float b;
      if (i < nBefore) {
        float u0 = 1.0 - float(i) / float(nBefore);
        float u1 = 1.0 - float(i + 1) / float(nBefore);
        a = lowest - before * u0 * u0;
        b = lowest - before * u1 * u1;
      } else {
        float v0 = float(i - nBefore) / nAfter;
        float v1 = float(i - nBefore + 1) / nAfter;
        a = lowest + after * v0 * v0;
        b = lowest + after * v1 * v1;
      }
      float dt = b - a;
      vec3 position = o + d * (0.5 * (a + b));
      float r = length(position);
      Medium medium = mediumAt(r - groundRadius);
      float muSun = dot(position, sun) / r;
      vec3 source = sunTransmittance(r, muSun) * (medium.rayleigh * phaseR + medium.mie * phaseM)
        + medium.scattering * multiScattering(r, muSun);
      vec3 extinction = max(medium.extinction, vec3(1e-7));
      vec3 decay = exp(-extinction * dt);
      inscatter += transmittance * (source - source * decay) / extinction;
      transmittance *= decay;
    }
  }
`;

export const LUT_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const TRANSMITTANCE_FRAGMENT = /* glsl */ `
  ${ATMOSPHERE_PARS}
  varying vec2 vUv;
  void main() {
    vec2 unit = (vUv * TRANSMITTANCE_SIZE - 0.5) / (TRANSMITTANCE_SIZE - 1.0);
    float horizon = sqrt((topRadius - groundRadius) * (topRadius + groundRadius));
    float rho = horizon * unit.y;
    float r = sqrt(rho * rho + groundRadius * groundRadius);
    float dMin = topRadius - r;
    float dMax = rho + horizon;
    float toTop = dMin + unit.x * (dMax - dMin);
    float mu = toTop <= 0.0 ? 1.0 : clamp((horizon * horizon - rho * rho - toTop * toTop) / (2.0 * r * toTop), -1.0, 1.0);
    vec3 o = vec3(0.0, r, 0.0);
    vec3 d = vec3(sqrt(max(0.0, 1.0 - mu * mu)), mu, 0.0);
    const int STEPS = 40;
    float dt = toTop / float(STEPS);
    vec3 depth = vec3(0.0);
    for (int i = 0; i < STEPS; i++) {
      vec3 position = o + d * ((float(i) + 0.5) * dt);
      depth += mediumAt(length(position) - groundRadius).extinction * dt;
    }
    gl_FragColor = vec4(exp(-depth), 1.0);
  }
`;

// Light that has scattered twice or more, assumed isotropic, for each altitude and sun angle: the second order
// gathered over 64 directions and summed as a geometric series (Hillaire's equations 5 to 9).
export const MULTI_SCATTERING_FRAGMENT = /* glsl */ `
  ${ATMOSPHERE_PARS}
  uniform int directionsPerAxis;
  varying vec2 vUv;
  void main() {
    vec2 unit = (vUv * MULTI_SCATTERING_SIZE - 0.5) / (MULTI_SCATTERING_SIZE - 1.0);
    float muSun = clamp(unit.x * 2.0 - 1.0, -1.0, 1.0);
    float r = groundRadius + max(unit.y * (topRadius - groundRadius), 0.01);
    vec3 o = vec3(0.0, r, 0.0);
    vec3 sun = vec3(sqrt(max(0.0, 1.0 - muSun * muSun)), muSun, 0.0);
    const int STEPS = 20;
    vec3 secondOrder = vec3(0.0);
    vec3 transfer = vec3(0.0);
    for (int i = 0; i < directionsPerAxis; i++) {
      for (int j = 0; j < directionsPerAxis; j++) {
        float theta = 6.2831853 * (float(i) + 0.5) / float(directionsPerAxis);
        float cosPhi = 1.0 - 2.0 * (float(j) + 0.5) / float(directionsPerAxis);
        float sinPhi = sqrt(max(0.0, 1.0 - cosPhi * cosPhi));
        vec3 d = vec3(cos(theta) * sinPhi, cosPhi, sin(theta) * sinPhi);
        vec2 ground = raySphere(o, d, groundRadius);
        bool hitsGround = ground.x > 0.0;
        float tEnd = hitsGround ? ground.x : raySphere(o, d, topRadius).y;
        float dt = tEnd / float(STEPS);
        vec3 transmittance = vec3(1.0);
        for (int k = 0; k < STEPS; k++) {
          vec3 position = o + d * ((float(k) + 0.5) * dt);
          float h = length(position);
          Medium medium = mediumAt(h - groundRadius);
          vec3 extinction = max(medium.extinction, vec3(1e-7));
          vec3 decay = exp(-extinction * dt);
          vec3 lit = medium.scattering * sunTransmittance(h, dot(position, sun) / h) * INV_FOUR_PI;
          secondOrder += transmittance * (lit - lit * decay) / extinction;
          transfer += transmittance * (medium.scattering - medium.scattering * decay) / extinction;
          transmittance *= decay;
        }
        if (hitsGround) {
          vec3 up = normalize(o + d * tEnd);
          float muGround = dot(up, sun);
          secondOrder += transmittance * sunTransmittance(groundRadius, muGround) * max(muGround, 0.0)
            * groundAlbedo * INV_PI;
        }
      }
    }
    float directions = float(directionsPerAxis * directionsPerAxis);
    secondOrder /= directions;
    transfer /= directions;
    gl_FragColor = vec4(secondOrder / (1.0 - min(transfer, vec3(0.99))), 1.0);
  }
`;
