import { type Position, translate, type Vec3 } from "../universe/position.ts";
import { avoid, type Obstacle, speedLimit } from "./governor.ts";

export interface Ship {
  position: Position;
  // In metres per second.
  velocity: Vec3;
}

// Where the pilot or the autopilot wants to go: a unit direction and a speed in metres per second.
export interface Intent {
  readonly direction: Vec3;
  readonly speed: number;
}

// Drag rates per second. Blend the velocity vector so even an about-face retains momentum.
const THRUST_RESPONSE = 3.2;
const BRAKE_RESPONSE = 5;
// Below this, in metres per second, the ship is at rest.
const REST_SPEED = 1;

function normalized(vector: Vec3): Vec3 {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  return length === 0 ? [0, 0, 0] : [vector[0] / length, vector[1] / length, vector[2] / length];
}

// Advances the ship by `dt` seconds toward `intent`, held under the speed limit of nearby bodies and steered
// around them. Returns the speed limit that applied, Infinity when nothing was near.
export function moveShip(ship: Ship, intent: Intent, obstacles: readonly Obstacle[], dt: number): number {
  if (dt <= 0) {
    return Infinity;
  }
  const response = intent.speed > 0 ? THRUST_RESPONSE : BRAKE_RESPONSE;
  const blend = -Math.expm1(-response * dt);
  const [x, y, z] = ship.velocity;
  const dx = intent.direction[0] * intent.speed - x;
  const dy = intent.direction[1] * intent.speed - y;
  const dz = intent.direction[2] * intent.speed - z;
  // Integrate the exponential over the frame. In a turn the path and the final velocity differ, so
  // check the swept direction as well as the velocity that carries over into the next frame.
  const governed = (weight: number) => {
    const v: Vec3 = [x + dx * weight, y + dy * weight, z + dz * weight];
    const limit = speedLimit(obstacles, normalized(v), dt);
    const speed = Math.hypot(...v);
    const scale = speed > limit ? limit / speed : 1;
    return { limit, velocity: avoid([v[0] * scale, v[1] * scale, v[2] * scale], obstacles) };
  };
  const travel = governed(1 - blend / (response * dt));
  const [vx, vy, vz] = travel.velocity;
  ship.position = translate(ship.position, [vx * dt, vy * dt, vz * dt]);
  const next = governed(blend);
  ship.velocity = intent.speed === 0 && Math.hypot(...next.velocity) < REST_SPEED ? [0, 0, 0] : next.velocity;
  return travel.limit;
}
