// Smooth rotational inertia and exponential damping for manual ship steering.

export interface AngularVelocity {
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
}

export interface SteeringInput {
  // Instantaneous mouse turn deltas in radians gathered this frame.
  readonly mouseYaw: number;
  readonly mousePitch: number;
  // Normalized held key axes in [-1, 1].
  readonly keyYaw: number;
  readonly keyPitch: number;
  readonly keyRoll: number;
}

export interface SteeringStep {
  readonly velocity: AngularVelocity;
  // Delta angles in radians to apply to the ship's orientation this frame.
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
  // Magnitude of current angular velocity in radians per second.
  readonly angularSpeed: number;
}

export const ZERO_ANGULAR_VELOCITY: AngularVelocity = { yaw: 0, pitch: 0, roll: 0 };

// Decay rates per second: higher values feel snappier while still easing mouse flicks and key releases.
const YAW_DAMPING = 10;
const PITCH_DAMPING = 10;
const ROLL_DAMPING = 8.5;
const KEY_TURN_RATE = 1.05;
const KEY_ROLL_RATE = 1.4;
const MAX_ANGULAR_RATE = 3.2;

function clampRate(value: number): number {
  return Math.max(-MAX_ANGULAR_RATE, Math.min(MAX_ANGULAR_RATE, value));
}

function stepAxis(
  current: number,
  mouseDelta: number,
  keyAxis: number,
  keyRate: number,
  damping: number,
  dt: number,
): { readonly velocity: number; readonly delta: number } {
  if (dt <= 0) {
    return { velocity: current, delta: 0 };
  }
  const target = keyAxis * keyRate;
  // Add mouse delta scaled by damping so the integral of the impulse over its decay tail equals `mouseDelta`.
  const excited = clampRate(current + mouseDelta * damping);
  const decay = Math.exp(-damping * dt);
  const next = clampRate(target + (excited - target) * decay);
  const effective = Math.abs(next) < 1e-6 && keyAxis === 0 ? 0 : next;
  // Exact integral of `target + (excited - target) * exp(-damping * t)` over [0, dt].
  const delta = target * dt + ((excited - target) * (1 - decay)) / damping;
  return { velocity: effective, delta };
}

// Advances rotational velocity by `dt` seconds and returns the frame's smoothed turn deltas.
export function stepSteering(current: AngularVelocity, input: SteeringInput, dt: number): SteeringStep {
  const yaw = stepAxis(current.yaw, input.mouseYaw, input.keyYaw, KEY_TURN_RATE, YAW_DAMPING, dt);
  const pitch = stepAxis(current.pitch, input.mousePitch, input.keyPitch, KEY_TURN_RATE, PITCH_DAMPING, dt);
  const roll = stepAxis(current.roll, 0, input.keyRoll, KEY_ROLL_RATE, ROLL_DAMPING, dt);
  const velocity: AngularVelocity = {
    yaw: yaw.velocity,
    pitch: pitch.velocity,
    roll: roll.velocity,
  };
  return {
    velocity,
    yaw: yaw.delta,
    pitch: pitch.delta,
    roll: roll.delta,
    angularSpeed: Math.hypot(velocity.yaw, velocity.pitch, velocity.roll),
  };
}
