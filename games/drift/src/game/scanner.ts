import type { Body } from "../universe/describe.ts";

export type ScanStatus = "idle" | "out-of-range" | "scanning" | "complete" | "already-scanned";

export interface ScanInput {
  readonly target: Body | null;
  readonly distance: number;
  readonly aligned: boolean;
  readonly dt: number;
  readonly alreadyScanned: boolean;
  readonly rangeMultiplier: number;
  readonly speedMultiplier: number;
}

export interface ScanState {
  readonly status: ScanStatus;
  readonly progress: number;
  readonly range: number;
  readonly justCompleted: boolean;
}

const DECAY_RATE = 0.45;

// Effective scan distance in metres so players must approach within dramatic scale without kissing the hull.
export function scanRangeOf(body: Body, rangeMultiplier = 1): number {
  const factor = Math.max(0.5, rangeMultiplier);
  switch (body.kind) {
    case "planet":
      return (body.ring ? Math.max(4.5, 2.2 * body.ring.outer) : 4.5) * body.radius * factor;
    case "star":
      return 12 * body.radius * factor;
    case "black-hole":
      return 35 * body.radius * factor;
    case "nebula":
      return 1.15 * body.radius * factor;
  }
}

export function scanDurationOf(body: Body, speedMultiplier = 1): number {
  const speed = Math.max(0.5, speedMultiplier);
  return (body.kind === "black-hole" ? 2.8 : 2.2) / speed;
}

// Tracks continuous target lock progress while holding alignment within active scan range.
export class Scanner {
  #targetId: number | null = null;
  #progress = 0;

  reset(): void {
    this.#targetId = null;
    this.#progress = 0;
  }

  step(input: ScanInput): ScanState {
    const target = input.target;
    if (!target) {
      this.#targetId = null;
      this.#progress = 0;
      return { status: "idle", progress: 0, range: 0, justCompleted: false };
    }
    if (this.#targetId !== target.id) {
      this.#targetId = target.id;
      this.#progress = 0;
    }

    const range = scanRangeOf(target, input.rangeMultiplier);
    if (input.alreadyScanned) {
      this.#progress = 1;
      return { status: "already-scanned", progress: 1, range, justCompleted: false };
    }

    if (input.distance <= range && input.aligned) {
      const duration = scanDurationOf(target, input.speedMultiplier);
      const next = Math.min(1, this.#progress + Math.max(0, input.dt) / duration);
      const justCompleted = next >= 1 && this.#progress < 1;
      this.#progress = next;
      return {
        status: next >= 1 ? "complete" : "scanning",
        progress: next,
        range,
        justCompleted,
      };
    }

    this.#progress = Math.max(0, this.#progress - Math.max(0, input.dt) * DECAY_RATE);
    return {
      status: input.distance > range ? "out-of-range" : "idle",
      progress: this.#progress,
      range,
      justCompleted: false,
    };
  }
}
