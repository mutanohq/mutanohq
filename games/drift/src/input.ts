// Keyboard, mouse, and wheel input, gathered between frames.

export type Action =
  | "target"
  | "target-black-hole"
  | "fly"
  | "wander"
  | "stop"
  | "toggle-hud"
  | "toggle-help"
  | "toggle-view"
  | "toggle-pull";

const ACTIONS: Readonly<Record<string, Action>> = {
  KeyT: "target",
  KeyB: "target-black-hole",
  KeyF: "fly",
  KeyC: "wander",
  KeyX: "stop",
  KeyH: "toggle-hud",
  KeyV: "toggle-view",
  KeyG: "toggle-pull",
  Slash: "toggle-help",
};
// Keys whose holding steers or throttles the ship.
const HELD = new Set(["KeyW", "KeyS", "KeyQ", "KeyE", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
// Radians of turn per pixel of mouse movement.
const MOUSE_SENSITIVITY = 0.0018;
// Radians per second the arrow keys and Q/E turn the ship.
const KEY_TURN_RATE = 0.9;
const KEY_ROLL_RATE = 1.2;
// Speed changes tenfold per second while W or S is held, and by this factor per wheel step.
const THROTTLE_RATE = Math.log(10);
const WHEEL_STEP = 1.5;
// A wheel event's deltaY in pixels that counts as one step; line and page deltas count as one each.
const WHEEL_PIXELS = 100;

export interface Steering {
  // Radians to turn about the ship's own axes this frame.
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
  // Factor to multiply the speed setting by.
  readonly throttle: number;
  // Whether the pilot touched any control, which hands the ship back from the autopilot.
  readonly touched: boolean;
}

export class Input {
  readonly #held = new Set<string>();
  #actions: Action[] = [];
  #mouseX = 0;
  #mouseY = 0;
  #wheelSteps = 0;
  readonly #surface: HTMLElement;

  constructor(surface: HTMLElement) {
    this.#surface = surface;
    surface.addEventListener("click", () => {
      if (document.pointerLockElement !== surface) {
        void surface.requestPointerLock();
      }
    });
    document.addEventListener("mousemove", (event) => {
      if (document.pointerLockElement === surface) {
        this.#mouseX += event.movementX;
        this.#mouseY += event.movementY;
      }
    });
    surface.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        const steps =
          event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY / WHEEL_PIXELS : Math.sign(event.deltaY);
        this.#wheelSteps -= steps;
      },
      { passive: false },
    );
    window.addEventListener("keydown", (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const action = ACTIONS[event.code];
      if (action && !event.repeat) {
        this.#actions.push(action);
      }
      if (HELD.has(event.code)) {
        this.#held.add(event.code);
        event.preventDefault();
      }
    });
    window.addEventListener("keyup", (event) => this.#held.delete(event.code));
    window.addEventListener("blur", () => this.#held.clear());
  }

  get isSteeringWithMouse(): boolean {
    return document.pointerLockElement === this.#surface;
  }

  takeActions(): Action[] {
    const actions = this.#actions;
    this.#actions = [];
    return actions;
  }

  // The steering gathered since the last call, for a frame lasting `dt` seconds.
  takeSteering(dt: number): Steering {
    const axis = (positive: string, negative: string): number =>
      (this.#held.has(positive) ? 1 : 0) - (this.#held.has(negative) ? 1 : 0);
    const yaw = -this.#mouseX * MOUSE_SENSITIVITY + axis("ArrowLeft", "ArrowRight") * KEY_TURN_RATE * dt;
    const pitch = -this.#mouseY * MOUSE_SENSITIVITY + axis("ArrowUp", "ArrowDown") * KEY_TURN_RATE * dt;
    const roll = axis("KeyQ", "KeyE") * KEY_ROLL_RATE * dt;
    const throttle = Math.exp(axis("KeyW", "KeyS") * THROTTLE_RATE * dt) * WHEEL_STEP ** this.#wheelSteps;
    const touched = this.#mouseX !== 0 || this.#mouseY !== 0 || this.#wheelSteps !== 0 || this.#held.size > 0;
    this.#mouseX = 0;
    this.#mouseY = 0;
    this.#wheelSteps = 0;
    return { yaw, pitch, roll, throttle, touched };
  }
}
