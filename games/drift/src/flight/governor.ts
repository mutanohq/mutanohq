import type { Vec3 } from "../universe/position.ts";

// A body the ship must stay clear of. `offset` runs from the ship to the body's centre, in metres. Inside
// `influenceRadius` the body limits the ship's speed; the ship never comes closer than `safeRadius`, which
// is set where the body still looks right up close. Within `cushion` metres of the safe radius, the part of
// the ship's motion heading toward the body fades away.
export interface Obstacle {
  readonly offset: Vec3;
  readonly safeRadius: number;
  readonly influenceRadius: number;
  readonly cushion: number;
}

// Inside a body's influence the ship covers at most this fraction of its clearance per second, so an
// approach slows smoothly and never reaches the safe radius, at any speed or frame rate up to one second.
export const RESPONSE = 0.85;
// The smallest clearance the limit uses, as a fraction of the safe radius, so a ship resting at the safe
// radius can still move away.
const MIN_CLEARANCE = 0.05;
const INFLUENCE_ENTRY = 0.99;

// The fastest the ship may go, in metres per second, heading along the unit vector `direction` for `dt`
// seconds. Inside a body's influence the limit applies only when heading toward the body (`along > 0`),
// so leaving a planet is never choked. Outside, a body whose influence lies across the path stops the ship
// at its edge, so no frame, however fast, jumps through it.
export function speedLimit(obstacles: readonly Obstacle[], direction: Vec3, dt: number): number {
  let limit = Infinity;
  for (const { offset, safeRadius, influenceRadius } of obstacles) {
    if (influenceRadius <= 0) {
      continue;
    }
    const distance = Math.hypot(offset[0], offset[1], offset[2]);
    const along = offset[0] * direction[0] + offset[1] * direction[1] + offset[2] * direction[2];
    if (distance < influenceRadius) {
      if (along <= 0) {
        continue;
      }
      const clearance = Math.max(distance - safeRadius, MIN_CLEARANCE * safeRadius);
      // Only the inward component spends clearance. A grazing pass should
      // not lose its sideways speed for pointing a fraction below the limb.
      limit = Math.min(limit, RESPONSE * clearance * (distance / along));
      continue;
    }
    // Aim just inside the edge, so the frame that stops there leaves the ship inside and the clearance rule
    // takes over.
    const edge = influenceRadius * INFLUENCE_ENTRY;
    const missSquared = distance * distance - along * along;
    if (along > 0 && missSquared < edge * edge) {
      const entry = along - Math.sqrt(edge * edge - missSquared);
      limit = Math.min(limit, entry / dt);
    }
  }
  return limit;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Bends `velocity`, in metres per second, so it slides around bodies instead of into them: the part heading
// toward a body fades out over its cushion and is gone at its safe radius, and a ship already inside is
// pushed back out.
export function avoid(velocity: Vec3, obstacles: readonly Obstacle[]): Vec3 {
  let [vx, vy, vz] = velocity;
  for (const { offset, safeRadius, cushion } of obstacles) {
    const distance = Math.hypot(offset[0], offset[1], offset[2]);
    if (distance >= safeRadius + cushion || distance === 0) {
      continue;
    }
    // Unit vector from the body out to the ship.
    const nx = -offset[0] / distance;
    const ny = -offset[1] / distance;
    const nz = -offset[2] / distance;
    const outward = vx * nx + vy * ny + vz * nz;
    if (outward < 0) {
      const removed = outward * smoothstep(safeRadius + cushion, safeRadius, distance);
      vx -= nx * removed;
      vy -= ny * removed;
      vz -= nz * removed;
    }
    if (distance < safeRadius) {
      const push = RESPONSE * (safeRadius - distance);
      vx += nx * push;
      vy += ny * push;
      vz += nz * push;
    }
  }
  return [vx, vy, vz];
}
