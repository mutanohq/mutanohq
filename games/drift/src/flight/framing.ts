const ORBIT_RESPONSE = 24;

export class CameraAxis {
  value = 0;
  target = 0;
  #velocity = 0;

  advance(dt: number): void {
    // Exact critically damped spring over the frame, including the momentum from the last drag.
    const error = this.value - this.target;
    const drift = (this.#velocity + ORBIT_RESPONSE * error) * dt;
    const decay = Math.exp(-ORBIT_RESPONSE * dt);
    this.value = this.target + (error + drift) * decay;
    this.#velocity = (this.#velocity - ORBIT_RESPONSE * drift) * decay;
  }

  recenterYaw(): void {
    this.value = Math.atan2(Math.sin(this.value), Math.cos(this.value));
    this.#velocity = 0;
    this.target = 0;
  }
}

export function lensMagnification(radii: number): number {
  const t = Math.max(0, Math.min(1, (32 - radii) / 22));
  return 1 + 1.85 * t * t * (3 - 2 * t);
}
