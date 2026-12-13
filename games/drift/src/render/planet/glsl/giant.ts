import { JETS, VORTICES } from "../params.ts";

// The banded cloud tops of gas and ice giants. A seeded sum of sines over latitude sets belts and zones, and
// its slope the jets that shear the clouds. Turbulence is carried along by those jets and by a curl-noise flow,
// and two copies of it, laid down half a cycle apart, are cross-faded so the shear never tears it apart
// (Neyret, "Advected Textures", SCA 2003). Vortices swirl it and tint their ovals. Needs SURFACES and
// PLANET_NOISE, plus TURBULENCE for the high clouds.
export const GIANT = /* glsl */ `
  uniform vec3 jets[${JETS}];
  uniform vec4 vortices[${VORTICES}];
  uniform float vortexTints[${VORTICES}];
  uniform float bandContrast;
  uniform float wind;

  // Seconds over which one copy of the turbulence is carried before it fades and is laid down afresh.
  const float FLOW_PERIOD = 20.0;
  // How fast the curl-noise flow moves the clouds, in radians per second per unit of flow.
  const float FLOW_SPEED = 0.00012;
  const float GIANT_ALBEDO = 0.75;

  float bandProfile(float latitude, out float slope) {
    float value = 0.0;
    slope = 0.0;
    for (int i = 0; i < ${JETS}; i++) {
      vec3 jet = jets[i];
      float angle = jet.x * latitude + jet.z;
      value += jet.y * sin(angle);
      slope += jet.y * jet.x * cos(angle);
    }
    return value;
  }

  vec3 vortexCentre(int i) {
    vec4 vortex = vortices[i];
    float slope;
    bandProfile(vortex.x, slope);
    // Storms ride their latitude's jet.
    float longitude = vortex.y + wind * slope * clock;
    return vec3(cos(vortex.x) * cos(longitude), sin(vortex.x), cos(vortex.x) * sin(longitude));
  }

  // A point's offset from a vortex's centre in its own frame, in units of its radius, wider east to west.
  vec2 vortexFrame(vec3 q, vec3 centre, float radius, out vec3 east, out vec3 north) {
    east = normalize(cross(vec3(0.0, 1.0, 0.0), centre));
    north = cross(centre, east);
    vec3 d = q - centre;
    return vec2(dot(d, east) / (2.0 * radius), dot(d, north) / radius);
  }

  // One copy of the turbulence, \`age\` seconds after it was laid down. The point is traced back along the flow
  // to where its cloud was then.
  float carriedTurbulence(vec3 n, float footprint, float age, float slope, uint layer, vec3 centres[${VORTICES}]) {
    vec3 q = turnAboutAxis(n, -wind * slope * age);
    vec4 potential = fbm(q * 5.0, layer ^ 0x5bd1e995u, 4, footprint * 5.0);
    // A standing swirl, then the flow's drift since the layer was laid down.
    q = normalize(q - cross(q, 5.0 * potential.yzw) * (0.012 + FLOW_SPEED * age));
    for (int i = 0; i < ${VORTICES}; i++) {
      float radius = vortices[i].z;
      if (radius <= 0.0) continue;
      vec3 east;
      vec3 north;
      vec2 local = vortexFrame(q, centres[i], radius, east, north);
      float reach = exp(-dot(local, local));
      float angle = vortices[i].w * reach * (1.0 + 0.03 * age);
      vec2 turned = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * local;
      q = normalize(q + east * (turned.x - local.x) * 2.0 * radius + north * (turned.y - local.y) * radius);
    }
    // Stretched east to west, the way jets draw clouds into streaks.
    vec3 streaked = vec3(q.x, q.y * 5.0, q.z);
    float flow = fbm(streaked * 5.0, layer, 16, footprint * 25.0).x;
    // Carry the thin, high clouds with the same jets and storms as the belts.
    float wisps = cloudsAt(streaked * 21.0 + flow * 3.0);
    float curls = cloudsAt(streaked * 67.0 + wisps * 3.0);
    return flow + (0.42 * wisps + 0.23 * curls - 0.325) * (1.0 - smoothstep(0.004, 0.025, footprint));
  }

  vec3 giantAlbedo(vec3 n, float footprint) {
    float latitude = asin(clamp(n.y, -1.0, 1.0));
    float slope;
    bandProfile(latitude, slope);
    vec3 centres[${VORTICES}];
    for (int i = 0; i < ${VORTICES}; i++) centres[i] = vortexCentre(i);

    float turbulence = 0.0;
    float energy = 0.0;
    for (int k = 0; k < 2; k++) {
      float cycle = clock / FLOW_PERIOD + 0.5 * float(k);
      float phase = fract(cycle);
      float weight = 1.0 - abs(2.0 * phase - 1.0);
      uint layer = seed + uint(floor(cycle)) * 0x9e3779b9u + uint(k) * 0x85ebca6bu;
      turbulence += weight * carriedTurbulence(n, footprint, phase * FLOW_PERIOD, slope, layer, centres);
      energy += weight * weight;
    }
    // Cross-fading two independent fields would dim the contrast halfway; rescale to keep its variance.
    turbulence /= sqrt(max(energy, 0.25));

    float unused;
    float profile = bandProfile(latitude + 0.12 * turbulence, unused);
    float zone = smoothstep(-0.4, 0.4, profile * bandContrast * 2.0 + 0.5 * turbulence);
    vec3 albedo = mix(c1 * 0.58, c0 * 1.07, zone);
    // Pale filaments where the turbulence folds, as in Juno's close-ups.
    albedo = mix(albedo, c2, pow(max(0.0, 1.0 - abs(turbulence)), 8.0) * 0.49);
    albedo *= 0.88 + 0.52 * turbulence;

    for (int i = 0; i < ${VORTICES}; i++) {
      float radius = vortices[i].z;
      if (radius <= 0.0) continue;
      vec3 east;
      vec3 north;
      float rho = length(vortexFrame(n, centres[i], radius, east, north) * (1.0 + 0.15 * turbulence));
      float tint = vortexTints[i];
      vec3 storm = tint < 0.5 ? c2 : tint < 1.5 ? vec3(0.62, 0.3, 0.17) : c1 * 0.45;
      float core = 1.0 - smoothstep(0.55, 1.0, rho);
      float collar = smoothstep(0.8, 1.05, rho) * (1.0 - smoothstep(1.05, 1.5, rho));
      albedo = mix(albedo, storm * (0.9 + 0.2 * turbulence), core * 0.9);
      albedo = mix(albedo, c0 * 1.1, collar * 0.35);
    }
    // The poles are hazier and darker. The palette is a tint: cloud tops reflect about half the light, which
    // also keeps a sunlit giant below the bloom's threshold, so its limb is what glows.
    return albedo * mix(1.0, 0.7, smoothstep(0.75, 1.0, abs(n.y))) * GIANT_ALBEDO;
  }
`;
