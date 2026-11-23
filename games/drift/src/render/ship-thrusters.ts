import {
  AdditiveBlending,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  PointLight,
  ShaderMaterial,
} from "three";

import { LOG_DEPTH_FRAGMENT, LOG_DEPTH_FRAGMENT_PARS, LOG_DEPTH_VERTEX, LOG_DEPTH_VERTEX_PARS } from "./glsl.ts";

export type NozzleLayout = "standin" | "gltf";

export interface ThrusterInput {
  readonly clock: number;
  readonly thrust: number;
  readonly boostLevel: number;
  readonly pulseLevel: number;
  readonly warpStretch: number;
  readonly yawRate: number;
  readonly pitchRate: number;
  readonly rollRate: number;
}

interface NozzleSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
}

const STANDIN_NOZZLES: readonly [NozzleSpec, NozzleSpec] = [
  { x: -2.6, y: -0.05, z: 7.35, radius: 0.72 },
  { x: 2.6, y: -0.05, z: 7.35, radius: 0.72 },
];

// Measured directly from the rear engine bell rims of public/ship/spaceship.glb after scaling to 22m.
const GLTF_NOZZLES: readonly [NozzleSpec, NozzleSpec] = [
  { x: -3.57, y: -1.16, z: 9.85, radius: 1.38 },
  { x: 3.57, y: -1.16, z: 9.85, radius: 1.38 },
];

interface EngineUnit {
  readonly root: Group;
  readonly core: Mesh;
  readonly innerCone: Mesh;
  readonly outerCone: Mesh;
  readonly innerUniforms: {
    uTime: { value: number };
    uPower: { value: number };
    uCoreColor: { value: Color };
    uTailColor: { value: Color };
  };
  readonly outerUniforms: {
    uTime: { value: number };
    uPower: { value: number };
    uCoreColor: { value: Color };
    uTailColor: { value: Color };
  };
  readonly coreUniforms: {
    uPower: { value: number };
    uColor: { value: Color };
  };
  baseRadius: number;
}

interface RcsJet {
  readonly mesh: Mesh;
  readonly uniformPower: { value: number };
}

function makePlumeMaterial(opacityScale: number): {
  material: ShaderMaterial;
  uniforms: {
    uTime: { value: number };
    uPower: { value: number };
    uCoreColor: { value: Color };
    uTailColor: { value: Color };
  };
} {
  const uniforms = {
    uTime: { value: 0 },
    uPower: { value: 0 },
    uCoreColor: { value: new Color(1.0, 0.78, 0.45) },
    uTailColor: { value: new Color(1.0, 0.42, 0.12) },
  };
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      ${LOG_DEPTH_VERTEX_PARS}
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mvPos.xyz;
        vViewNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
        ${LOG_DEPTH_VERTEX}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOG_DEPTH_FRAGMENT_PARS}
      uniform float uTime;
      uniform float uPower;
      uniform vec3 uCoreColor;
      uniform vec3 uTailColor;
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      void main() {
        float along = clamp(vUv.y, 0.0, 1.0);
        float radial = pow(abs(dot(normalize(vViewNormal), normalize(-vViewPos))), 1.35);
        float tipFade = smoothstep(0.0, 0.14, along) * pow(1.0 - along, 1.65);
        float stream = 0.84 + 0.16 * sin(along * 18.0 - uTime * 28.0);
        float mach = 1.0 + 0.28 * pow(max(0.0, sin(along * 15.7 - uTime * 20.0)), 3.0) * smoothstep(0.15, 0.8, uPower);
        vec3 col = mix(uCoreColor, uTailColor, pow(along, 0.72));
        float alpha = radial * tipFade * stream * mach * uPower * ${opacityScale.toFixed(3)};
        gl_FragColor = vec4(col * alpha, 1.0);
        ${LOG_DEPTH_FRAGMENT}
      }
    `,
  });
  return { material, uniforms };
}

function makeCoreDiscMaterial(): {
  material: ShaderMaterial;
  uniforms: { uPower: { value: number }; uColor: { value: Color } };
} {
  const uniforms = {
    uPower: { value: 0 },
    uColor: { value: new Color(1.0, 0.72, 0.35) },
  };
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      ${LOG_DEPTH_VERTEX_PARS}
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        ${LOG_DEPTH_VERTEX}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOG_DEPTH_FRAGMENT_PARS}
      uniform float uPower;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        float glow = exp(-r * r * 3.8) * smoothstep(1.0, 0.25, r);
        float core = exp(-r * r * 14.0) * 0.85;
        vec3 col = mix(uColor, vec3(1.0, 0.98, 0.95), core * 0.65);
        gl_FragColor = vec4(col * (glow + core) * uPower, 1.0);
        ${LOG_DEPTH_FRAGMENT}
      }
    `,
  });
  return { material, uniforms };
}

function makeRcsMaterial(): { material: ShaderMaterial; uniformPower: { value: number } } {
  const uniformPower = { value: 0 };
  const material = new ShaderMaterial({
    uniforms: { uPower: uniformPower },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      ${LOG_DEPTH_VERTEX_PARS}
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        ${LOG_DEPTH_VERTEX}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOG_DEPTH_FRAGMENT_PARS}
      uniform float uPower;
      varying vec2 vUv;
      void main() {
        float along = clamp(vUv.y, 0.0, 1.0);
        float alpha = smoothstep(0.0, 0.15, along) * pow(1.0 - along, 1.8) * uPower * 0.75;
        gl_FragColor = vec4(vec3(0.75, 0.9, 1.0) * alpha, 1.0);
        ${LOG_DEPTH_FRAGMENT}
      }
    `,
  });
  return { material, uniformPower };
}

// Twin volumetric thruster plumes, nozzle cores, stern bounce light, and RCS puffs attached to `#attitude`.
export class ShipThrusters {
  readonly group = new Group();
  readonly #engines: [EngineUnit, EngineUnit];
  readonly #sternLight = new PointLight(0xffaa55, 0.5, 42, 1.5);
  readonly #rcsPortYaw: RcsJet;
  readonly #rcsStarboardYaw: RcsJet;
  readonly #rcsDorsalPitch: RcsJet;
  readonly #rcsVentralPitch: RcsJet;

  readonly #warmCore = new Color(1.0, 0.76, 0.42);
  readonly #warmTail = new Color(0.98, 0.36, 0.1);
  readonly #boostCore = new Color(1.0, 0.92, 0.75);
  readonly #boostTail = new Color(1.0, 0.62, 0.25);
  readonly #pulseCore = new Color(0.72, 0.94, 1.0);
  readonly #pulseTail = new Color(0.24, 0.64, 1.0);
  readonly #tmpCore = new Color();
  readonly #tmpTail = new Color();

  constructor() {
    // Open-ended tapered cone oriented along +Z from z=0 (wide mouth) to z=1 (narrow tail).
    const plumeGeometry = new CylinderGeometry(0.16, 1.0, 1.0, 24, 1, true);
    plumeGeometry.rotateX(Math.PI / 2);
    plumeGeometry.translate(0, 0, 0.5);

    const discGeometry = new CircleGeometry(1, 24);
    const units: EngineUnit[] = [];
    for (let i = 0; i < 2; i++) {
      const root = new Group();
      const coreMat = makeCoreDiscMaterial();
      const core = new Mesh(discGeometry, coreMat.material);
      core.position.z = 0.04;

      const innerMat = makePlumeMaterial(1.15);
      const innerCone = new Mesh(plumeGeometry, innerMat.material);
      innerCone.renderOrder = 2;

      const outerMat = makePlumeMaterial(0.45);
      const outerCone = new Mesh(plumeGeometry, outerMat.material);
      outerCone.renderOrder = 1;

      root.add(core, innerCone, outerCone);
      this.group.add(root);
      units.push({
        root,
        core,
        innerCone,
        outerCone,
        innerUniforms: innerMat.uniforms,
        outerUniforms: outerMat.uniforms,
        coreUniforms: coreMat.uniforms,
        baseRadius: 1.0,
      });
    }
    this.#engines = [units[0]!, units[1]!];

    this.#sternLight.position.set(0, -1.1, 12.2);
    this.group.add(this.#sternLight);

    const rcsGeometry = new CylinderGeometry(0.16, 0.03, 1.4, 10, 1, true);
    rcsGeometry.translate(0, 0.7, 0);
    const makeJet = (pos: [number, number, number], rotZ: number, rotX: number): RcsJet => {
      const mat = makeRcsMaterial();
      const mesh = new Mesh(rcsGeometry, mat.material);
      mesh.position.set(...pos);
      mesh.rotation.set(rotX, 0, rotZ);
      this.group.add(mesh);
      return { mesh, uniformPower: mat.uniformPower };
    };
    this.#rcsPortYaw = makeJet([-10.2, -0.35, 2.2], Math.PI / 2, 0);
    this.#rcsStarboardYaw = makeJet([10.2, -0.35, 2.2], -Math.PI / 2, 0);
    this.#rcsDorsalPitch = makeJet([0, 1.4, -7.8], 0, 0);
    this.#rcsVentralPitch = makeJet([0, -1.4, -7.8], Math.PI, 0);

    this.setNozzleLayout("standin");
  }

  setNozzleLayout(layout: NozzleLayout): void {
    const specs = layout === "gltf" ? GLTF_NOZZLES : STANDIN_NOZZLES;
    for (let i = 0; i < 2; i++) {
      const spec = specs[i]!;
      const unit = this.#engines[i]!;
      unit.root.position.set(spec.x, spec.y, spec.z);
      unit.baseRadius = spec.radius;
      unit.core.scale.setScalar(spec.radius * 0.95);
    }
    this.#sternLight.position.set(0, layout === "gltf" ? -1.1 : -0.1, layout === "gltf" ? 12.2 : 9.4);
  }

  update(input: ThrusterInput): void {
    const highEnergy = Math.min(1, Math.max(input.pulseLevel, input.warpStretch * 1.4));
    const thrust = Math.min(1, Math.max(0, input.thrust));

    this.#tmpCore.copy(this.#warmCore).lerp(this.#boostCore, input.boostLevel).lerp(this.#pulseCore, highEnergy);
    this.#tmpTail.copy(this.#warmTail).lerp(this.#boostTail, input.boostLevel).lerp(this.#pulseTail, highEnergy);

    const flicker = 0.95 + 0.05 * Math.sin(input.clock * 43.0) * Math.cos(input.clock * 29.0);
    const totalLength = (0.85 + 6.4 * thrust + 4.8 * input.boostLevel + 7.2 * highEnergy) * flicker;
    const widthScale = 0.72 + 0.28 * thrust + 0.22 * input.boostLevel + 0.28 * highEnergy;

    for (let i = 0; i < 2; i++) {
      const unit = this.#engines[i]!;
      // Turning right (+yawRate negative/positive): boost opposite side thruster subtly.
      const sideSign = i === 0 ? 1 : -1;
      const diffTurn = Math.max(0.72, Math.min(1.28, 1 + sideSign * input.yawRate * 0.35));
      const power = (0.18 + 0.88 * thrust + 0.48 * input.boostLevel + 0.65 * highEnergy) * diffTurn;
      const len = totalLength * (0.85 + 0.15 * diffTurn);
      const r = unit.baseRadius * widthScale;

      unit.innerCone.scale.set(r * 0.62, r * 0.62, len);
      unit.outerCone.scale.set(r * 0.98, r * 0.98, len * 1.35);

      unit.coreUniforms.uPower.value = 0.25 + 1.15 * power;
      unit.coreUniforms.uColor.value.copy(this.#tmpCore);

      unit.innerUniforms.uTime.value = input.clock;
      unit.innerUniforms.uPower.value = power;
      unit.innerUniforms.uCoreColor.value.copy(this.#tmpCore);
      unit.innerUniforms.uTailColor.value.copy(this.#tmpTail);

      unit.outerUniforms.uTime.value = input.clock + 1.3;
      unit.outerUniforms.uPower.value = power;
      unit.outerUniforms.uCoreColor.value.copy(this.#tmpCore);
      unit.outerUniforms.uTailColor.value.copy(this.#tmpTail);
    }

    this.#sternLight.color.copy(this.#tmpCore);
    this.#sternLight.intensity = (0.55 + 6.5 * thrust + 4.0 * input.boostLevel + 5.5 * highEnergy) * flicker;

    const rcsThreshold = 0.08;
    const portYaw =
      input.yawRate > rcsThreshold || input.rollRate > rcsThreshold
        ? Math.min(1, Math.max(input.yawRate, input.rollRate))
        : 0;
    const starYaw =
      input.yawRate < -rcsThreshold || input.rollRate < -rcsThreshold
        ? Math.min(1, Math.max(-input.yawRate, -input.rollRate))
        : 0;
    const dorsal = input.pitchRate < -rcsThreshold ? Math.min(1, -input.pitchRate) : 0;
    const ventral = input.pitchRate > rcsThreshold ? Math.min(1, input.pitchRate) : 0;

    this.#rcsPortYaw.uniformPower.value = portYaw;
    this.#rcsPortYaw.mesh.visible = portYaw > 0.02;
    this.#rcsStarboardYaw.uniformPower.value = starYaw;
    this.#rcsStarboardYaw.mesh.visible = starYaw > 0.02;
    this.#rcsDorsalPitch.uniformPower.value = dorsal;
    this.#rcsDorsalPitch.mesh.visible = dorsal > 0.02;
    this.#rcsVentralPitch.uniformPower.value = ventral;
    this.#rcsVentralPitch.mesh.visible = ventral > 0.02;
  }
}
