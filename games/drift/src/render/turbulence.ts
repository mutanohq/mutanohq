import { Data3DTexture, LinearFilter, RedFormat, RepeatWrapping } from "three";

import { createRandom } from "../universe/random.ts";

// One repeating lattice for clouds and hot gas. Hardware interpolation keeps
// each octave to one texture fetch, including inside the lens's ray march.
const SIDE = 64;
const values = new Uint8Array(SIDE ** 3);
const random = createRandom(0x71e2);
for (let i = 0; i < values.length; i++) {
  values[i] = Math.floor(random() * 256);
}
export const turbulence = new Data3DTexture(values, SIDE, SIDE, SIDE);
turbulence.format = RedFormat;
turbulence.wrapS = turbulence.wrapT = turbulence.wrapR = RepeatWrapping;
turbulence.minFilter = turbulence.magFilter = LinearFilter;
turbulence.needsUpdate = true;

export const TURBULENCE = /* glsl */ `
  uniform highp sampler3D turbulentField;
  float field(vec3 p) {
    return textureLod(turbulentField, (p + 0.5) / ${SIDE.toFixed(1)}, 0.0).r;
  }

  float cloudsAt(vec3 p) {
    return 0.52 * field(p) + 0.27 * field(p.yzx * 2.07 + 9.1)
      + 0.14 * field(p.zxy * 4.21 - 3.7) + 0.07 * field(p * 8.57);
  }
`;
