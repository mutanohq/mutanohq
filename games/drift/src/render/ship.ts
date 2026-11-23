import {
  AmbientLight,
  BackSide,
  Box3,
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Euler,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  PMREMGenerator,
  Quaternion,
  Scene,
  Shape,
  SphereGeometry,
  Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import type { WarpPhase } from "../flight/warp.ts";
import type { ShipLight } from "./ship-light.ts";
import { ShipThrusters } from "./ship-thrusters.ts";

// Grounded chase camera distance: steady so loading near a planet never pushes the camera away.
const CHASE_DISTANCE = 26;
const CHASE_HEIGHT = 6.5;
const CHASE_RATE = 4.5;
const ORBIT_RATE = 10;
const ORBIT_MIN_ZOOM = 0.55;
const ORBIT_MAX_ZOOM = 5.5;
const BASE_FOV = 66;
const FOV_RATE = 4;

// How far the ship banks into a turn: radians of roll per radian per second of yaw, and the most.
const BANK_PER_YAW = 0.55;
const MAX_BANK = 0.7;
const PITCH_PER_PITCH = 0.25;
const MAX_PITCH = 0.25;
const ATTITUDE_RATE = 3.5;
// Engine glow, as a factor on each glowing material's own emissive strength, at idle and at full thrust.
const ENGINE_IDLE = 0.15;
const ENGINE_FULL = 2.8;
const THRUST_RATE = 2.5;
// The ship's length in metres, nose to engines; the model is scaled to it.
const SHIP_LENGTH = 22;
const MODEL_TURN = Math.PI;
const SUN_INTENSITY = 5.5;
const BROAD_INTENSITY = 3.2;
const PLANET_BOUNCE_INTENSITY = 1.6;
// Minimal baseline fill so unlit geometry drops toward true deep-space darkness.
const FILL_INTENSITY = 0.012;
const IBL_UPDATE_INTERVAL = 0.25;

export type CameraMode = "chase" | "orbit" | "cockpit";

export interface ShipFrame {
  // The ship's heading, rotating the camera frame (forward −Z, up +Y) into the world.
  readonly heading: Quaternion;
  readonly dt: number;
  readonly clock: number;
  // From 0 (drifting) to 1 (pushing hardest).
  readonly thrust: number;
  readonly boostLevel: number;
  readonly pulseLevel: number;
  readonly supercruiseLevel: number;
  readonly light: ShipLight | null;
  readonly boost: boolean;
  readonly pulse: boolean;
  // Interstellar hyperdrive phase, progress [0, 1], and visual stretch factor [0, 1].
  readonly warpPhase: WarpPhase;
  readonly warpProgress: number;
  readonly warpStretch: number;
  // Free-orbit / cockpit-look deltas in radians.
  readonly orbitYaw: number;
  readonly orbitPitch: number;
  readonly cameraZoom: number;
  readonly orbiting: boolean;
}

interface Glow {
  readonly material: MeshStandardMaterial;
  readonly base: number;
}

// A plain hull shown until the real model loads.
function standInHull(engineMaterial: MeshStandardMaterial): Group {
  const hull = new MeshStandardMaterial({ color: 0xe8eaec, metalness: 0.35, roughness: 0.36 });
  const trim = new MeshStandardMaterial({ color: 0x3a3f46, metalness: 0.7, roughness: 0.3 });
  const glass = new MeshStandardMaterial({ color: 0x0b1118, metalness: 0.95, roughness: 0.06 });
  const group = new Group();
  const add = (mesh: Mesh, position: [number, number, number], rotation: [number, number, number] = [0, 0, 0]) => {
    mesh.position.set(...position);
    mesh.rotation.set(...rotation);
    group.add(mesh);
    return mesh;
  };

  // The ship points along −Z, like the camera.
  const body = add(new Mesh(new ConeGeometry(1.6, 13, 6, 1), hull), [0, 0, -2.5], [-Math.PI / 2, 0, 0]);
  body.scale.set(1.25, 1, 0.62);
  add(new Mesh(new BoxGeometry(3.6, 1.5, 5.5), hull), [0, 0, 5.2]);
  add(new Mesh(new SphereGeometry(1, 20, 12), glass), [0, 0.75, -1.8]).scale.set(0.85, 0.55, 2.2);
  add(new Mesh(new BoxGeometry(3.8, 0.35, 5.6), trim), [0, -0.8, 5.2]);

  const wingShape = new Shape();
  wingShape.moveTo(0, -2.5);
  wingShape.lineTo(7.5, 2.4);
  wingShape.lineTo(7.5, 4.6);
  wingShape.lineTo(0, 5.4);
  const wing = new ExtrudeGeometry(wingShape, {
    depth: 0.32,
    bevelEnabled: true,
    bevelSize: 0.08,
    bevelThickness: 0.08,
  });
  for (const side of [1, -1]) {
    const mesh = add(new Mesh(wing, hull), [side * 1.4, -0.1, 0], [Math.PI / 2, 0, 0]);
    mesh.scale.x = side;
    add(new Mesh(new BoxGeometry(0.25, 1.6, 2.4), trim), [side * 8.7, 0.5, 3.6]);
    add(new Mesh(new CylinderGeometry(0.85, 1, 5.2, 16), hull), [side * 2.6, -0.05, 4.6], [Math.PI / 2, 0, 0]);
    add(
      new Mesh(new CylinderGeometry(0.7, 0.7, 0.2, 16), engineMaterial),
      [side * 2.6, -0.05, 7.25],
      [Math.PI / 2, 0, 0],
    );
  }
  return group;
}

// Analytical reflection rig converted into a PMREM cubemap so metallic and glass hull parts catch the
// real local star, nearby planet hemisphere, or black-hole disk.
class ReflectionRig {
  readonly #scene = new Scene();
  readonly #starMat = new MeshBasicMaterial({ color: 0xffffff });
  readonly #starPatch = new Mesh(new SphereGeometry(6, 12, 8), this.#starMat);
  readonly #planetMat = new MeshBasicMaterial({ color: 0x000000 });
  readonly #planetPatch = new Mesh(new SphereGeometry(24, 14, 10), this.#planetMat);
  #pmrem: PMREMGenerator | null = null;
  #target: WebGLRenderTarget | null = null;
  #elapsed = Infinity;

  constructor() {
    const dome = new Mesh(new SphereGeometry(60, 16, 12), new MeshBasicMaterial({ color: 0x03050a, side: BackSide }));
    this.#scene.add(dome, new AmbientLight(0x05070e, 0.4), this.#starPatch, this.#planetPatch);
  }

  update(renderer: WebGLRenderer, targetScene: Scene, light: ShipLight | null, dt: number): void {
    this.#elapsed += dt;
    if (this.#elapsed < IBL_UPDATE_INTERVAL && this.#target !== null) {
      return;
    }
    this.#elapsed = 0;
    if (!this.#pmrem) {
      this.#pmrem = new PMREMGenerator(renderer);
      this.#pmrem.compileEquirectangularShader();
    }
    if (light) {
      const intensity = light.strength * (light.broad ? 1.8 : 4.2 * light.eclipse);
      this.#starPatch.visible = intensity > 0.01;
      this.#starPatch.position.set(light.direction[0] * 40, light.direction[1] * 40, light.direction[2] * 40);
      this.#starPatch.scale.setScalar(light.broad ? 3.5 : 1);
      this.#starMat.color.setRGB(light.color[0] * intensity, light.color[1] * intensity, light.color[2] * intensity);

      if (light.planetShine) {
        const s = light.planetShine.strength * 2.4;
        this.#planetPatch.visible = true;
        this.#planetPatch.position.set(
          light.planetShine.direction[0] * 38,
          light.planetShine.direction[1] * 38,
          light.planetShine.direction[2] * 38,
        );
        this.#planetMat.color.setRGB(
          light.planetShine.color[0] * s,
          light.planetShine.color[1] * s,
          light.planetShine.color[2] * s,
        );
      } else {
        this.#planetPatch.visible = false;
      }
    } else {
      this.#starPatch.visible = false;
      this.#planetPatch.visible = false;
    }

    const next = this.#pmrem.fromScene(this.#scene, 0.04);
    this.#target?.dispose();
    this.#target = next;
    targetScene.environment = next.texture;
  }
}

// The pilot's ship, drawn in its own scene after the black-hole pass so the lens never bends it, and the
// camera that chases or orbits it.
export class ShipView {
  readonly scene = new Scene();
  // The camera's rotation this frame; the camera itself stays at the origin with everything else drawn
  // around it.
  readonly cameraRotation = new Quaternion();
  #mode: CameraMode = "chase";
  #baseFov = BASE_FOV;
  #maxOrbitZoom = ORBIT_MAX_ZOOM;
  #fov = BASE_FOV;
  #speedPullback = 0;
  readonly #craft = new Group();
  readonly #attitude = new Group();
  readonly #thrusters = new ShipThrusters();
  readonly #warmEmissive = new Color(1.0, 0.72, 0.35);
  readonly #boostEmissive = new Color(1.0, 0.9, 0.7);
  readonly #pulseEmissive = new Color(0.55, 0.88, 1.0);
  readonly #tmpEmissive = new Color();
  #model: Object3D;
  #glows: Glow[];
  readonly #sun = new DirectionalLight(0xffffff, 0);
  readonly #planetBounce = new DirectionalLight(0xffffff, 0);
  readonly #fill = new HemisphereLight(0x8fa6c8, 0x05070c, FILL_INTENSITY);
  readonly #broad = new HemisphereLight(0xffffff, 0x000000, 0);
  readonly #chaseRotation = new Quaternion();
  readonly #orbitQuat = new Quaternion();
  readonly #orbitEuler = new Euler(0, 0, 0, "YXZ");
  readonly #previous = new Quaternion();
  readonly #ibl = new ReflectionRig();
  #initialized = false;
  #bank = 0;
  #pitch = 0;
  #thrust = 0;
  #orbitYaw = 0;
  #orbitPitch = 0;
  #targetOrbitYaw = 0;
  #targetOrbitPitch = 0;
  #orbitZoom = 1;
  #targetOrbitZoom = 1;

  constructor() {
    const engine = new MeshStandardMaterial({
      color: 0x000000,
      emissive: new Color(0.55, 0.8, 1),
      emissiveIntensity: 3,
    });
    this.#glows = [{ material: engine, base: engine.emissiveIntensity }];
    this.#model = standInHull(engine);
    this.#attitude.add(this.#model, this.#thrusters.group);
    this.#craft.add(this.#attitude);
    this.scene.add(this.#craft, this.#sun, this.#planetBounce, this.#fill, this.#broad);
    this.#sun.target = this.#craft;
    this.#planetBounce.target = this.#craft;
  }

  get mode(): CameraMode {
    return this.#mode;
  }

  get fov(): number {
    return this.#fov;
  }

  setBaseFov(fov: number): void {
    this.#baseFov = Math.min(85, Math.max(50, fov));
  }

  setMaxOrbitZoom(max: number): void {
    this.#maxOrbitZoom = Math.max(ORBIT_MIN_ZOOM, max);
    if (this.#targetOrbitZoom > this.#maxOrbitZoom) {
      this.#targetOrbitZoom = this.#maxOrbitZoom;
    }
  }

  toggleCockpit(): void {
    this.#mode = this.#mode === "cockpit" ? (this.hasOrbitOffset ? "orbit" : "chase") : "cockpit";
  }

  setOrbitMode(active: boolean): void {
    if (this.#mode === "cockpit") {
      return;
    }
    this.#mode = active || this.hasOrbitOffset ? "orbit" : "chase";
  }

  recenter(): void {
    this.#targetOrbitYaw = 0;
    this.#targetOrbitPitch = 0;
    this.#targetOrbitZoom = 1;
    if (this.#mode === "orbit") {
      this.#mode = "chase";
    }
  }

  private get hasOrbitOffset(): boolean {
    return (
      Math.abs(this.#targetOrbitYaw) > 0.01 ||
      Math.abs(this.#targetOrbitPitch) > 0.01 ||
      Math.abs(this.#targetOrbitZoom - 1) > 0.02
    );
  }

  // Swaps the stand-in hull for the glTF model at `url` once it loads; the stand-in stays if loading fails.
  async loadModel(url: string): Promise<void> {
    const model = (await new GLTFLoader().loadAsync(url)).scene;
    const fitted = new Group();
    fitted.add(model);
    model.rotation.y = MODEL_TURN;
    model.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(model);
    model.position.copy(bounds.getCenter(new Vector3())).negate();
    fitted.scale.setScalar(SHIP_LENGTH / bounds.getSize(new Vector3()).z);
    const glows: Glow[] = [];
    model.traverse((node) => {
      if (node instanceof Mesh && node.material instanceof MeshStandardMaterial && node.material.emissiveMap) {
        glows.push({ material: node.material, base: node.material.emissiveIntensity });
      }
    });
    this.#attitude.remove(this.#model);
    this.#model = fitted;
    this.#attitude.add(fitted);
    this.#glows = glows;
    this.#thrusters.setNozzleLayout("gltf");
  }

  updateEnvironment(renderer: WebGLRenderer, light: ShipLight | null, dt: number): void {
    this.#ibl.update(renderer, this.scene, light, dt);
  }

  update(frame: ShipFrame): void {
    const { heading, dt } = frame;
    if (!this.#initialized) {
      this.#chaseRotation.copy(heading);
      this.cameraRotation.copy(heading);
      this.#previous.copy(heading);
      this.#initialized = true;
    }

    // The turn since last frame, in the ship's own axes, sets how far it banks and pitches.
    const delta = this.#previous.clone().invert().multiply(heading);
    const angle = 2 * Math.acos(Math.min(1, Math.abs(delta.w)));
    const sign = delta.w < 0 ? -1 : 1;
    const scale = angle > 1e-9 && dt > 0 ? (sign * angle) / Math.sin(angle / 2) / dt : 0;
    const yawRate = delta.y * scale;
    const pitchRate = delta.x * scale;
    const rollRate = delta.z * scale;
    this.#previous.copy(heading);
    const settle = 1 - Math.exp(-ATTITUDE_RATE * dt);
    const clamp = (value: number, limit: number): number => Math.max(-limit, Math.min(limit, value));
    const idleBlend = Math.max(0, 1 - frame.thrust * 1.4 - frame.warpStretch * 2);
    const floatRoll = Math.sin(frame.clock * 0.72) * 0.012 * idleBlend;
    const floatX = Math.sin(frame.clock * 0.55) * 0.08 * idleBlend;
    const floatY = Math.cos(frame.clock * 0.85) * 0.07 * idleBlend;
    const chargeVibration =
      frame.warpPhase === "charge" ? frame.warpProgress * frame.warpProgress * 0.75 : frame.warpStretch * 0.9;
    const vib = Math.min(1, frame.boostLevel * 0.45 + chargeVibration + frame.pulseLevel * 0.25);
    const vibY = Math.sin(frame.clock * 58.0) * 0.045 * vib;
    const vibX = Math.cos(frame.clock * 47.0) * 0.035 * vib;

    this.#bank += (clamp(yawRate * BANK_PER_YAW, MAX_BANK) - this.#bank) * settle;
    this.#pitch += (clamp(pitchRate * PITCH_PER_PITCH, MAX_PITCH) - this.#pitch) * settle;
    this.#attitude.quaternion.setFromEuler(new Euler(this.#pitch, 0, this.#bank + floatRoll, "XZY"));
    this.#attitude.position.set(floatX + vibX, floatY + vibY, 0);

    this.#thrust += (frame.thrust - this.#thrust) * (1 - Math.exp(-THRUST_RATE * dt));
    const highEnergy = Math.min(1, Math.max(frame.pulseLevel, frame.warpStretch * 1.4));
    this.#tmpEmissive
      .copy(this.#warmEmissive)
      .lerp(this.#boostEmissive, frame.boostLevel)
      .lerp(this.#pulseEmissive, highEnergy);
    const glow = ENGINE_IDLE + (ENGINE_FULL - ENGINE_IDLE) * this.#thrust + 0.85 * highEnergy;
    for (const { material, base } of this.#glows) {
      material.emissive.copy(this.#tmpEmissive);
      material.emissiveIntensity = base * glow;
    }

    this.#thrusters.update({
      clock: frame.clock,
      thrust: this.#thrust,
      boostLevel: frame.boostLevel,
      pulseLevel: frame.pulseLevel,
      warpStretch: frame.warpStretch,
      yawRate,
      pitchRate,
      rollRate,
    });

    if (frame.orbitYaw !== 0 || frame.orbitPitch !== 0) {
      this.#targetOrbitYaw += frame.orbitYaw;
      this.#targetOrbitPitch = clamp(this.#targetOrbitPitch + frame.orbitPitch, 1.45);
      if (this.#mode === "chase") {
        this.#mode = "orbit";
      }
    }
    if (frame.cameraZoom !== 1 && this.#mode !== "cockpit") {
      this.#targetOrbitZoom = Math.min(
        this.#maxOrbitZoom,
        Math.max(ORBIT_MIN_ZOOM, this.#targetOrbitZoom * frame.cameraZoom),
      );
      if (this.#mode === "chase") {
        this.#mode = "orbit";
      }
    } else if (frame.orbiting && this.#mode === "chase") {
      this.#mode = "orbit";
    }

    if (this.#mode === "cockpit") {
      this.#targetOrbitYaw = clamp(this.#targetOrbitYaw, 1.9);
      this.#targetOrbitPitch = clamp(this.#targetOrbitPitch, 1.2);
    }

    const orbitBlend = 1 - Math.exp(-ORBIT_RATE * dt);
    this.#orbitYaw += (this.#targetOrbitYaw - this.#orbitYaw) * orbitBlend;
    this.#orbitPitch += (this.#targetOrbitPitch - this.#orbitPitch) * orbitBlend;
    this.#orbitZoom += (this.#targetOrbitZoom - this.#orbitZoom) * orbitBlend;

    // Cinematic Hyperdrive choreography: slow FOV build/shrink -> explosive boom & sprint -> looming emergence.
    const smooth01 = (v: number): number => {
      const t = Math.min(1, Math.max(0, v));
      return t * t * (3 - 2 * t);
    };
    let warpPullback = 0;
    let warpFov = 0;
    if (frame.warpPhase === "charge") {
      const p = Math.pow(Math.min(1, Math.max(0, frame.warpProgress)), 1.35);
      warpPullback = 24 * p;
      warpFov = 24 * p;
    } else if (frame.warpPhase === "transit") {
      const p = smooth01(frame.warpProgress);
      const dashKick = Math.exp(-frame.warpProgress * 4.5);
      warpPullback = 24 + 54 * dashKick - 2 * p;
      warpFov = 52 - 18 * p;
    } else if (frame.warpPhase === "exit") {
      const inv = 1 - smooth01(frame.warpProgress / 0.55);
      warpPullback = 24 * inv;
      warpFov = 34 * inv;
    }
    const camRate =
      frame.warpPhase === "transit"
        ? 13
        : frame.warpPhase === "charge"
          ? 3.2
          : frame.warpPhase === "exit"
            ? 5.5
            : FOV_RATE;
    const targetPullback =
      frame.boostLevel * 3.8 + frame.pulseLevel * 8.5 + frame.supercruiseLevel * 4.0 + warpPullback;
    this.#speedPullback += (targetPullback - this.#speedPullback) * (1 - Math.exp(-camRate * dt));
    const targetFov =
      this.#baseFov + frame.boostLevel * 4.0 + frame.pulseLevel * 10.0 + frame.supercruiseLevel * 6.0 + warpFov;
    this.#fov += (targetFov - this.#fov) * (1 - Math.exp(-camRate * dt));

    this.#chaseRotation.slerp(heading, 1 - Math.exp(-CHASE_RATE * dt));
    this.#orbitEuler.set(this.#orbitPitch, this.#orbitYaw, 0, "YXZ");
    this.#orbitQuat.setFromEuler(this.#orbitEuler);

    if (this.#mode === "cockpit") {
      this.cameraRotation.copy(heading).multiply(this.#orbitQuat);
      this.#craft.visible = false;
      return;
    }

    this.cameraRotation.copy(this.#chaseRotation).multiply(this.#orbitQuat);
    this.#craft.visible = true;
    this.#craft.quaternion.copy(heading);

    const chaseDist = (CHASE_DISTANCE + this.#speedPullback) * this.#orbitZoom;
    const orbitWeight = clamp(Math.hypot(this.#orbitYaw, this.#orbitPitch) * 1.5 + Math.abs(this.#orbitZoom - 1), 1);
    const verticalOffset = CHASE_HEIGHT * (1 - 0.85 * orbitWeight);
    this.#craft.position.set(0, -verticalOffset, -chaseDist).applyQuaternion(this.cameraRotation);

    const light = frame.light;
    this.#sun.intensity = light && !light.broad ? SUN_INTENSITY * light.strength * light.eclipse : 0;
    this.#broad.intensity = light?.broad ? BROAD_INTENSITY * light.strength : 0;
    if (light) {
      this.#sun.color.setRGB(...light.color);
      this.#sun.position.copy(this.#craft.position).add(new Vector3(...light.direction).multiplyScalar(100));
      this.#broad.color.setRGB(...light.color);
      // A hemisphere light shines from the direction of its position.
      this.#broad.position.set(...light.direction);
      if (light.planetShine) {
        this.#planetBounce.intensity = PLANET_BOUNCE_INTENSITY * light.planetShine.strength;
        this.#planetBounce.color.setRGB(...light.planetShine.color);
        this.#planetBounce.position
          .copy(this.#craft.position)
          .add(new Vector3(...light.planetShine.direction).multiplyScalar(100));
      } else {
        this.#planetBounce.intensity = 0;
      }
    } else {
      this.#planetBounce.intensity = 0;
    }
  }
}
