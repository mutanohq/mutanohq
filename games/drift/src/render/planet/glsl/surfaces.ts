// Texels along a baked cube face's edge.
export const BAKE_SIZE = 512;
// A baked octave keeps at least four texels per noise cell: octave i of a field read at p = n × scale is
// baked while scale × 2^i ≤ BAKE_SIZE / 2π.
const BAKE_REACH = (BAKE_SIZE / (2 * Math.PI)).toFixed(4);
// The angle a texel spans at a face's centre, in radians.
const BAKE_TEXEL = (Math.PI / 2 / BAKE_SIZE).toExponential(6);

// The solid worlds' noise fields, split into the coarse octaves a planet bakes into cube maps once and the
// fine ones added per pixel. Each field is vec4(value, gradient) over its own coordinates p = n × scale; a
// world has two, A and B, and its clouds a third. Needs PLANET_NOISE.
export const FIELDS = /* glsl */ `
  uniform uint seed;
  #ifdef SURFACE_KIND
    const int kind = SURFACE_KIND;
  #else
    uniform int kind;
  #endif

  const float BAKE_TEXEL = ${BAKE_TEXEL};

  int bakedOctaves(float scale) {
    return int(floor(log2(${BAKE_REACH} / scale))) + 1;
  }

  float fieldScale(int field) {
    if (kind == 0) return field == 0 ? 3.0 : 9.0;
    if (kind == 1) return field == 0 ? 4.0 : 6.0;
    if (kind == 2) return 2.0;
    return field == 0 ? 3.5 : 5.0;
  }

  uint fieldSeed(int field) {
    if (field == 0) return seed;
    if (kind == 0) return seed ^ 23u;
    if (kind == 1) return seed ^ 5u;
    return seed ^ 13u;
  }

  // The coarse octaves of a surface field at the unit position n, read through the world's warp. The bake
  // passes a footprint of zero; a world drawn without a bake passes a pixel's, so far away it does not alias.
  vec4 coarseField(int field, vec3 n, float footprint) {
    vec3 at = n;
    if (kind == 0) at += 0.12 * fbm(n * 2.0, seed ^ 11u, 3, footprint * 2.0).yzw;
    if (kind == 2) at += 0.15 * fbm(n * 1.5, seed ^ 3u, 4, footprint * 1.5).yzw;
    float scale = fieldScale(field);
    vec3 p = at * scale;
    // Lava's rifts follow the slopes of its crust.
    if (kind == 1 && field == 1) p += 0.1 * fbmRange(n * 4.0, seed, 0, bakedOctaves(4.0), footprint * 4.0).yzw;
    return fbmRange(p, fieldSeed(field), 0, bakedOctaves(scale), footprint * scale);
  }

  // The coarse octaves of cloud cover at q, a unit position in the frame the clouds drift in.
  vec4 coarseClouds(vec3 q, float footprint) {
    vec3 at = q + 0.2 * fbm(q * 2.0, seed ^ 7u, 3, footprint * 2.0).yzw;
    return fbmRange(at * 3.0, seed ^ 9u, 0, bakedOctaves(3.0), footprint * 3.0);
  }

  // Ground height over the datum as a fraction of the world's highest peak, from 0 to 1, given its fields.
  // The ground never dips below the datum, so a ray that reaches the datum sphere has met the ground.
  float elevationOf(vec4 a, vec4 b) {
    if (kind == 0) {
      float ridge = 1.0 - abs(b.x);
      return clamp(0.3 + 0.55 * a.x + 0.4 * ridge * ridge * smoothstep(-0.2, 0.3, a.x), 0.0, 1.0);
    }
    if (kind == 2) return clamp(2.5 * (a.x - 0.08), 0.0, 1.0);
    return clamp(0.45 + 0.7 * a.x, 0.0, 1.0);
  }
`;

// Surfaces for the solid worlds. Each takes the unit position on the planet, in its own spinning frame, and a
// pixel's footprint in planet radii. Needs PLANET_NOISE and FIELDS.
export const SURFACES = /* glsl */ `
  uniform vec3 c0;
  uniform vec3 c1;
  uniform vec3 c2;
  #if SURFACE_KIND == 0 || SURFACE_KIND == 2
    uniform float clouds;
  #else
    const float clouds = 0.0;
  #endif
  uniform float clock;
  // The highest the ground rises over the datum, in planet radii; zero for giants.
  uniform float peak;
  // Whether the coarse octaves are read from the cube maps below instead of computed.
  const bool baked = HAS_BAKE;
  uniform samplerCube bakedA;
  uniform samplerCube bakedB;
  uniform samplerCube bakedClouds;

  struct Surface {
    vec3 albedo;
    vec3 normal;
    vec3 emission;
    float water;
  };

  // Tilts the sphere's normal by the slope of a height field; \`gradient\` is its gradient over the unit sphere,
  // in planet radii of height per radius.
  vec3 bumped(vec3 n, vec3 gradient) {
    return normalize(n - (gradient - dot(gradient, n) * n));
  }

  vec3 turnAboutAxis(vec3 p, float angle) {
    float c = cos(angle);
    float s = sin(angle);
    return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
  }

  // The bake's level of detail for a footprint in planet radii.
  float bakeLod(float footprint) {
    return log2(max(footprint / BAKE_TEXEL, 1.0));
  }

  vec4 coarseSample(int field, vec3 n, float footprint) {
    if (!baked) return coarseField(field, n, footprint);
    float lod = bakeLod(footprint);
    return field == 0 ? textureLod(bakedA, n, lod) : textureLod(bakedB, n, lod);
  }

  // A surface field in full: its coarse octaves and the fine ones a pixel can still resolve.
  vec4 surfaceField(int field, vec3 n, float footprint) {
    float scale = fieldScale(field);
    vec4 fine = fbmRange(n * scale, fieldSeed(field), bakedOctaves(scale), 16, footprint * scale);
    return coarseSample(field, n, footprint) + fine;
  }

  // The ground's height over the datum at n, in planet radii, from the coarse octaves alone: the shape rays are
  // traced against. Fine octaves only shade it.
  float groundHeight(vec3 n, float footprint) {
    float lod = bakeLod(footprint);
    return peak * elevationOf(textureLod(bakedA, n, lod), textureLod(bakedB, n, lod));
  }

  // The slope of the ground, as \`bumped\` takes it, from its full fields. \`relief\` exaggerates it over the
  // traced shape, so that the detail too small to trace still catches the light.
  vec3 groundSlope(vec4 a, vec4 b, float relief) {
    const float STEP = 0.01;
    float e = elevationOf(a, b);
    float alongA = (elevationOf(a + vec4(STEP, 0.0, 0.0, 0.0), b) - e) / STEP;
    float alongB = (elevationOf(a, b + vec4(STEP, 0.0, 0.0, 0.0)) - e) / STEP;
    return relief * peak * (alongA * fieldScale(0) * a.yzw + alongB * fieldScale(1) * b.yzw);
  }

  // Multi-scale Voronoi impact craters using integer-hashed cell seeds: returns vec4(heightOffset, gradient).
  vec4 craterLayer(vec3 p, uint craterSeed) {
    vec3 fl = floor(p);
    ivec3 base = ivec3(fl);
    vec3 f = p - fl;
    float bestHeight = 0.0;
    vec3 bestGrad = vec3(0.0);
    // Centres are inset by 0.18 and radii are at most 0.40. Keep a little
    // rounding margin beyond the 0.22 cells a crater can cross.
    ivec3 lo = ivec3(floor(f - 0.23));
    ivec3 hi = ivec3(floor(f + 0.23));
    for (int z = lo.z; z <= hi.z; z++) {
      for (int y = lo.y; y <= hi.y; y++) {
        for (int x = lo.x; x <= hi.x; x++) {
          ivec3 cell = base + ivec3(x, y, z);
          uvec3 h = pcg3d(uvec3(cell) ^ uvec3(craterSeed, craterSeed ^ 0xa511e9b3u, craterSeed + 0x63d83595u));
          vec3 rnd = vec3(h >> 8u) / 16777215.0;
          if (rnd.x > 0.42) continue;
          vec3 center = vec3(x, y, z) + 0.18 + 0.64 * rnd;
          vec3 d = f - center;
          float dist = length(d);
          float radius = 0.24 + 0.16 * fract(rnd.y * 17.3);
          if (dist >= radius) continue;
          float u = dist / radius;
          float bowl = -0.65 * pow(max(1.0 - u * u / 0.68, 0.0), 1.4);
          float rimDist = (u - 0.84) / 0.11;
          float rim = 0.26 * exp(-rimDist * rimDist);
          float hVal = bowl + rim;
          float dBowl = u * u < 0.68 ? (1.82 * u / 0.68) * pow(1.0 - u * u / 0.68, 0.4) : 0.0;
          float dRim = (-2.0 * rimDist / 0.11) * rim;
          float dhdu = dBowl + dRim;
          vec3 dir = dist > 1e-5 ? d / dist : vec3(0.0);
          bestHeight += hVal;
          bestGrad += (dhdu / radius) * dir;
        }
      }
    }
    return vec4(bestHeight, bestGrad);
  }

  vec4 craterField(vec3 n, uint craterSeed, float footprint) {
    vec4 total = vec4(0.0);
    float fadeA = clamp(2.0 - 4.0 * 5.0 * footprint, 0.0, 1.0);
    if (fadeA > 0.0) {
      vec4 cA = craterLayer(n * 5.0, craterSeed ^ 0x13579bdfu);
      total += fadeA * 0.011 * vec4(cA.x, 5.0 * cA.yzw);
    }
    float fadeB = clamp(2.0 - 4.0 * 16.0 * footprint, 0.0, 1.0);
    if (fadeB > 0.0) {
      vec4 cB = craterLayer(n * 16.0, craterSeed ^ 0x2468ace0u);
      total += fadeB * 0.0045 * vec4(cB.x, 16.0 * cB.yzw);
    }
    float fadeC = clamp(2.0 - 4.0 * 48.0 * footprint, 0.0, 1.0);
    if (fadeC > 0.0) {
      vec4 cC = craterLayer(n * 48.0, craterSeed ^ 0x7f4a7c15u);
      total += fadeC * 0.002 * vec4(cC.x, 48.0 * cC.yzw);
    }
    return total;
  }

  Surface rockySurface(vec3 n, float footprint) {
    vec4 height = surfaceField(0, n, footprint);
    vec4 ridges = surfaceField(1, n, footprint);
    vec4 craters = craterField(n, seed, footprint);
    float ridge = 1.0 - abs(ridges.x);
    float canyon = smoothstep(0.82, 0.98, ridge);
    float elevation = height.x + craters.x * 14.0;
    // Dark basaltic impact maria contrast sharply against pale weathered highland crags.
    float dust = cloudsAt(n * 93.0 + ridges.yzw * 0.23);
    float maria = 1.0 - smoothstep(-0.42, -0.12, height.x + (dust - 0.5) * 0.1);
    Surface s;
    vec3 highland = mix(c1, c2, smoothstep(0.18, 0.54, elevation + 0.3 * ridge * ridge));
    vec3 basalt = c0 * 0.42;
    s.albedo = mix(highland, basalt, maria * 0.85);
    s.albedo *= 0.48 + 0.4 * dust + 0.44 * ridge * ridge - 0.24 * canyon;
    s.albedo *= clamp(1.0 + craters.x * 22.0, 0.65, 1.32);
    vec3 detail = 3.0 * height.yzw * 0.0055 - 9.0 * sign(ridges.x) * ridges.yzw * 0.0025 + craters.yzw * 0.34;
    s.normal = bumped(n, groundSlope(height, ridges, 3.0) + detail);
    s.emission = vec3(0.0);
    s.water = 0.0;
    return s;
  }

  Surface lavaSurface(vec3 n, float footprint) {
    vec4 height = surfaceField(0, n, footprint);
    vec4 rifts = surfaceField(1, n, footprint);
    float crack = pow(1.0 - abs(rifts.x), 14.0);
    Surface s;
    s.albedo = mix(c0 * 0.75, c1 * 0.85, smoothstep(-0.3, 0.3, height.x));
    s.normal = bumped(n, groundSlope(height, rifts, 2.2) + 4.0 * height.yzw * 0.0045);
    float pulse = 0.85 + 0.15 * sin(clock * 0.4 + height.x * 20.0);
    s.emission = c2 * (crack * 4.2 + smoothstep(0.3, 0.6, -height.x) * 0.85) * pulse;
    s.water = 0.0;
    return s;
  }

  Surface oceanSurface(vec3 n, float footprint) {
    vec4 height = surfaceField(0, n, footprint);
    float elevation = height.x - 0.08;
    // The coast stays a pixel wide however close the ship is.
    float coast = max(footprint * 2.0 * length(height.yzw), 1e-5);
    float land = smoothstep(-coast, coast, elevation);
    float shelf = cloudsAt(n * 87.0 + height.yzw * 0.12);
    vec3 deep = c0 * (0.32 + 0.36 * height.x + 0.12 * shelf);
    vec3 water = mix(deep, c0 * 2.15 + vec3(0.0, 0.095, 0.065), smoothstep(-0.047, 0.0, elevation + (shelf - 0.5) * 0.019));
    vec3 ground = mix(c1, c2, smoothstep(0.06, 0.3, elevation));
    // Drier ground in the subtropics, where the air sinks.
    float dry = 1.0 - smoothstep(0.0, 0.15, abs(abs(n.y) - 0.4) + 0.15 * height.x);
    ground = mix(ground, c2 * 1.25, dry * 0.6);
    ground *= 0.66 + 0.6 * shelf;
    ground = mix(ground, vec3(0.62, 0.54, 0.36), 0.38 * (1.0 - smoothstep(0.0, 0.012, abs(elevation))));
    float ice = smoothstep(0.8, 0.86, abs(n.y) + 0.12 * height.x);
    Surface s;
    s.albedo = mix(mix(water, ground, land), vec3(0.88, 0.92, 0.96), ice);
    s.normal = bumped(n, (groundSlope(height, vec4(0.0), 2.0) + 2.0 * height.yzw * 0.004) * land);
    s.emission = vec3(0.0);
    s.water = (1.0 - land) * (1.0 - ice);
    return s;
  }

  Surface iceSurface(vec3 n, float footprint) {
    vec4 height = surfaceField(0, n, footprint);
    vec4 fractures = surfaceField(1, n, footprint);
    vec4 craters = craterField(n, seed ^ 0x51a9u, footprint);
    float frost = cloudsAt(n * 73.0 + height.yzw * 0.16);
    float crack = pow(max(0.0, 1.0 - abs(fractures.x + (frost - 0.5) * 0.035)), 18.0);
    Surface s;
    s.albedo = mix(c1, c0, smoothstep(-0.3, 0.3, height.x + craters.x * 8.0));
    s.albedo = mix(s.albedo, c2, crack * 0.85) * (0.79 + 0.42 * frost);
    s.albedo *= clamp(1.0 + craters.x * 12.0, 0.78, 1.18);
    vec3 detail = 3.5 * height.yzw * 0.0022 - 5.0 * sign(fractures.x) * fractures.yzw * 0.0022 + craters.yzw * 0.2;
    s.normal = bumped(n, groundSlope(height, fractures, 2.2) + detail);
    s.emission = vec3(0.0);
    s.water = 0.0;
    return s;
  }

  // Where the clouds are over n: they drift slowly about the axis with the session clock.
  vec3 cloudFrame(vec3 n) {
    return turnAboutAxis(n, clock * 0.002);
  }

  float cloudDensity(float cover) {
    return cover + 0.3 * (clouds - 0.5);
  }

  float cloudAmount(float density) {
    return smoothstep(0.0, 0.3, density) * min(clouds * 1.5, 1.0);
  }

  // Cloud cover from 0 to 1. \`thickness\` and \`relief\` keep a full deck from reading as flat white fog from low
  // orbit: thicker cloud is brighter, and its tops are lit in relief.
  float cloudCover(vec3 n, float footprint, out float thickness, out vec3 relief) {
    vec3 q = cloudFrame(n);
    vec4 coarse = baked ? textureLod(bakedClouds, q, bakeLod(footprint)) : coarseClouds(q, footprint);
    vec4 cover = coarse + fbmRange(q * 3.0, seed ^ 9u, bakedOctaves(3.0), 16, footprint * 3.0);
    vec3 storm = q * 39.0 + 1.3 * cover.yzw;
    float curl = cloudsAt(storm);
    float detail = cloudsAt(storm * 3.6 + 2.7 * curl);
    float fine = 1.0 - smoothstep(0.002, 0.009, footprint);
    float erosion = (curl - 0.5) * 0.18 + (detail - 0.5) * 0.16 * fine;
    float density = cloudDensity(cover.x) + erosion;
    thickness = smoothstep(-0.05, 0.44, density + erosion);
    relief = bumped(n, 0.027 * cover.yzw);
    return cloudAmount(density);
  }

  // How much of the sunlight falling on the ground at n the clouds let through, from their coarse octaves
  // over the point where the sun's ray crosses the deck, softened as a shadow is.
  float cloudShadow(vec3 n, vec3 sun, float footprint) {
    const float DECK = 0.0015;
    const float DARKEST = 0.35;
    vec3 crossing = normalize(n + sun * (DECK / max(dot(n, sun), 0.1)));
    vec3 q = cloudFrame(crossing);
    float softened = max(footprint, 2.0 * BAKE_TEXEL);
    vec4 coarse = baked ? textureLod(bakedClouds, q, bakeLod(softened)) : coarseClouds(q, softened);
    return 1.0 - (1.0 - DARKEST) * cloudAmount(cloudDensity(coarse.x));
  }
`;
