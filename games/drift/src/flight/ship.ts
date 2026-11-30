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

// How fast the ship's speed and heading follow the intent, per second. Speed follows in its logarithm, so
// going from walking pace to light-years per second takes as long as the way back.
const SPEED_RESPONSE = 2.5;
const HEADING_RESPONSE = 4;
// Below this, in metres per second, the ship is at rest.
const REST_SPEED = 1;

function normalized(vector: Vec3): Vec3 {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  return length === 0 ? [0, 0, 0] : [vector[0] / length, vector[1] / length, vector[2] / length];
}

// Advances the ship by `dt` seconds toward `intent`, held under the speed limit of nearby bodies and steered
// around them. Returns the speed limit that applied, Infinity when nothing was near.
export function moveShip(ship: Ship, intent: Intent, obstacles: readonly Obstacle[], dt: number): number {
  const currentSpeed = Math.hypot(ship.velocity[0], ship.velocity[1], ship.velocity[2]);
  const headingBlend = 1 - Math.exp(-dt * HEADING_RESPONSE);
  const heading = currentSpeed === 0 ? intent.direction : normalized(ship.velocity);
  const direction = normalized([
    heading[0] + (intent.direction[0] - heading[0]) * headingBlend,
    heading[1] + (intent.direction[1] - heading[1]) * headingBlend,
    heading[2] + (intent.direction[2] - heading[2]) * headingBlend,
  ]);

  const limit = speedLimit(obstacles, direction, dt);
  const targetSpeed = Math.min(intent.speed, limit);
  const speedBlend = 1 - Math.exp(-dt * SPEED_RESPONSE);
  const logSpeed =
    Math.log(Math.max(currentSpeed, REST_SPEED)) +
    (Math.log(Math.max(targetSpeed, REST_SPEED)) - Math.log(Math.max(currentSpeed, REST_SPEED))) * speedBlend;
  let speed = Math.exp(logSpeed);
  if (speed <= REST_SPEED * 1.01 && targetSpeed < REST_SPEED) {
    speed = 0;
  }
  speed = Math.min(speed, limit);

  const velocity = avoid([direction[0] * speed, direction[1] * speed, direction[2] * speed], obstacles);
  ship.velocity = velocity;
  ship.position = translate(ship.position, [velocity[0] * dt, velocity[1] * dt, velocity[2] * dt]);
  return limit;
}
