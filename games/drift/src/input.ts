// Keyboard, mouse, orbit-drag, and wheel input, gathered between frames.

export type Action =
  | "target"
  | "target-black-hole"
  | "fly"
  | "wander"
  | "stop"
  | "toggle-hud"
  | "toggle-help"
  | "toggle-view"
  | "toggle-pull"
  | "warp"
  | "toggle-pulse"
  | "toggle-orbit"
  | "recenter-camera"
  | "toggle-mute"
  | "toggle-map"
  | "toggle-codex"
  | "toggle-pause"
  | "escape";

const ACTIONS: Readonly<Record<string, Action>> = {
  KeyT: "target",
  KeyB: "target-black-hole",
  KeyF: "fly",
  KeyC: "wander",
  KeyX: "stop",
  KeyH: "toggle-hud",
  KeyV: "toggle-view",
  KeyG: "toggle-pull",
  KeyJ: "warp",
  Tab: "toggle-pulse",
  Space: "toggle-pulse",
  KeyO: "toggle-orbit",
  KeyR: "recenter-camera",
  KeyM: "toggle-mute",
  KeyN: "toggle-map",
  KeyK: "toggle-codex",
  KeyP: "toggle-pause",
  Slash: "toggle-help",
};
// Keys whose holding steers or throttles the ship.
const HELD = new Set(["KeyW", "KeyS", "KeyQ", "KeyE", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
// Radians of turn per pixel of mouse movement.
const MOUSE_SENSITIVITY = 0.0018;
const ORBIT_SENSITIVITY = 0.0045;
// Linear throttle ramp per second while W or S is held, and step per wheel notch.
const THROTTLE_RATE = 2.4;
const WHEEL_THROTTLE_STEP = 0.12;
const ZOOM_STEP = 1.15;
// A wheel event's deltaY in pixels that counts as one step; line and page deltas count as one each.
const WHEEL_PIXELS = 100;

export interface Steering {
  // Mouse turn deltas in radians gathered since the last frame.
  readonly mouseYaw: number;
  readonly mousePitch: number;
  // Held key steering axes in [-1, 1].
  readonly keyYaw: number;
  readonly keyPitch: number;
  readonly keyRoll: number;
  // Linear throttle delta in [-1, 1] gathered from W/S or wheel.
  readonly throttleDelta: number;
  readonly boost: boolean;
  // Whether the pilot touched any flight control, which hands the ship back from the autopilot.
  readonly touched: boolean;
  // Free-orbit / cockpit-look deltas in radians.
  readonly orbitYaw: number;
  readonly orbitPitch: number;
  // Camera zoom multiplier (> 1 zooms out).
  readonly cameraZoom: number;
  // Whether free-orbit mode is currently active (RMB drag or orbit lock).
  readonly orbiting: boolean;
}

export class Input {
  readonly #held = new Set<string>();
  #actions: Action[] = [];
  #mouseX = 0;
  #mouseY = 0;
  #orbitX = 0;
  #orbitY = 0;
  #wheelSteps = 0;
  #zoomSteps = 0;
  #orbitDrag = false;
  #orbitLock = false;
  #shiftHeld = false;
  #uiBlocked = false;
  #hadGesture = false;
  #sensitivity = 1;
  #invertY = false;
  readonly #surface: HTMLElement;

  constructor(surface: HTMLElement) {
    this.#surface = surface;
    surface.addEventListener("contextmenu", (event) => event.preventDefault());
    surface.addEventListener("mousedown", (event) => {
      this.#hadGesture = true;
      if (this.#uiBlocked) {
        return;
      }
      if (event.button === 0 && document.pointerLockElement !== surface) {
        void surface.requestPointerLock();
      } else if (event.button === 2) {
        this.#orbitDrag = true;
      }
    });
    window.addEventListener("mouseup", (event) => {
      if (event.button === 2) {
        this.#orbitDrag = false;
      }
    });
    document.addEventListener("mousemove", (event) => {
      if (this.#uiBlocked) {
        return;
      }
      const locked = document.pointerLockElement === surface;
      if (this.#orbitDrag || (locked && this.#orbitLock)) {
        this.#orbitX += event.movementX;
        this.#orbitY += event.movementY;
      } else if (locked) {
        this.#mouseX += event.movementX;
        this.#mouseY += event.movementY;
      }
    });
    surface.addEventListener(
      "wheel",
      (event) => {
        if (this.#uiBlocked) {
          return;
        }
        event.preventDefault();
        const steps =
          event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY / WHEEL_PIXELS : Math.sign(event.deltaY);
        if (this.#orbitDrag || this.#orbitLock || event.altKey) {
          this.#zoomSteps += steps;
        } else {
          this.#wheelSteps -= steps;
        }
      },
      { passive: false },
    );
    window.addEventListener("keydown", (event) => {
      this.#hadGesture = true;
      if (event.code === "ShiftLeft" || event.code === "ShiftRight") {
        this.#shiftHeld = true;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (this.#uiBlocked) {
        const target = event.target;
        const typing =
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement;
        if (event.code === "Escape" && !event.repeat) {
          this.#actions.push("escape");
          event.preventDefault();
          return;
        }
        if (typing || event.repeat) {
          return;
        }
        const uiAction = ACTIONS[event.code];
        if (
          uiAction === "toggle-help" ||
          uiAction === "toggle-map" ||
          uiAction === "toggle-codex" ||
          uiAction === "toggle-pause" ||
          uiAction === "toggle-mute"
        ) {
          this.#actions.push(uiAction);
          event.preventDefault();
        }
        return;
      }
      if (event.code === "Escape" && !event.repeat && document.pointerLockElement !== this.#surface) {
        this.#actions.push("escape");
        event.preventDefault();
        return;
      }
      const action = ACTIONS[event.code];
      if (action && !event.repeat) {
        this.#actions.push(action);
        event.preventDefault();
      }
      if (event.code === "Tab" || event.code === "Space") {
        event.preventDefault();
      }
      if (HELD.has(event.code)) {
        this.#held.add(event.code);
        event.preventDefault();
      }
    });
    window.addEventListener("keyup", (event) => {
      this.#held.delete(event.code);
      if (event.code === "ShiftLeft" || event.code === "ShiftRight") {
        this.#shiftHeld = false;
      }
    });
    window.addEventListener("blur", () => {
      this.#held.clear();
      this.#orbitDrag = false;
      this.#shiftHeld = false;
    });
  }

  get isSteeringWithMouse(): boolean {
    return document.pointerLockElement === this.#surface && !this.#orbitLock && !this.#uiBlocked;
  }

  get isOrbitLocked(): boolean {
    return this.#orbitLock;
  }

  setOrbitLock(locked: boolean): void {
    this.#orbitLock = locked;
  }

  setSensitivity(scale: number): void {
    this.#sensitivity = Math.min(2.5, Math.max(0.3, scale));
  }

  setInvertY(invert: boolean): void {
    this.#invertY = invert;
  }

  // Releases mouse capture and suspends flight input whenever a menu or modal overlay opens.
  setUiBlocked(blocked: boolean): void {
    this.#uiBlocked = blocked;
    if (blocked) {
      this.#held.clear();
      this.#orbitDrag = false;
      this.#shiftHeld = false;
      this.#mouseX = 0;
      this.#mouseY = 0;
      this.#orbitX = 0;
      this.#orbitY = 0;
      this.#wheelSteps = 0;
      this.#zoomSteps = 0;
      if (document.pointerLockElement === this.#surface) {
        document.exitPointerLock?.();
      }
    }
  }

  consumeGesture(): boolean {
    if (!this.#hadGesture) {
      return false;
    }
    this.#hadGesture = false;
    return true;
  }

  takeActions(): Action[] {
    const actions = this.#actions;
    this.#actions = [];
    return actions;
  }

  // The steering and camera-orbit input gathered since the last call, for a frame lasting `dt` seconds.
  takeSteering(dt: number): Steering {
    const axis = (positive: string, negative: string): number =>
      (this.#held.has(positive) ? 1 : 0) - (this.#held.has(negative) ? 1 : 0);
    const ySign = this.#invertY ? -1 : 1;
    const mouseYaw = -this.#mouseX * MOUSE_SENSITIVITY * this.#sensitivity;
    const mousePitch = -this.#mouseY * MOUSE_SENSITIVITY * this.#sensitivity * ySign;
    const keyYaw = axis("ArrowLeft", "ArrowRight");
    const keyPitch = axis("ArrowUp", "ArrowDown") * ySign;
    const keyRoll = axis("KeyQ", "KeyE");
    const throttleDelta = axis("KeyW", "KeyS") * THROTTLE_RATE * dt + this.#wheelSteps * WHEEL_THROTTLE_STEP;
    const touched = this.#mouseX !== 0 || this.#mouseY !== 0 || this.#wheelSteps !== 0 || this.#held.size > 0;
    const orbitYaw = -this.#orbitX * ORBIT_SENSITIVITY;
    const orbitPitch = -this.#orbitY * ORBIT_SENSITIVITY;
    const cameraZoom = ZOOM_STEP ** this.#zoomSteps;
    const orbiting = this.#orbitDrag || this.#orbitLock;
    this.#mouseX = 0;
    this.#mouseY = 0;
    this.#orbitX = 0;
    this.#orbitY = 0;
    this.#wheelSteps = 0;
    this.#zoomSteps = 0;
    return {
      mouseYaw,
      mousePitch,
      keyYaw,
      keyPitch,
      keyRoll,
      throttleDelta,
      boost: this.#shiftHeld,
      touched,
      orbitYaw,
      orbitPitch,
      cameraZoom,
      orbiting,
    };
  }
}
