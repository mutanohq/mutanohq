import { BackSide, CustomBlending, type IUniform, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial } from "three";

import { LOG_DEPTH_FRAGMENT, LOG_DEPTH_FRAGMENT_PARS, LOG_DEPTH_VERTEX, LOG_DEPTH_VERTEX_PARS } from "../glsl.ts";
import { TURBULENCE } from "../turbulence.ts";
import { ATMOSPHERE_MARCH, ATMOSPHERE_PARS } from "./glsl/atmosphere.ts";
import { GIANT } from "./glsl/giant.ts";
import { PLANET_NOISE } from "./glsl/noise.ts";
import { FIELDS, SURFACES } from "./glsl/surfaces.ts";

// Both meshes are low-poly proxies drawn from inside out, so they cover the planet's disk from any distance,
// even from within them; the fragment shader traces the exact sphere.
const VERTEX = /* glsl */ `
  ${LOG_DEPTH_VERTEX_PARS}
  varying vec3 vViewPosition;
  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vViewPosition = view.xyz;
    gl_Position = projectionMatrix * view;
    ${LOG_DEPTH_VERTEX}
  }
`;

// Per-frame uniforms, set from the camera in float64 just before drawing. Lengths in the view frame are in
// planet radii; the atmosphere works in kilometres in the planet's own frame.
const VIEW_PARS = /* glsl */ `
  uniform vec3 centre;
  // The camera's height over the ground in radii, from float64, so a ray just above the surface stays exact.
  uniform float altitude;
  uniform mat3 viewToPlanet;
  uniform vec3 cameraKm;
  uniform vec3 sunDirection;
  uniform vec3 sunColor;
  uniform float radiusMetres;
  uniform float pixelAngle;
  uniform bool hasAtmosphere;
  uniform bool hasRing;
  uniform float ringInner;
  uniform float ringOuter;
  uniform vec3 ringSeedOffset;
  varying vec3 vViewPosition;

  // Surfaces are lit as albedo × sunColor, so sunColor stands for π times the sun's illuminance.
  const float ILLUMINANCE = 3.1415926536;
`;

const SURFACE_FRAGMENT = /* glsl */ `
  ${LOG_DEPTH_FRAGMENT_PARS}
  ${VIEW_PARS}
  ${PLANET_NOISE}
  ${TURBULENCE}
  ${ATMOSPHERE_PARS}
  ${ATMOSPHERE_MARCH}
  ${FIELDS}
  ${SURFACES}
  ${GIANT}

  // How steep the traced ground can be, as rise over run per unit of peak height, and the most steps a ray
  // takes to find it.
  const float STEEPEST = 40.0;
  const int TRACE_STEPS = 64;

  // The distance along the unit ray d, in radii, to the ground, or -1 where the ray passes it by. Without
  // relief the ground is the unit sphere. With it, the ray is marched between the sphere through the highest
  // peak and the datum sphere, which the ground never dips below: each step goes as far as the ground could
  // rise to meet it, and the last is refined between the points either side of the ground.
  float traceGround(vec3 d) {
    float b = dot(d, centre);
    vec3 across = centre - b * d;
    float acrossSquared = dot(across, across);
    // |centre|² - 1, from the float64 altitude, stays exact where the difference would cancel to nothing.
    float aboveDatum = altitude * (2.0 + altitude);
    float datumDiscriminant = 1.0 - acrossSquared;
    float datum = b > 0.0 && datumDiscriminant >= 0.0 ? aboveDatum / (b + sqrt(datumDiscriminant)) : -1.0;
    if (peak <= 0.0 || !baked) return datum;

    float top = 1.0 + peak;
    float topDiscriminant = top * top - acrossSquared;
    if (topDiscriminant < 0.0) return -1.0;
    float aboveTop = aboveDatum - peak * (2.0 + peak);
    float root = sqrt(topDiscriminant);
    if (aboveTop > 0.0 && b <= 0.0) return -1.0;
    float t = aboveTop > 0.0 ? aboveTop / (b + root) : 0.0;
    float end = datum > 0.0 ? datum : b + root;
    float slope = STEEPEST * peak;
    float lastT = t;
    float lastGap = 0.0;
    for (int i = 0; i < TRACE_STEPS; i++) {
      vec3 p = t * d - centre;
      float r = length(p);
      vec3 up = p / r;
      float gap = r - 1.0 - groundHeight(viewToPlanet * up, t * pixelAngle);
      if (gap <= 1e-7 * t) {
        // Interpolate only after crossing. Two positive gaps can round to
        // the same value at the limb, making the secant undefined.
        if (i == 0 || gap >= 0.0) return t;
        return lastT + (t - lastT) * lastGap / (lastGap - gap);
      }
      lastT = t;
      lastGap = gap;
      t += gap / (max(-dot(d, up), 0.0) + slope);
      if (t >= end) return datum;
    }
    return t;
  }

  // Ring shadow cast onto the planet surface & cloud tops along sunDirection toward the y = 0 ring plane.
  float ringHash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }

  float ringValNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(ringHash(i), ringHash(i + vec3(1, 0, 0)), f.x), mix(ringHash(i + vec3(0, 1, 0)), ringHash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(ringHash(i + vec3(0, 0, 1)), ringHash(i + vec3(1, 0, 1)), f.x), mix(ringHash(i + vec3(0, 1, 1)), ringHash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }

  float ringShadowOnPlanet(vec3 n, vec3 sun) {
    if (!hasRing || abs(sun.y) < 1e-4) return 1.0;
    float k = -n.y / sun.y;
    if (k <= 0.0) return 1.0;
    float r = length((n + sun * k).xz);
    if (r < ringInner || r > ringOuter) return 1.0;
    float fine = ringValNoise(vec3(r * 90.0, ringSeedOffset.x, ringSeedOffset.y));
    float coarse = 0.5 * ringValNoise(vec3(r * 9.0, ringSeedOffset.yz)) + 0.25 * ringValNoise(vec3(r * 18.27, ringSeedOffset.yz) + 17.1);
    float density = smoothstep(0.2, 0.55, coarse) * (0.55 + 0.45 * fine);
    float gap = smoothstep(0.0, 0.02, abs(fract(r * 2.1 + ringSeedOffset.z) - 0.5) - 0.03);
    float alpha = clamp(density * gap * 0.9, 0.0, 0.92);
    return 1.0 - alpha * 0.88;
  }

  void main() {
    vec3 d = normalize(vViewPosition);
    float t = traceGround(d);
    if (t < 0.0) discard;
    vec3 n = normalize(viewToPlanet * (t * d - centre));
    vec3 ray = viewToPlanet * d;
    // A pixel's width on the ground, stretched where the ground is seen edge-on.
    float footprint = t * pixelAngle / max(-dot(n, ray), 0.25);

    Surface s;
    #if SURFACE_KIND == 0
      s = rockySurface(n, footprint);
    #elif SURFACE_KIND == 1
      s = lavaSurface(n, footprint);
    #elif SURFACE_KIND == 2
      s = oceanSurface(n, footprint);
    #elif SURFACE_KIND == 3
      s = iceSurface(n, footprint);
    #else
      s.albedo = giantAlbedo(n, footprint);
      s.normal = n;
      s.emission = vec3(0.0);
      s.water = 0.0;
    #endif
    float cover = 0.0;
    if (clouds > 0.0) {
      float thickness;
      vec3 relief;
      // Follow the view ray to the deck so it moves against the coast below.
      vec3 top = normalize(n - ray * (0.0015 / max(-dot(n, ray), 0.14)));
      cover = cloudCover(top, footprint, thickness, relief);
      vec3 cloudLight = mix(vec3(0.36, 0.43, 0.54), vec3(1.0, 0.985, 0.96), thickness);
      s.albedo = mix(s.albedo, cloudLight, cover);
      s.normal = normalize(mix(s.normal, relief, cover));
      s.water *= 1.0 - cover;
    }

    float muSun = dot(n, sunDirection);
    vec3 sunlight = hasAtmosphere ? sunTransmittance(groundRadius, muSun) : vec3(smoothstep(-0.004, 0.004, muSun));
    sunlight *= sunColor;
    // Cloud and ring shadows fall on the planet, with cloud tops still catching direct starlight above the ground.
    float shade = clouds > 0.0 ? mix(cloudShadow(n, sunDirection, footprint), 1.0, cover) : 1.0;
    shade *= ringShadowOnPlanet(n, sunDirection);
    vec3 color = s.albedo * sunlight * shade * max(dot(s.normal, sunDirection), 0.0);
    // Sunglint off the sea, held under the bloom's threshold: from low orbit it spans hundreds of kilometres,
    // and brighter it would wash the whole view out.
    float glint = pow(max(dot(reflect(-sunDirection, s.normal), -ray), 0.0), 60.0);
    float fresnel = pow(1.0 - clamp(dot(-ray, n), 0.0, 1.0), 4.0);
    color += s.water * glint * sunlight * (0.42 + 1.6 * fresnel);
    color += s.emission;

    if (hasAtmosphere) {
      float tStart = max(raySphere(cameraKm, ray, topRadius).x, 0.0);
      float tEnd = t * radiusMetres / 1000.0;
      if (tEnd > tStart) {
        vec3 inscatter;
        vec3 transmittance;
        scatterAlong(cameraKm, ray, tStart, tEnd, sunDirection, inscatter, transmittance);
        color = color * transmittance + inscatter * sunColor * ILLUMINANCE;
      }
    }
    gl_FragColor = vec4(color, 1.0);

    // The traced point's own depth, in three's logarithmic convention, so rings and other bodies sort against
    // the true sphere rather than the proxy.
    #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
      gl_FragDepth = log2(1.0 - t * radiusMetres * d.z) * logDepthBufFC * 0.5;
    #endif
  }
`;

// The sky beyond the limb and above the ground: light scattered along rays that miss the planet, over a
// background dimmed by the air's transmittance. Its far side fails the depth test wherever the planet is.
const SHELL_FRAGMENT = /* glsl */ `
  ${LOG_DEPTH_FRAGMENT_PARS}
  ${VIEW_PARS}
  ${ATMOSPHERE_PARS}
  ${ATMOSPHERE_MARCH}

  void main() {
    vec3 ray = viewToPlanet * normalize(vViewPosition);
    vec2 top = raySphere(cameraKm, ray, topRadius);
    if (top.y <= 0.0) discard;
    float tEnd = top.y;
    float ground = raySphere(cameraKm, ray, groundRadius).x;
    if (ground > 0.0) tEnd = ground;
    vec3 inscatter;
    vec3 transmittance;
    scatterAlong(cameraKm, ray, max(top.x, 0.0), tEnd, sunDirection, inscatter, transmittance);
    gl_FragColor = vec4(inscatter * sunColor * ILLUMINANCE, 1.0 - dot(transmittance, vec3(1.0 / 3.0)));
    ${LOG_DEPTH_FRAGMENT}
  }
`;

export function surfaceMaterial(uniforms: Record<string, IUniform>): ShaderMaterial {
  return new ShaderMaterial({
    defines: { SURFACE_KIND: 0, HAS_BAKE: "false" },
    side: BackSide,
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: SURFACE_FRAGMENT,
  });
}

export function shellMaterial(uniforms: Record<string, IUniform>): ShaderMaterial {
  return new ShaderMaterial({
    side: BackSide,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: SHELL_FRAGMENT,
  });
}
