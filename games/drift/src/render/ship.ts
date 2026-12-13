import {
  Color,
  DirectionalLight,
  Euler,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PMREMGenerator,
  Quaternion,
  Scene,
  SphereGeometry,
  Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";

import { CameraAxis, lensMagnification } from "../flight/framing.ts";
import type { WarpPhase } from "../flight/warp.ts";
import { Cockpit } from "./cockpit.ts";
import { surveyShip } from "./hull.ts";
import { sameReflections, type ShipLight } from "./ship-light.ts";
import { ShipThrusters } from "./ship-thrusters.ts";

// Grounded chase camera distance: steady so loading near a planet never pushes the camera away.
const CHASE_DISTANCE = 42;
const CHASE_HEIGHT = 11.8;
const CHASE_RATE = 8;
const ORBIT_MIN_ZOOM = 0.55;
const ORBIT_MAX_ZOOM = 5.5;
const LENS_SHARE = 0.3;
const COCKPIT_LENS_GAIN = 0.45;
const BASE_FOV = 66;
const FOV_RATE = 4;

// How far the ship banks into a turn: radians of roll per radian per second of yaw, and the most.
const BANK_PER_YAW = 0.4;
const MAX_BANK = 0.55;
const PITCH_PER_PITCH = 0.14;
const MAX_PITCH = 0.25;
const ATTITUDE_RATE = 6;
// Engine glow, as a factor on each glowing material's own emissive strength, at idle and at full thrust.
const ENGINE_IDLE = 0.036;
const ENGINE_FULL = 2.8;
const THRUST_RATE = 2.5;
const SUN_INTENSITY = 5.5;
const BROAD_INTENSITY = 1.45;
const PLANET_BOUNCE_INTENSITY = 1.6;
const IBL_UPDATE_INTERVAL = 0.25;

export type CameraMode = "chase" | "orbit" | "cockpit";

export interface ShipFrame {
  readonly holeRadii: number;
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
  #lastLight: ShipLight | null = null;

  constructor() {
    this.#scene.add(this.#starPatch, this.#planetPatch);
  }

  update(renderer: WebGLRenderer, targetScene: Scene, light: ShipLight | null, dt: number): void {
    this.#elapsed += dt;
    if (this.#elapsed < IBL_UPDATE_INTERVAL && this.#target !== null) {
      return;
    }
    this.#elapsed = 0;
    // Rebuilding the filtered cubemap while the light stands still interrupts steady camera pans.
    if (this.#target && sameReflections(this.#lastLight, light)) {
      return;
    }
    this.#lastLight = light;
    if (!this.#pmrem) {
      this.#pmrem = new PMREMGenerator(renderer);
      this.#pmrem.compileEquirectangularShader();
    }
    if (light) {
      const intensity = light.strength * (light.broad ? 1.8 : 4.2) * light.eclipse;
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
  readonly #cockpit = new Cockpit();
  readonly #attitude = new Group();
  readonly #thrusters = new ShipThrusters();
  readonly #warmEmissive = new Color(1.0, 0.72, 0.35);
  readonly #boostEmissive = new Color(1.0, 0.9, 0.7);
  readonly #pulseEmissive = new Color(0.55, 0.88, 1.0);
  readonly #tmpEmissive = new Color();
  readonly #glows: Glow[];
  readonly #sun = new DirectionalLight(0xffffff, 0);
  readonly #planetBounce = new DirectionalLight(0xffffff, 0);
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
  readonly #yaw = new CameraAxis();
  readonly #tilt = new CameraAxis();
  readonly #logZoom = new CameraAxis();
  #magnification = 1;

  constructor() {
    const engine = new MeshStandardMaterial({
      color: 0x000000,
      emissive: new Color(0.55, 0.8, 1),
      emissiveIntensity: 3,
    });
    this.#glows = [{ material: engine, base: engine.emissiveIntensity }];
    this.#attitude.add(surveyShip(engine), this.#thrusters.group);
    this.#craft.add(this.#attitude);
    this.scene.add(this.#craft, this.#cockpit, this.#sun, this.#planetBounce, this.#broad);
    this.#sun.target = this.#craft;
    this.#planetBounce.target = this.#craft;
  }

  get mode(): CameraMode {
    return this.#mode;
  }

  get #worldMagnification(): number {
    // Add to the focal length so the cockpit's gain tapers from 45% to
    // 16% as the black-hole lens reaches 2.85x. The cabin has its own camera.
    return this.#magnification + (this.#mode === "cockpit" ? COCKPIT_LENS_GAIN : 0);
  }

  get fov(): number {
    // Split the wheel travel between the lens and the chase distance. The
    // ship keeps its zoom range while the sky opens up behind it.
    const lens = this.#mode === "cockpit" ? 1 : Math.exp(LENS_SHARE * this.#logZoom.value);
    return (Math.atan((Math.tan((this.#fov * Math.PI) / 360) * lens) / this.#worldMagnification) * 360) / Math.PI;
  }

  setBaseFov(fov: number): void {
    this.#baseFov = Math.min(85, Math.max(50, fov));
  }

  setMaxOrbitZoom(max: number): void {
    this.#maxOrbitZoom = Math.max(ORBIT_MIN_ZOOM, max);
    this.#logZoom.target = Math.min(this.#logZoom.target, Math.log(this.#maxOrbitZoom));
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
    this.#yaw.recenterYaw();
    this.#tilt.target = 0;
    this.#logZoom.target = 0;
    if (this.#mode === "orbit") {
      this.#mode = "chase";
    }
  }

  private get hasOrbitOffset(): boolean {
    return (
      Math.abs(this.#yaw.target) > 0.01 || Math.abs(this.#tilt.target) > 0.01 || Math.abs(this.#logZoom.target) > 0.02
    );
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
      this.#magnification = lensMagnification(frame.holeRadii);
      this.#fov = this.#baseFov;
    }

    // The turn since last frame, in the ship's own axes, sets how far it banks and pitches.
    const delta = this.#previous.invert().multiply(heading);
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
    this.#attitude.rotation.set(this.#pitch, 0, this.#bank + floatRoll, "XZY");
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
      this.#yaw.target += frame.orbitYaw / this.#worldMagnification;
      this.#tilt.target = clamp(this.#tilt.target + frame.orbitPitch / this.#worldMagnification, 1.45);
      if (this.#mode === "chase") {
        this.#mode = "orbit";
      }
    }
    if (frame.cameraZoom !== 1 && this.#mode !== "cockpit") {
      this.#logZoom.target = Math.min(
        Math.log(this.#maxOrbitZoom),
        Math.max(Math.log(ORBIT_MIN_ZOOM), this.#logZoom.target + Math.log(frame.cameraZoom)),
      );
      if (this.#mode === "chase") {
        this.#mode = "orbit";
      }
    } else if (frame.orbiting && this.#mode === "chase") {
      this.#mode = "orbit";
    }

    if (this.#mode === "cockpit") {
      this.#yaw.target = clamp(this.#yaw.target, 1.9);
      this.#tilt.target = clamp(this.#tilt.target, 1.2);
    }

    this.#yaw.advance(dt);
    this.#tilt.advance(dt);
    this.#logZoom.advance(dt);
    this.#magnification += (lensMagnification(frame.holeRadii) - this.#magnification) * (1 - Math.exp(-3 * dt));

    // Cinematic Hyperdrive choreography: slow FOV build/shrink -> explosive boom & sprint -> looming emergence.
    const smooth01 = (v: number): number => {
      const t = Math.min(1, Math.max(0, v));
      return t * t * (3 - 2 * t);
    };
    let warpPullback = 0;
    let warpFov = 0;
    if (frame.warpPhase === "charge") {
      const p = Math.pow(Math.min(1, Math.max(0, frame.warpProgress)), 1.35);
      warpPullback = 15 * p;
      warpFov = 12 * p;
    } else if (frame.warpPhase === "transit") {
      const dash = smooth01(frame.warpProgress / 0.28);
      const glide = smooth01((frame.warpProgress - 0.28) / 0.72);
      warpPullback = 15 + 19 * dash - 20 * glide;
      warpFov = 12 + 21 * dash - 15 * glide;
    } else if (frame.warpPhase === "exit") {
      const inv = 1 - smooth01(frame.warpProgress / 0.55);
      warpPullback = 14 * inv;
      warpFov = 18 * inv;
    }
    const camRate =
      frame.warpPhase === "transit"
        ? 6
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
    this.#orbitEuler.set(this.#tilt.value, this.#yaw.value, 0, "YXZ");
    this.#orbitQuat.setFromEuler(this.#orbitEuler);

    const inside = this.#mode === "cockpit";
    this.cameraRotation.copy(inside ? heading : this.#chaseRotation).multiply(this.#orbitQuat);
    this.#craft.visible = !inside;
    this.#cockpit.visible = inside;
    if (inside) {
      this.#cockpit.quaternion.copy(heading);
      this.#cockpit.moveControls(this.#bank, this.#pitch, this.#thrust);
    }
    this.#craft.quaternion.copy(heading);

    // Compensate for the telephoto lens so the foreground craft stays small against the shadow.
    const chaseDist =
      (CHASE_DISTANCE + this.#speedPullback) * Math.exp((1 - LENS_SHARE) * this.#logZoom.value) * this.#magnification;
    const offAxis = Math.acos(Math.cos(this.#yaw.value) * Math.cos(this.#tilt.value));
    const orbitWeight = smooth01(offAxis + Math.abs(this.#logZoom.value));
    const verticalOffset = CHASE_HEIGHT * (1 - 0.85 * orbitWeight);
    if (inside) {
      // The directional lights target this pivot even while the exterior is hidden.
      this.#craft.position.set(0, 0, 0);
    } else {
      this.#craft.position.set(0, -verticalOffset, -chaseDist).applyQuaternion(this.cameraRotation);
    }

    const light = frame.light;
    this.#sun.intensity = light && !light.broad ? SUN_INTENSITY * light.strength * light.eclipse : 0;
    this.#broad.intensity = light?.broad ? BROAD_INTENSITY * light.strength * light.eclipse : 0;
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
