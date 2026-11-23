import { type PerspectiveCamera, Vector3 } from "three";

import type { FlightGear } from "./flight/regimes.ts";
import { hoverFeel, PULL_CUTOFF_RADII } from "./flight/tides.ts";
import type { WarpPhase } from "./flight/warp.ts";
import { formatAcceleration, formatDistance, formatQuantity, formatSpeed } from "./format.ts";
import type { ScanState } from "./game/scanner.ts";
import type { CameraMode } from "./render/ship.ts";
import type { BlackHole } from "./universe/bodies.ts";
import { type Body, describe, nameOf } from "./universe/describe.ts";
import type { Vec3 } from "./universe/position.ts";
import { STANDARD_GRAVITY } from "./universe/units.ts";

export type Mode = "manual" | "autopilot" | "wander";

const MODE_LABELS: Readonly<Record<Mode, string>> = {
  manual: "Manual",
  autopilot: "Fly to Target",
  wander: "Auto-Tour",
};

const GEAR_LABELS: Readonly<Record<FlightGear, string>> = {
  normal: "Normal",
  pulse: "Pulse Drive",
  hyperdrive: "Hyperdrive",
};

const CAMERA_LABELS: Readonly<Record<CameraMode, string>> = {
  chase: "Chase",
  orbit: "Free Orbit",
  cockpit: "Cockpit",
};

const WARP_LABELS: Readonly<Record<WarpPhase, string>> = {
  idle: "",
  charge: "Hyperdrive charging",
  transit: "Hyperdrive transit",
  exit: "Dropping from hyperdrive",
};

const EDGE_MARGIN = 28;
const PROXIMITY_RADII = 1e6;
const LETHAL_STRETCH = 100;

export interface HudState {
  readonly speed: number;
  readonly throttle: number;
  readonly boost: boolean;
  readonly limited: boolean;
  readonly mode: Mode;
  readonly arrived: boolean;
  readonly closingSpeed: number;
  readonly interstellarTarget: boolean;
  readonly gear: FlightGear;
  readonly cameraMode: CameraMode;
  readonly orbitLocked: boolean;
  readonly inEclipse: boolean;
  readonly muted: boolean;
  readonly warpPhase: WarpPhase;
  readonly target: { readonly body: Body; readonly offset: Vec3 } | null;
  readonly nearest: { readonly body: Body; readonly distance: number } | null;
  readonly blackHole: { readonly body: BlackHole; readonly radii: number } | null;
  readonly pull: boolean;
  readonly scan: ScanState;
}

export interface ToastAction {
  readonly label: string;
  onClick(): void;
}

function element(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) {
    throw new Error(`The page is missing the #${id} element.`);
  }
  return found;
}

function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "";
  }
  if (seconds < 60) {
    return `${Math.max(1, Math.round(seconds))}s`;
  }
  if (seconds < 3600) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.round(seconds % 60);
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }
  if (seconds < 86_400) {
    return `${(seconds / 3600).toFixed(1)}h`;
  }
  return `${Math.round(seconds / 86_400)}d`;
}

// On-glass cockpit telemetry, optical target reticle, and non-intrusive status toasts.
export class Hud {
  readonly #root = element("hud");
  readonly #speed = element("hud-speed");
  readonly #throttleFill = element("hud-throttle-fill");
  readonly #mode = element("hud-mode");
  readonly #audio = element("hud-audio");
  readonly #crosshair = element("hud-crosshair");
  readonly #nearest = element("hud-nearest");
  readonly #gravity = element("hud-gravity");
  readonly #marker = element("hud-target");
  readonly #targetName = element("hud-target-name");
  readonly #targetKind = element("hud-target-kind");
  readonly #targetDistance = element("hud-target-distance");
  readonly #targetScan = element("hud-target-scan");
  readonly #scanArc = element("hud-scan-arc");
  readonly #toast = element("hud-toast");
  readonly #toastTitle = element("hud-toast-title");
  readonly #toastSubtitle = element("hud-toast-subtitle");
  readonly #toastAction = element("hud-toast-action") as HTMLButtonElement;
  readonly #seed = element("hud-seed");
  readonly #help = element("hud-help");
  readonly #hint = element("hud-hint");
  readonly #projected = new Vector3();
  #toastTimer: number | null = null;
  #pendingAction: (() => void) | null = null;

  constructor(seed: number) {
    this.#seed.textContent = `Universe ${seed}`;
    this.#toastAction.addEventListener("click", () => {
      const action = this.#pendingAction;
      this.hideToast();
      if (action) {
        action();
      }
    });
  }

  setSeed(seed: number, worldName?: string): void {
    this.#seed.textContent =
      worldName && worldName !== `Universe ${seed}` ? `${worldName} · ${seed}` : `Universe ${seed}`;
  }

  setVisible(visible: boolean): void {
    this.#root.classList.toggle("hidden", !visible);
  }

  toggle(): void {
    this.#root.classList.toggle("hidden");
  }

  toggleHelp(): boolean {
    return this.#help.classList.toggle("open");
  }

  setHint(visible: boolean): void {
    this.#hint.classList.toggle("gone", !visible);
  }

  hideToast(): void {
    this.#toast.classList.remove("shown");
    this.#pendingAction = null;
    this.#toastAction.classList.add("hidden");
    if (this.#toastTimer !== null) {
      window.clearTimeout(this.#toastTimer);
      this.#toastTimer = null;
    }
  }

  showToast(title: string, subtitle: string, action?: ToastAction, durationMs = 3800): void {
    this.#toastTitle.textContent = title;
    this.#toastSubtitle.textContent = subtitle;
    if (action) {
      this.#pendingAction = action.onClick;
      this.#toastAction.textContent = action.label;
      this.#toastAction.classList.remove("hidden");
    } else {
      this.#pendingAction = null;
      this.#toastAction.classList.add("hidden");
    }
    this.#toast.classList.add("shown");
    if (this.#toastTimer !== null) {
      window.clearTimeout(this.#toastTimer);
    }
    this.#toastTimer = window.setTimeout(() => {
      this.hideToast();
    }, durationMs);
  }

  update(state: HudState, camera: PerspectiveCamera): void {
    if (state.warpPhase !== "idle") {
      this.#speed.textContent = WARP_LABELS[state.warpPhase];
    } else {
      const pct = Math.round(state.throttle * 100);
      const tag = state.mode === "manual" ? ` · ${pct}%${state.boost ? " Boost" : ""}` : "";
      this.#speed.textContent = `${formatSpeed(state.speed)}${tag}`;
    }

    const barWidth = state.warpPhase !== "idle" ? 100 : Math.round(state.throttle * 100);
    this.#throttleFill.style.width = `${barWidth}%`;
    this.#throttleFill.classList.toggle("boost", state.boost && state.gear === "normal");
    this.#throttleFill.classList.toggle("pulse", state.gear !== "normal");

    const camLabel =
      state.cameraMode === "orbit" && state.orbitLocked ? "Orbit (locked)" : CAMERA_LABELS[state.cameraMode];
    const modeLabel =
      state.mode === "autopilot" && state.arrived && state.target
        ? `Orbiting ${nameOf(state.target.body)}`
        : MODE_LABELS[state.mode];
    const flags = [
      GEAR_LABELS[state.gear],
      modeLabel,
      camLabel,
      state.inEclipse ? "in eclipse" : "",
      state.limited ? "approaching surface" : "",
    ].filter((part) => part.length > 0);
    this.#mode.textContent = flags.join(" · ");
    this.#audio.textContent = state.muted ? "Muted" : "Sound";
    this.#crosshair.classList.toggle("hidden", state.cameraMode === "orbit" || state.warpPhase !== "idle");

    this.#nearest.textContent = state.nearest
      ? `Nearest: ${nameOf(state.nearest.body)} · ${formatDistance(state.nearest.distance)}`
      : "";
    if (state.blackHole && state.blackHole.radii < PROXIMITY_RADII) {
      const radii = state.blackHole.radii;
      const hole = state.blackHole.body;
      const clockRate = Math.sqrt(Math.max(0, 1 - 1 / radii));
      const feel = hoverFeel(hole.radius, radii * hole.radius);
      const verdict = feel.stretch / STANDARD_GRAVITY > LETHAL_STRETCH ? ", enough to tear you apart" : "";
      this.#gravity.textContent =
        `${nameOf(hole)}: ${formatQuantity(radii)} horizon radii away${state.pull && radii < PULL_CUTOFF_RADII ? " · pulling you in" : ""}\n` +
        `Hovering here takes ${formatAcceleration(feel.gravity)} · ` +
        `the tide stretches you ${formatAcceleration(feel.stretch)} head to foot${verdict}\n` +
        `Your clock runs at ${(clockRate * 100).toFixed(clockRate > 0.999 ? 3 : 1)}% of a distant one`;
    } else {
      this.#gravity.textContent = "";
    }
    this.#updateTarget(state, camera);
  }

  #updateTarget(state: HudState, camera: PerspectiveCamera): void {
    const target = state.target;
    this.#marker.classList.toggle("shown", target !== null);
    if (!target) {
      return;
    }
    const distance = Math.hypot(...target.offset);
    let suffix = "";
    if (state.interstellarTarget && state.mode === "manual" && state.warpPhase === "idle") {
      suffix = " · J to jump";
    } else if (state.closingSpeed > 10 && !state.arrived) {
      const eta = formatEta(distance / state.closingSpeed);
      if (eta) {
        suffix = ` · ETA ${eta}`;
      }
    }
    this.#targetName.textContent = nameOf(target.body);
    this.#targetKind.textContent = describe(target.body);
    this.#targetDistance.textContent = `${formatDistance(distance)}${suffix}`;

    const circumference = 94.25;
    const progress = state.scan.status === "already-scanned" ? 1 : state.scan.progress;
    this.#scanArc.style.strokeDashoffset = (circumference * (1 - progress)).toFixed(2);
    const scanning = state.scan.status === "scanning" || state.scan.status === "complete";
    const cataloged = state.scan.status === "already-scanned";
    this.#marker.classList.toggle("scanning", scanning);
    this.#marker.classList.toggle("cataloged", cataloged);
    if (cataloged) {
      this.#targetScan.textContent = "Cataloged in Codex";
    } else if (state.scan.status === "scanning") {
      this.#targetScan.textContent = `Scanning ${Math.round(progress * 100)}%`;
    } else if (state.scan.status === "out-of-range") {
      this.#targetScan.textContent = `Close within ${formatDistance(state.scan.range)} to scan`;
    } else {
      this.#targetScan.textContent = "Align crosshair to scan";
    }

    const width = window.innerWidth;
    const height = window.innerHeight;
    const point = this.#projected.set(...target.offset).applyMatrix4(camera.matrixWorldInverse);
    const behind = point.z > 0;
    point.applyMatrix4(camera.projectionMatrix);
    let x = point.x;
    let y = point.y;
    if (behind) {
      x = -x;
      y = -y;
    }
    const offScreen = behind || Math.abs(x) > 1 || Math.abs(y) > 1;
    if (offScreen) {
      const scale = 1 / Math.max(Math.abs(x), Math.abs(y), 1e-9);
      x *= scale;
      y *= scale;
    }
    const left = Math.min(width - EDGE_MARGIN, Math.max(EDGE_MARGIN, ((x + 1) / 2) * width));
    const top = Math.min(height - EDGE_MARGIN, Math.max(EDGE_MARGIN, ((1 - y) / 2) * height));
    this.#marker.style.transform = `translate(${left}px, ${top}px)`;
    this.#marker.classList.toggle("edge", offScreen);
    this.#marker.classList.toggle("flip", left > width * 0.7);
  }
}
