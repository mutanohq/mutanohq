import { type PerspectiveCamera, Vector3 } from "three";

import type { FlightGear } from "./flight/regimes.ts";
import { hoverFeel, PULL_CUTOFF_RADII } from "./flight/tides.ts";
import type { WarpPhase } from "./flight/warp.ts";
import { formatAcceleration, formatDistance, formatQuantity, formatSpeed } from "./format.ts";
import type { ScanState } from "./game/scanner.ts";
import { projectCompassVector } from "./hud-math.ts";
import type { CameraMode } from "./render/ship.ts";
import type { BlackHole } from "./universe/bodies.ts";
import { type Body, describe, nameOf } from "./universe/describe.ts";
import type { Vec3 } from "./universe/position.ts";
import { STANDARD_GRAVITY } from "./universe/units.ts";

export type Mode = "manual" | "autopilot" | "wander";

const MODE_LABELS: Readonly<Record<Mode, string>> = {
  manual: "Manual",
  autopilot: "Autopilot",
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

const EDGE_MARGIN = 34;
const PROXIMITY_RADII = 1e6;
const LETHAL_STRETCH = 100;
const MAX_SIGNALS = 8;
const SIGNAL_TAG_RADIUS = 180;

export interface HudSignal {
  readonly id: number;
  readonly body: Body;
  readonly offset: Vec3;
  readonly distance: number;
  readonly scanned: boolean;
}

// Arc geometry matching SVG path `M 52 186 A 155 155 0 0 1 52 14`.
const ARC_RADIUS = 155;
const ARC_CX = 52 + Math.sqrt(ARC_RADIUS * ARC_RADIUS - 86 * 86);
const ARC_CY = 100;
const ARC_A0 = Math.atan2(86, 52 - ARC_CX);
const ARC_A1 = Math.PI * 2 + Math.atan2(-86, 52 - ARC_CX);
const SCAN_CIRCUMFERENCE = 2 * Math.PI * 17;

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
  readonly nearest: { readonly body: Body; readonly distance: number; readonly offset: Vec3 } | null;
  readonly blackHole: { readonly body: BlackHole; readonly radii: number } | null;
  readonly pull: boolean;
  readonly scan: ScanState;
  readonly signals?: readonly HudSignal[];
  readonly guidingId: number | null;
}

export interface ToastAction {
  readonly label: string;
  onClick(): void;
}

export interface BannerOptions {
  readonly eyebrow: string;
  readonly title: string;
  readonly subtitle: string;
  readonly tone?: "survey" | "milestone";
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

// On-glass spacecraft canopy avionics, 3D target compass, optical target reticle, and survey banners.
export class Hud {
  readonly #root = element("hud");
  readonly #speed = element("hud-speed");
  readonly #throttlePct = element("hud-throttle-pct");
  readonly #driveState = element("hud-drive-state");
  readonly #throttleArc = element("hud-throttle-arc");
  readonly #throttlePip = element("hud-throttle-pip");
  readonly #mode = element("hud-mode");
  readonly #envFlag = element("hud-env-flag");
  readonly #muteFlag = element("hud-mute-flag");
  readonly #audio = element("hud-audio");
  readonly #crosshair = element("hud-crosshair");
  readonly #nearest = element("hud-nearest");
  readonly #compass = element("hud-compass");
  readonly #compassPip = element("hud-compass-pip");

  readonly #gravity = element("hud-gravity");
  readonly #gravityHead = element("hud-gravity-head");
  readonly #gravHorizon = element("hud-grav-horizon");
  readonly #gravForce = element("hud-grav-force");
  readonly #gravTide = element("hud-grav-tide");
  readonly #gravClock = element("hud-grav-clock");

  readonly #marker = element("hud-target");
  readonly #bracket = element("hud-bracket");
  readonly #targetName = element("hud-target-name");
  readonly #targetKind = element("hud-target-kind");
  readonly #targetDistance = element("hud-target-distance");
  readonly #targetScan = element("hud-target-scan");
  readonly #scanArc = element("hud-scan-arc");
  readonly #edgeArrow = element("hud-edge-arrow");

  readonly #banner = element("hud-banner");
  readonly #bannerEyebrow = element("hud-banner-eyebrow");
  readonly #bannerTitle = element("hud-banner-title");
  readonly #bannerSub = element("hud-banner-sub");

  readonly #toast = element("hud-toast");
  readonly #toastTitle = element("hud-toast-title");
  readonly #toastSubtitle = element("hud-toast-subtitle");
  readonly #toastAction = element("hud-toast-action") as HTMLButtonElement;
  readonly #hint = element("hud-hint");
  readonly #signalsHost = element("hud-signals");
  readonly #signalNodes: {
    readonly root: HTMLDivElement;
    readonly tag: HTMLSpanElement;
  }[] = [];
  readonly #projected = new Vector3();

  #bannerTimer: number | null = null;
  #toastTimer: number | null = null;
  #pendingAction: (() => void) | null = null;

  constructor(_seed: number) {
    for (let i = 0; i < MAX_SIGNALS; i++) {
      const root = document.createElement("div");
      root.className = "hud-signal";
      const pip = document.createElement("span");
      pip.className = "signal-pip";
      const tag = document.createElement("span");
      tag.className = "signal-tag";
      root.append(pip, tag);
      this.#signalsHost.append(root);
      this.#signalNodes.push({ root, tag });
    }
    this.#toastAction.addEventListener("click", () => {
      const action = this.#pendingAction;
      this.hideToast();
      if (action) {
        action();
      }
    });
  }

  setSeed(_seed: number, _worldName?: string): void {
    // Sector identity now lives in the unified Ship Computer Deck header rather than the flight canopy.
  }

  setVisible(visible: boolean): void {
    this.#root.classList.toggle("hidden", !visible);
  }

  toggle(): void {
    this.#root.classList.toggle("hidden");
  }

  setHint(visible: boolean): void {
    this.#hint.classList.toggle("gone", !visible);
  }

  showBanner(options: BannerOptions, durationMs = 4600): void {
    this.#bannerEyebrow.textContent = options.eyebrow;
    this.#bannerTitle.textContent = options.title;
    this.#bannerSub.textContent = options.subtitle;
    this.#banner.classList.toggle("milestone", options.tone === "milestone");
    this.#banner.classList.remove("shown");
    void this.#banner.offsetWidth;
    this.#banner.classList.add("shown");
    if (this.#bannerTimer !== null) {
      window.clearTimeout(this.#bannerTimer);
    }
    this.#bannerTimer = window.setTimeout(() => {
      this.#banner.classList.remove("shown");
      this.#bannerTimer = null;
    }, durationMs);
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
    this.#root.classList.toggle("in-cockpit", state.cameraMode === "cockpit");
    if (state.warpPhase !== "idle") {
      this.#speed.textContent = WARP_LABELS[state.warpPhase];
      this.#throttlePct.textContent = "Warp";
      this.#driveState.textContent = GEAR_LABELS.hyperdrive;
    } else {
      this.#speed.textContent = formatSpeed(state.speed);
      const pct = Math.round(state.throttle * 100);
      this.#throttlePct.textContent = state.mode === "manual" ? `${pct}%${state.boost ? " Boost" : ""}` : "Auto";
      this.#driveState.textContent = state.boost && state.gear === "normal" ? "Boost" : GEAR_LABELS[state.gear];
    }

    const frac = state.warpPhase !== "idle" ? 1 : Math.min(1, Math.max(0, state.throttle));
    this.#throttleArc.style.strokeDashoffset = (100 * (1 - frac)).toFixed(1);
    const angle = ARC_A0 + frac * (ARC_A1 - ARC_A0);
    const pipX = ARC_CX + ARC_RADIUS * Math.cos(angle);
    const pipY = ARC_CY + ARC_RADIUS * Math.sin(angle);
    this.#throttlePip.setAttribute("cx", pipX.toFixed(1));
    this.#throttlePip.setAttribute("cy", pipY.toFixed(1));

    const boostTone = state.boost && state.gear === "normal";
    const pulseTone = state.gear !== "normal" || state.warpPhase !== "idle";
    this.#throttleArc.classList.toggle("boost", boostTone);
    this.#throttleArc.classList.toggle("pulse", pulseTone);
    this.#throttlePip.classList.toggle("boost", boostTone);
    this.#throttlePip.classList.toggle("pulse", pulseTone);
    this.#driveState.classList.toggle("boost", boostTone);
    this.#driveState.classList.toggle("pulse", pulseTone);

    const camLabel = state.cameraMode === "orbit" && state.orbitLocked ? "Orbit lock" : CAMERA_LABELS[state.cameraMode];
    const modeLabel =
      state.mode === "autopilot" && state.arrived && state.target
        ? `Orbiting ${nameOf(state.target.body)}`
        : MODE_LABELS[state.mode];
    this.#mode.textContent = `${modeLabel} · ${camLabel}`;

    const envParts = [state.inEclipse ? "Eclipse shadow" : "", state.limited ? "Surface proximity" : ""].filter(
      (part) => part.length > 0,
    );
    this.#envFlag.textContent = envParts.join(" · ");
    this.#envFlag.classList.toggle("hidden", envParts.length === 0);

    this.#muteFlag.classList.toggle("hidden", !state.muted);
    this.#audio.innerHTML = state.muted ? "<kbd>M</kbd> Muted" : "<kbd>M</kbd> Sound";
    this.#crosshair.classList.toggle("hidden", state.cameraMode === "orbit" || state.warpPhase !== "idle");

    this.#nearest.textContent = state.nearest
      ? `${nameOf(state.nearest.body)} · ${formatDistance(state.nearest.distance)}`
      : "Deep void";

    this.#updateCompass(state, camera);
    this.#updateGravity(state);
    this.#updateSignals(state, camera);
    this.#updateTarget(state, camera);
  }

  #updateSignals(state: HudState, camera: PerspectiveCamera): void {
    const signals = state.signals;
    if (!signals || signals.length === 0 || state.warpPhase !== "idle") {
      for (const node of this.#signalNodes) {
        node.root.classList.remove("shown");
      }
      return;
    }
    const width = window.innerWidth;
    const height = window.innerHeight;
    const cx = width * 0.5;
    const cy = height * 0.5;
    const targetId = state.target?.body.id ?? null;

    let slot = 0;
    let closest = Math.min(SIGNAL_TAG_RADIUS, width * 0.21);
    let focus = -1;
    for (const signal of signals) {
      if (slot >= MAX_SIGNALS) {
        break;
      }
      if (signal.id === targetId || signal.distance <= 0) {
        continue;
      }
      if (signal.body.radius / signal.distance > 0.08) {
        continue;
      }
      const point = this.#projected.set(...signal.offset).applyMatrix4(camera.matrixWorldInverse);
      if (point.z >= 0) {
        continue;
      }
      point.applyMatrix4(camera.projectionMatrix);
      if (Math.abs(point.x) > 0.94 || Math.abs(point.y) > 0.92) {
        continue;
      }
      const left = (point.x + 1) * 0.5 * width;
      const top = (1 - point.y) * 0.5 * height;
      const node = this.#signalNodes[slot]!;
      slot += 1;

      node.root.className = `hud-signal shown ${signal.body.kind}${signal.scanned ? " scanned" : ""}`;
      node.root.style.left = `${left.toFixed(1)}px`;
      node.root.style.top = `${top.toFixed(1)}px`;

      const centerDist = Math.hypot(left - cx, top - cy);
      const guided = signal.id === state.guidingId;
      if (guided || centerDist < closest) {
        closest = guided ? -1 : centerDist;
        focus = slot - 1;
        node.tag.textContent = `${guided ? "Pulse · " : ""}${nameOf(signal.body)} · ${formatDistance(signal.distance)}`;
        node.root.classList.toggle("guided", guided);
      }
    }
    if (focus >= 0) {
      this.#signalNodes[focus]!.root.classList.add("focused");
    }
    for (let i = slot; i < MAX_SIGNALS; i++) {
      this.#signalNodes[i]!.root.classList.remove("shown");
    }
  }

  #updateCompass(state: HudState, camera: PerspectiveCamera): void {
    const tracked = state.target ?? state.nearest;
    if (!tracked) {
      this.#compass.classList.add("idle");
      this.#compassPip.setAttribute("cx", "22");
      this.#compassPip.setAttribute("cy", "22");
      return;
    }
    this.#compass.classList.remove("idle");
    const local = this.#projected.set(...tracked.offset).applyMatrix4(camera.matrixWorldInverse);
    const proj = projectCompassVector([local.x, local.y, local.z]);
    const px = 22 + proj.x * 15;
    const py = 22 - proj.y * 15;
    this.#compassPip.setAttribute("cx", px.toFixed(1));
    this.#compassPip.setAttribute("cy", py.toFixed(1));
    this.#compassPip.classList.toggle("ahead", proj.ahead);
    this.#compassPip.classList.toggle("behind", !proj.ahead);
    this.#compassPip.classList.toggle("passive", state.target === null);
  }

  #updateGravity(state: HudState): void {
    if (!state.blackHole || state.blackHole.radii >= PROXIMITY_RADII) {
      this.#gravity.classList.remove("shown", "critical");
      return;
    }
    const radii = state.blackHole.radii;
    const hole = state.blackHole.body;
    const clockRate = Math.sqrt(Math.max(0, 1 - 1 / radii));
    const feel = hoverFeel(hole.radius, radii * hole.radius);
    const lethal = feel.stretch / STANDARD_GRAVITY > LETHAL_STRETCH;
    const capturing = state.pull && radii < PULL_CUTOFF_RADII;

    this.#gravity.classList.add("shown");
    this.#gravity.classList.toggle("critical", radii < 40 || lethal);
    this.#gravityHead.textContent = `${nameOf(hole)} · Gravity well${capturing ? " · pulling inward" : ""}`;
    this.#gravHorizon.textContent = `${formatQuantity(radii)} Rs`;
    this.#gravForce.textContent = formatAcceleration(feel.gravity);
    this.#gravTide.textContent = `${formatAcceleration(feel.stretch)}${lethal ? " · Lethal" : ""}`;
    this.#gravClock.textContent = `${(clockRate * 100).toFixed(clockRate > 0.999 ? 3 : 1)}%`;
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

    const progress = state.scan.status === "already-scanned" ? 1 : state.scan.progress;
    this.#scanArc.style.strokeDashoffset = (SCAN_CIRCUMFERENCE * (1 - progress)).toFixed(2);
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
      const rad = Math.atan2(-y, x);
      const deg = (rad * 180) / Math.PI;
      const ax = 20 + Math.cos(rad) * 23;
      const ay = 20 + Math.sin(rad) * 23;
      this.#edgeArrow.style.transform = `translate(${ax.toFixed(1)}px, ${ay.toFixed(1)}px) translate(-50%, -50%) rotate(${deg.toFixed(1)}deg)`;
    }
    const left = Math.min(width - EDGE_MARGIN, Math.max(EDGE_MARGIN, ((x + 1) / 2) * width));
    const top = Math.min(height - EDGE_MARGIN, Math.max(EDGE_MARGIN, ((1 - y) / 2) * height));
    this.#bracket.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
    this.#marker.classList.toggle("edge", offScreen);
  }
}
