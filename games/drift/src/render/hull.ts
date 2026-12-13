import {
  BufferGeometry,
  CircleGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  TorusGeometry,
} from "three";

// Local metres, nose toward -Z. The metalwork and the exhaust use the same mounting points.
export const NOZZLES = [-1, 1].map((side) => ({ x: side * 3.45, y: -0.12, z: 9, radius: 0.86 }));
export const TIP = { x: 9.2, y: 0.42, z: 6.6 };
export const BOW = { y: 0.64, z: -8 };

const CERAMIC = 0xe3e1d9;
const TITANIUM = 0x7d8b99;
const CARBON = 0x242e39;
const COPPER = 0xe55721;
type Section = [z: number, x: number, y: number, halfWidth: number, halfHeight: number];

// Indexed rings share normals along a panel. Duplicate its end caps so the
// edge of a machined part stays sharp without faceting the sides.
class Skin {
  readonly #positions: number[] = [];
  readonly #colors: number[] = [];

  readonly #indices: number[] = [];

  panel(paint: number, sections: Section[], exponent = 0.68): void {
    const color = new Color(paint);
    const sides = 40;
    const profile = (v: number) => Math.sign(v) * Math.abs(v) ** exponent;
    let previous = -1;
    for (const [j, [z, x, y, w, h]] of sections.entries()) {
      const start = this.#positions.length / 3;
      for (let i = 0; i < sides; i++) {
        const angle = (i * 2 * Math.PI) / sides;
        this.#positions.push(x + w * profile(Math.cos(angle)), y + h * profile(Math.sin(angle)), z);
        this.#colors.push(color.r, color.g, color.b);
        if (previous !== -1) {
          const k = (i + 1) % sides;
          this.#indices.push(previous + i, previous + k, start + k, previous + i, start + k, start + i);
        }
      }
      previous = start;
      if (j === 0 || j === sections.length - 1) {
        const cap = start + sides;
        this.#positions.push(...this.#positions.slice(start * 3));
        this.#colors.push(...this.#colors.slice(start * 3));
        for (let i = 1; i < sides - 1; i++) {
          if (j === 0) {
            this.#indices.push(cap, cap + i + 1, cap + i);
          } else {
            this.#indices.push(cap, cap + i, cap + i + 1);
          }
        }
      }
    }
  }

  mesh(material: MeshStandardMaterial | MeshBasicMaterial): Mesh {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.#positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(this.#colors, 3));
    geometry.setIndex(this.#indices);
    geometry.computeVertexNormals();
    return new Mesh(geometry, material);
  }
}

export function surveyShip(engine: MeshStandardMaterial): Group {
  const craft = new Group();
  const shell = new Skin();
  const glass = new Skin();
  const hardware = new Skin();
  const runningLights = new Skin();

  // The pressure hull hangs below a long ceramic spine, with a recessed flight deck.
  shell.panel(CARBON, [
    [-13, 0, 0, 0.19, 0.14],
    [-8, 0, 0, 1.08, BOW.y],
    [-1, 0, -0.18, 2.25, 1.46],
    [5, 0, -0.1, 2, 1.32],
    [7.5, 0, 0, 1.08, 0.72],
  ]);
  shell.panel(CERAMIC, [
    [-12.6, 0, 0.1, 0.36, 0.13],
    [-7.9, 0, 0, 1.14, 0.61],
    [-1, 0, 0.35, 2.5, 0.75],
    [4.9, 0, 0.4, 2.1, 0.6],
    [7.15, 0, 0.24, 1.2, 0.32],
  ]);
  glass.panel(0x203749, [
    [-7.7, 0, 0.53, 0.43, 0.11],
    [-4, 0, 1, 1.08, 0.96],
    [-1.8, 0, 1.2, 1.18, 0.91],
    [0.8, 0, 1.1, 1.12, 0.32],
  ]);
  shell.panel(CERAMIC, [
    [-1.9, 0, 1.8, 0.65, 0.32],
    [0.1, 0, 1.24, 1.22, 0.65],
    [4.8, 0, 0.95, 0.7, 0.32],
    [6.8, 0, 0.4, 0.32, 0.18],
  ]);
  for (let i = 0; i < 6; i++) {
    const z = 1.2 + i * 0.48;
    const y = 1.92 - z * 0.13;
    shell.panel(CARBON, [
      [z, 0, y, 0.6, 0.06],
      [z + 0.26, 0, y, 0.58, 0.06],
    ]);
  }

  // Stepped stern hatch, exposed heat sinks and flush guide lights.
  hardware.panel(TITANIUM, [
    [6.86, 0, 0, 1.48, 0.93],
    [7.5, 0, 0, 1.28, 0.82],
    [7.68, 0, 0, 1.16, 0.74],
  ]);
  hardware.panel(CARBON, [
    [7.66, 0, 0, 1.08, 0.64],
    [7.75, 0, 0, 1.04, 0.6],
  ]);
  for (let row = 0; row < 4; row++) {
    const y = -0.42 + 0.21 * row;
    hardware.panel(0x677782, [
      [7.74, 0, y, 0.81, 0.047],
      [7.86, 0, y - 0.04, 0.76, 0.035],
    ]);
  }
  runningLights.panel(0x87d8fa, [
    [7.75, 0, 0.38, 0.65, 0.046],
    [7.81, 0, 0.38, 0.65, 0.046],
  ]);

  const lip = new TorusGeometry(NOZZLES[0]!.radius + 0.1, 0.085, 12, 64);
  const metal = new MeshStandardMaterial({ color: TITANIUM, metalness: 0.76, roughness: 0.28 });
  for (const { x, y, z, radius } of NOZZLES) {
    const side = Math.sign(x);
    const tip = TIP.x * side;
    // Swept shoulder, dark trailing edge, high visibility wing band and outboard thruster pod.
    shell.panel(CARBON, [
      [-5, side, 0, 0.35, 0.22],
      [3, 4 * side, -0.16, 3.4, 0.48],
      [6.85, 6 * side, 0.05, 3.05, 0.24],
      [7.4, 7 * side, 0.2, 1.8, 0.12],
    ]);
    shell.panel(CERAMIC, [
      [-6.6, side, 0.2, 0.2, 0.13],
      [1.3, 3.7 * side, 0.05, 2.58, 0.5],
      [5.85, 5.65 * side, 0.24, 3.39, 0.28],
      [6.5, 6.1 * side, 0.22, 2.85, 0.16],
    ]);
    shell.panel(COPPER, [
      [2.1, 6.45 * side, 0.28, 0.28, 0.14],
      [6.55, 7.82 * side, 0.37, 0.34, 0.15],
    ]);
    shell.panel(TITANIUM, [
      [4.35, 8 * side, 0.39, 0.1, 0.16],
      [TIP.z, tip - side * 0.29, TIP.y, 0.29, 0.38],
      [8.2, 8.91 * side, 0.47, 0.13, 0.18],
    ]);
    const nav = new Mesh(
      new CircleGeometry(0.115, 8),
      new MeshBasicMaterial({ color: side < 0 ? 0xff4831 : 0x5ceaff }),
    );
    nav.position.set(8.91 * side, 0.47, 8.21);
    craft.add(nav);

    // Interlocking nacelle shells leave exposed bands of dark metal at the exhaust.
    shell.panel(CARBON, [
      [-3, x, y, 0.65, 0.66],
      [0, x, y, 1.38, 1.19],
      [6.9, x, y, 1.34, 1.28],
      [z - 0.08, x, y, 1.01, 1.01],
    ]);
    shell.panel(CERAMIC, [
      [-4.8, x * 0.72, 0, 0.3, 0.24],
      [-0.1, x, 0.03, 1.43, 1.22],
      [4.6, x, 0.1, 1.46, 1.28],
      [6.2, x, 0.11, 1.32, 1.1],
    ]);
    shell.panel(COPPER, [
      [6.3, x, y, 1.4, 1.33],
      [6.73, x, y, 1.4, 1.33],
    ]);
    shell.panel(TITANIUM, [
      [6.85, x, y, 1.37, 1.33],
      [7.7, x, y, 1.29, 1.23],
    ]);
    for (const band of [7.92, 8.27, 8.62]) {
      const r = 1.29 - (band - 7.8) * 0.18;
      shell.panel(TITANIUM, [
        [band, x, y, r, r],
        [band + 0.11, x, y, r, r],
      ]);
    }
    // Canted twin stabilizers, swept back from the engine shoulders.
    shell.panel(CARBON, [
      [1, x + side * 0.63, 0.78, 0.22, 0.3],
      [5.6, x + side * 1.2, 1.66, 0.24, 1.52],
      [7.6, x + side * 1.36, 1.94, 0.12, 1.31],
    ]);
    shell.panel(CERAMIC, [
      [1.5, x + side * 0.74, 1.08, 0.16, 0.26],
      [5.85, x + side * 1.23, 2.1, 0.26, 1.23],
      [7.4, x + side * 1.35, 2.77, 0.14, 0.52],
    ]);
    // Recessed ceramic wing panels and a split trailing-edge flap.
    shell.panel(0x455562, [
      [0.7, side * 5.25, 0.41, 0.12, 0.065],
      [5.74, side * 6.18, 0.54, 0.59, 0.055],
    ]);
    shell.panel(CERAMIC, [
      [1.1, side * 5.32, 0.446, 0.08, 0.05],
      [5.62, side * 6.2, 0.59, 0.48, 0.038],
    ]);
    for (let flap = 0; flap < 3; flap++) {
      const span = side * (5.6 + 1.06 * flap);
      hardware.panel(flap === 1 ? TITANIUM : 0x516171, [
        [6.35, span, 0.26, 0.49, 0.12],
        [7.44, span, 0.27, 0.46, 0.055],
      ]);
      runningLights.panel(0xff6024, [
        [7.44, span, 0.26, 0.38, 0.025],
        [7.5, span, 0.26, 0.38, 0.025],
      ]);
    }
    shell.panel(COPPER, [
      [4.9, x + side * 1.1, 2.8, 0.22, 0.12],
      [7.5, x + side * 1.36, 2.86, 0.15, 0.12],
    ]);
    shell.panel(TITANIUM, [
      [2.1, x + side * 0.56, 1.1, 0.22, 0.12],
      [6.9, x + side * 0.66, 1.07, 0.28, 0.17],
    ]);
    // Strakes over the engine cowls, with vent gaps along the centreline.
    for (let vent = 0; vent < 7; vent++) {
      const at = 1.1 + vent * 0.46;
      const h = 1.34 + vent * 0.012;
      hardware.panel(CARBON, [
        [at, x, h, 0.54, 0.06],
        [at + 0.31, x, h + 0.04, 0.53, 0.04],
      ]);
    }
    hardware.panel(
      0x1b222b,
      [
        [8.62, x, y, 1.08, 1.08],
        [z - 0.03, x, y, 1.04, 1.04],
      ],
      1,
    );
    for (let vane = 0; vane < 24; vane++) {
      const angle = (vane * Math.PI) / 12;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      hardware.panel(vane % 3 === 0 ? 0xb3bac0 : 0x627180, [
        [7.68, x + dx * 1.25, y + dy * 1.25, 0.105, 0.105],
        [8.43, x + dx * 1.2, y + dy * 1.2, 0.117, 0.117],
        [9.03, x + dx * 1.04, y + dy * 1.04, 0.084, 0.084],
      ]);
    }
    const rim = new Mesh(lip, metal);
    const throat = new Mesh(new CircleGeometry(radius, 64), engine);
    rim.position.set(x, y, z);
    throat.position.copy(rim.position);
    craft.add(rim, throat);
  }
  craft.add(shell.mesh(new MeshStandardMaterial({ vertexColors: true, metalness: 0.48, roughness: 0.38 })));
  craft.add(hardware.mesh(new MeshStandardMaterial({ vertexColors: true, metalness: 0.74, roughness: 0.34 })));
  craft.add(runningLights.mesh(new MeshBasicMaterial({ vertexColors: true })));
  craft.add(glass.mesh(new MeshStandardMaterial({ vertexColors: true, metalness: 0.85, roughness: 0.09 })));
  return craft;
}
