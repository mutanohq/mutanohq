import {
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
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  Scene,
  Shape,
  SphereGeometry,
  Vector3,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import type { ShipLight } from "./ship-light.ts";

// Where the chase camera sits, in metres behind and above the ship, which puts the ship low in the middle
// of the view with the space ahead open.
const CHASE_DISTANCE = 34;
const CHASE_HEIGHT = 9;
// Rate per second the camera swings after the ship's heading; the lag shows the ship turning.
const CHASE_RATE = 4;
// How far the ship banks into a turn: radians of roll per radian per second of yaw, and the most.
const BANK_PER_YAW = 0.55;
const MAX_BANK = 0.7;
const PITCH_PER_PITCH = 0.25;
const MAX_PITCH = 0.25;
const ATTITUDE_RATE = 3;
// Engine glow, as a factor on each glowing material's own emissive strength, at idle and at full thrust.
const ENGINE_IDLE = 0.3;
const ENGINE_FULL = 2.5;
const THRUST_RATE = 2.5;
// The ship's length in metres, nose to engines; the model is scaled to it.
const SHIP_LENGTH = 22;
// The turn about +Y that points the loaded model's nose along −Z.
const MODEL_TURN = Math.PI;
const SUN_INTENSITY = 4;
// A source wrapped around the ship, such as a black hole's disk, lights it from a whole side, with no glint.
const BROAD_INTENSITY = 2.5;
// Light the hull keeps on its dark side, so its shape still reads against black space.
const FILL_INTENSITY = 0.12;

export type ViewMode = "chase" | "cockpit";

export interface ShipFrame {
  // The ship's heading, rotating the camera frame (forward −Z, up +Y) into the world.
  readonly heading: Quaternion;
  readonly dt: number;
  // From 0 (drifting) to 1 (pushing hardest).
  readonly thrust: number;
  readonly light: ShipLight | null;
}

interface Glow {
  readonly material: MeshStandardMaterial;
  readonly base: number;
}

// A plain hull shown until the real model loads.
function standInHull(engineMaterial: MeshStandardMaterial): Group {
  const hull = new MeshStandardMaterial({ color: 0xe8eaec, metalness: 0.15, roughness: 0.42 });
  const trim = new MeshStandardMaterial({ color: 0x3a3f46, metalness: 0.6, roughness: 0.35 });
  const glass = new MeshStandardMaterial({ color: 0x0b1118, metalness: 0.9, roughness: 0.08 });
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

// The pilot's ship, drawn in its own scene after the black-hole pass so the lens never bends it, and the
// camera that chases it.
export class ShipView {
  readonly scene = new Scene();
  // The camera's rotation this frame; the camera itself stays at the origin with everything else drawn
  // around it.
  readonly cameraRotation = new Quaternion();
  #mode: ViewMode = "chase";
  readonly #craft = new Group();
  readonly #attitude = new Group();
  #model: Object3D;
  #glows: Glow[];
  readonly #sun = new DirectionalLight(0xffffff, 0);
  readonly #fill = new HemisphereLight(0x8fa6c8, 0x0a0c10, FILL_INTENSITY);
  readonly #broad = new HemisphereLight(0xffffff, 0x000000, 0);
  readonly #previous = new Quaternion();
  #initialized = false;
  #bank = 0;
  #pitch = 0;
  #thrust = 0;

  constructor() {
    const engine = new MeshStandardMaterial({
      color: 0x000000,
      emissive: new Color(0.55, 0.8, 1),
      emissiveIntensity: 3,
    });
    this.#glows = [{ material: engine, base: engine.emissiveIntensity }];
    this.#model = standInHull(engine);
    this.#attitude.add(this.#model);
    this.#craft.add(this.#attitude);
    this.scene.add(this.#craft, this.#sun, this.#fill, this.#broad);
    this.#sun.target = this.#craft;
  }

  get mode(): ViewMode {
    return this.#mode;
  }

  toggleMode(): void {
    this.#mode = this.#mode === "chase" ? "cockpit" : "chase";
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
  }

  update(frame: ShipFrame): void {
    const { heading, dt } = frame;
    if (!this.#initialized) {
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
    this.#previous.copy(heading);
    const settle = 1 - Math.exp(-ATTITUDE_RATE * dt);
    const clamp = (value: number, limit: number): number => Math.max(-limit, Math.min(limit, value));
    this.#bank += (clamp(yawRate * BANK_PER_YAW, MAX_BANK) - this.#bank) * settle;
    this.#pitch += (clamp(pitchRate * PITCH_PER_PITCH, MAX_PITCH) - this.#pitch) * settle;
    this.#attitude.quaternion.setFromEuler(new Euler(this.#pitch, 0, this.#bank, "XZY"));

    this.#thrust += (frame.thrust - this.#thrust) * (1 - Math.exp(-THRUST_RATE * dt));
    const glow = ENGINE_IDLE + (ENGINE_FULL - ENGINE_IDLE) * this.#thrust;
    for (const { material, base } of this.#glows) {
      material.emissiveIntensity = base * glow;
    }

    if (this.#mode === "cockpit") {
      this.cameraRotation.copy(heading);
      this.#craft.visible = false;
      return;
    }
    this.cameraRotation.slerp(heading, 1 - Math.exp(-CHASE_RATE * dt));
    this.#craft.visible = true;
    this.#craft.quaternion.copy(heading);
    this.#craft.position.set(0, -CHASE_HEIGHT, -CHASE_DISTANCE).applyQuaternion(this.cameraRotation);

    const light = frame.light;
    this.#sun.intensity = light && !light.broad ? SUN_INTENSITY * light.strength : 0;
    this.#broad.intensity = light?.broad ? BROAD_INTENSITY * light.strength : 0;
    if (light) {
      this.#sun.color.setRGB(...light.color);
      this.#sun.position.copy(this.#craft.position).add(new Vector3(...light.direction).multiplyScalar(100));
      this.#broad.color.setRGB(...light.color);
      // A hemisphere light shines from the direction of its position.
      this.#broad.position.set(...light.direction);
    }
  }
}
