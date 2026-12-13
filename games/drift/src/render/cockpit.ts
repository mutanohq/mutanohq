import {
  BoxGeometry,
  type BufferGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  TorusGeometry,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const CARBON = 0x111720;
const RUBBER = 0x20252c;
const TRIM = 0x56616b;
const FABRIC = 0xb9b9ac;
const ORANGE = 0xe56725;
const ICE = 0x8ee6ff;
const AMBER = 0xff9a42;

type Point = [number, number, number];

// Batch each rigid assembly by finish, including the seams and instrument markings.
class Parts {
  readonly #pieces: BufferGeometry[] = [];

  add(color: number, shape: BufferGeometry, at: Point): void {
    const geometry = shape.index ? shape.toNonIndexed() : shape;
    geometry.translate(...at);
    const tint = new Color(color);
    const colors = new Float32Array(geometry.getAttribute("position").count * 3);
    for (let i = 0; i < colors.length; i += 3) {
      tint.toArray(colors, i);
    }
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    this.#pieces.push(geometry);
  }

  box(color: number, at: Point, size: Point, bevel = 0.002, tilt = 0): void {
    const box = Math.min(...size) < 0.005 ? new BoxGeometry(...size) : new RoundedBoxGeometry(...size, 1, bevel);
    this.add(color, box.rotateX(tilt), at);
  }

  rod(color: number, start: Point, end: Point, radius: number, rounded = false): void {
    const axis = new Vector3(...end).sub(new Vector3(...start));
    const length = axis.length();
    const tube = rounded
      ? new CapsuleGeometry(radius, length, 4, 12)
      : new CylinderGeometry(radius, radius, length, 20);
    tube.rotateX(Math.PI / 2).lookAt(axis);
    this.add(color, tube, new Vector3(...start).addScaledVector(axis, 0.5).toArray());
  }

  mesh(lit = false): Mesh {
    const material = lit
      ? new MeshBasicMaterial({ vertexColors: true })
      : new MeshStandardMaterial({ vertexColors: true, roughness: 0.61, metalness: 0.23 });
    return new Mesh(mergeGeometries(this.#pieces), material);
  }
}

// The stick pivots at its base. Both the pressure glove and sleeve travel
// with it, so the curled fingers never slide through the grip during a turn.
function control(side: number): Group {
  const parts = new Parts();
  const lights = new Parts();
  parts.rod(TRIM, [0, 0, 0], [0, 0.23, 0], 0.019);
  parts.rod(RUBBER, [0, 0.115, 0], [0, 0.25, 0], 0.027);
  parts.box(CARBON, [0, 0.258, 0], [0.077, 0.065, 0.068], 0.016, -0.32);
  parts.box(ORANGE, [-side * 0.015, 0.282, 0.017], [0.031, 0.018, 0.032], 0.006, -0.32);
  lights.box(ICE, [side * 0.019, 0.269, 0.032], [0.011, 0.004, 0.006]);

  // Rounded gauntlet, four separate knuckles curling around the far side,
  // and the thumb resting on the inboard switch.
  parts.box(RUBBER, [side * 0.031, 0.19, 0.041], [0.091, 0.107, 0.087], 0.036, -0.35);
  for (let i = 0; i < 4; i++) {
    const y = 0.232 - i * 0.024;
    const reach = 0.006 * Math.sin(i * 1.5);
    parts.rod(RUBBER, [side * 0.062, y, 0.048], [side * 0.045, y, -0.022], 0.014, true);
    parts.rod(FABRIC, [side * 0.067, y, 0.042], [side * 0.048, y + 0.003, -0.014], 0.012, true);
    parts.rod(FABRIC, [side * 0.045, y, -0.024], [-side * reach, y, -0.039], 0.0115, true);
  }
  parts.rod(RUBBER, [side * 0.027, 0.203, 0.067], [-side * 0.022, 0.234, 0.061], 0.023, true);
  parts.rod(FABRIC, [side * 0.018, 0.211, 0.077], [-side * 0.019, 0.235, 0.07], 0.017, true);
  parts.rod(RUBBER, [-side * 0.022, 0.234, 0.061], [-side * 0.019, 0.267, 0.041], 0.017, true);
  parts.rod(0x818994, [-side * 0.022, 0.246, 0.067], [-side * 0.019, 0.261, 0.055], 0.012, true);
  // Articulated plates follow the back of the hand down to the wrist seal.
  parts.box(FABRIC, [side * 0.045, 0.216, 0.058], [0.063, 0.053, 0.048], 0.016, -0.55);
  parts.box(FABRIC, [side * 0.043, 0.18, 0.083], [0.074, 0.044, 0.024], 0.011, -0.51);
  parts.box(TRIM, [side * 0.044, 0.182, 0.096], [0.047, 0.022, 0.006], 0.003, -0.51);
  parts.box(ORANGE, [side * 0.044, 0.184, 0.1], [0.029, 0.005, 0.003], 0.001, -0.51);
  for (let i = 0; i < 3; i++) {
    parts.box(0x636764, [side * 0.052, 0.218 + i * 0.006, 0.086 - i * 0.0036], [0.026, 0.002, 0.003], 0.001, -0.55);
  }

  const sleeve = (t: number): Point => [side * (0.046 + 0.158 * t), 0.17 - 0.145 * t, 0.065 + 0.35 * t];
  parts.rod(RUBBER, sleeve(0), sleeve(0.39), 0.049);
  parts.rod(FABRIC, sleeve(0.4), sleeve(1), 0.074, true);
  for (let i = 0; i < 5; i++) {
    parts.rod(0x424b54, sleeve(0.04 + i * 0.04), sleeve(0.062 + i * 0.04), 0.054);
  }
  parts.rod(CARBON, sleeve(0.2), sleeve(0.36), 0.078);
  parts.rod(TRIM, sleeve(0.225), sleeve(0.25), 0.08);
  parts.rod(ORANGE, sleeve(0.35), sleeve(0.43), 0.081);
  parts.rod(RUBBER, sleeve(0.44), sleeve(0.46), 0.08);
  for (let i = 0; i < 3; i++) {
    const seam = 0.53 + i * 0.14;
    parts.rod(0x8b8e87, sleeve(seam), sleeve(seam + 0.016), 0.075);
  }
  const grip = new Group();
  grip.add(parts.mesh(), lights.mesh(true));
  grip.position.set(side * 0.243, -0.435, -0.592);
  grip.rotation.y = -side * 0.43;
  return grip;
}

export class Cockpit extends Group {
  readonly #left = control(-1);
  readonly #right = control(1);
  readonly #power: Mesh;
  readonly #horizon: Mesh;

  constructor() {
    super();
    this.name = "Cockpit";
    this.visible = false;
    const frame = new Parts();
    const markers = new Parts();
    // Metres from the pilot's eyes, with the windshield looking down -Z.
    frame.box(CARBON, [0, -1.09, -0.16], [1.94, 0.23, 1.9], 0.05);
    frame.box(RUBBER, [0, -0.725, -0.13], [0.49, 0.175, 0.68], 0.063);
    frame.box(CARBON, [0, -0.35, 0.22], [0.55, 0.85, 0.18], 0.056);
    frame.box(0x646d74, [0, -0.368, 0.04], [0.37, 0.535, 0.216], 0.085);
    frame.box(RUBBER, [0, -0.471, 0.006], [0.395, 0.105, 0.22], 0.035);
    frame.box(TRIM, [0, -0.444, -0.104], [0.108, 0.083, 0.045], 0.014, -0.88);
    frame.box(ORANGE, [0, -0.422, -0.119], [0.061, 0.04, 0.013], 0.006, -0.88);
    frame.box(CARBON, [0, -0.81, -0.92], [1.95, 0.39, 0.12], 0.025);
    frame.box(RUBBER, [0, -0.585, -0.78], [1.9, 0.28, 0.34], 0.035);
    frame.box(TRIM, [0, -0.454, -0.86], [1.75, 0.016, 0.088], 0.006);
    frame.box(CARBON, [0, -0.449, -0.85], [1.76, 0.023, 0.065], 0.008);
    frame.box(CARBON, [0, 0.555, -0.82], [1.48, 0.14, 0.16], 0.045);
    frame.box(TRIM, [0, 0.489, -0.79], [1.35, 0.014, 0.045], 0.006);
    for (const s of [-1, 1]) {
      // The padded elbows overlap the articulated forearms throughout stick travel.
      frame.rod(FABRIC, [s * 0.248, -0.413, -0.134], [s * 0.225, -0.18, 0.027], 0.084, true);
      frame.rod(RUBBER, [s * 0.224, -0.189, 0.026], [s * 0.134, -0.179, 0.032], 0.09, true);
      frame.rod(ORANGE, [s * 0.23, -0.242, -0.016], [s * 0.23, -0.228, -0.006], 0.087);
      frame.rod(0x848889, [s * 0.245, -0.38, -0.11], [s * 0.242, -0.348, -0.088], 0.088);
      frame.rod(0x737b82, [s * 0.093, -0.592, 0.02], [s * 0.12, -0.55, -0.421], 0.093, true);
      frame.rod(CARBON, [s * 0.113, -0.56, -0.29], [s * 0.116, -0.557, -0.337], 0.098);
      frame.rod(TRIM, [s * 0.12, -0.55, -0.421], [s * 0.13, -0.913, -0.572], 0.08, true);
      frame.box(RUBBER, [s * 0.12, -0.498, -0.401], [0.155, 0.112, 0.17], 0.032, 0.16);
      frame.box(0x888c8f, [s * 0.12, -0.44, -0.414], [0.116, 0.032, 0.118], 0.015, 0.16);
      frame.box(TRIM, [s * 0.12, -0.423, -0.414], [0.082, 0.009, 0.067], 0.004, 0.16);
      frame.box(CARBON, [s * 0.913, -0.673, -0.04], [0.11, 0.665, 1.92], 0.02);
      const foot: Point = [s * 0.85, -0.41, -0.74];
      const crown: Point = [s * 0.635, 0.53, -0.85];
      frame.rod(CARBON, foot, crown, 0.052, true);
      frame.rod(TRIM, [s * 0.818, -0.41, -0.704], [s * 0.603, 0.53, -0.814], 0.009);
      frame.rod(RUBBER, crown, [s * 0.43, 0.51, -0.83], 0.047, true);
      frame.rod(CARBON, crown, [s * 0.79, 0.36, 0.52], 0.061, true);
      frame.rod(CARBON, foot, [s * 0.94, -0.26, 0.56], 0.083);
      frame.box(CARBON, [s * 0.85, -0.49, -0.04], [0.36, 0.32, 1.72], 0.045);
      frame.box(TRIM, [s * 0.714, -0.337, -0.07], [0.023, 0.021, 1.3]);
      frame.box(CARBON, [s * 0.326, -0.71, -0.42], [0.245, 0.47, 0.48], 0.03);
      frame.rod(RUBBER, [s * 0.243, -0.49, -0.592], [s * 0.243, -0.422, -0.592], 0.068);
      for (let i = 0; i < 6; i++) {
        const t = i / 5;
        const x = s * (0.85 - 0.215 * t);
        const y = -0.41 + 0.94 * t;
        const z = -0.74 - 0.11 * t;
        frame.rod(TRIM, [x, y, z + 0.048], [x, y, z + 0.053], 0.01);
        frame.rod(CARBON, [x, y, z + 0.053], [x, y, z + 0.054], 0.005);
      }

      // Two angled switch panels under the side windows.
      const panel = new Group();
      panel.position.set(s * 0.579, -0.388, -0.703);
      panel.rotation.set(-0.38, -s * 0.48, 0, "YXZ");
      const body = new Parts();
      const lamps = new Parts();
      body.box(TRIM, [0, 0, -0.02], [0.325, 0.209, 0.076], 0.019);
      body.box(CARBON, [0, 0, 0.009], [0.313, 0.196, 0.049], 0.015);
      body.box(0x071019, [0, 0.036, 0.034], [0.274, 0.095, 0.01]);
      for (let i = 0; i < 18; i++) {
        const x = (i - 8.5) * 0.014;
        lamps.box(i < 15 ? ICE : AMBER, [x, 0.058, 0.04], [0.007, i % 4 ? 0.009 : 0.018, 0.001]);
      }
      for (let i = 0; i < 6; i++) {
        const x = (i - 2.5) * 0.044;
        body.box(i === 5 ? ORANGE : TRIM, [x, -0.052, 0.039], [0.032, 0.036, 0.019]);
        lamps.box(i === 5 ? AMBER : ICE, [x, -0.025, 0.036], [0.018, 0.003, 0.002]);
        lamps.box(0x3c879e, [x, 0.017, 0.04], [0.035, 0.005, 0.001]);
      }
      panel.add(body.mesh(), lamps.mesh(true));
      this.add(panel);
    }

    // Recessed centre display, with a moving bank line and throttle tape.
    frame.box(CARBON, [0, -0.424, -0.768], [0.35, 0.19, 0.12], 0.02, -0.36);
    frame.box(TRIM, [0, -0.409, -0.716], [0.316, 0.148, 0.025], 0.012, -0.36);
    frame.box(0x050c12, [0, -0.403, -0.704], [0.305, 0.138, 0.023], 0.009, -0.36);
    markers.add(0x498a9b, new TorusGeometry(0.041, 0.0013, 6, 48).rotateX(-0.36), [0, -0.397, -0.684]);
    for (let i = -5; i <= 5; i++) {
      markers.box(ICE, [i * 0.015, -0.352, -0.704], [0.002, i % 5 ? 0.005 : 0.01, 0.002]);
    }
    for (const s of [-1, 1]) {
      markers.box(AMBER, [s * 0.023, -0.39, -0.692], [0.032, 0.004, 0.003]);
      for (let i = 0; i < 7; i++) {
        markers.box(0x478595, [s * 0.12, -0.36 - i * 0.012, -0.703 + i * 0.005], [0.011, 0.003, 0.002]);
      }
    }
    const horizon = new Parts();
    horizon.box(ICE, [0, 0, 0], [0.14, 0.002, 0.002]);
    this.#horizon = horizon.mesh(true);
    const power = new Parts();
    power.box(ICE, [0, 0.043, 0], [0.008, 0.086, 0.002]);
    this.#power = power.mesh(true);
    this.#power.position.set(-0.104, -0.44, -0.668);
    this.#power.rotation.x = -0.36;
    this.add(
      frame.mesh(),
      markers.mesh(true),
      this.#left,
      this.#right,
      this.#power,
      this.#horizon,
      new HemisphereLight(0xbad9ff, 0x758399, 1.24),
    );
  }

  moveControls(bank: number, pitch: number, thrust: number): void {
    this.#right.rotation.set(-pitch * 0.45, -0.43, bank * 0.28);
    this.#left.rotation.x = 0.08 - 0.21 * thrust;
    this.#power.scale.y = 0.04 + 0.96 * thrust;
    this.#horizon.position.set(0, -0.396 - 0.09 * pitch, -0.686 + 0.034 * pitch);
    this.#horizon.rotation.set(-0.36, 0, -bank * 0.55);
  }
}
