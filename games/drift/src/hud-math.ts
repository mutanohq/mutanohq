export interface CompassProjection {
  readonly x: number;
  readonly y: number;
  readonly ahead: boolean;
}

// Projects a camera-space offset vector onto the 3D target compass disc (x right, y up in [-1, 1]).
export function projectCompassVector(localOffset: readonly [number, number, number]): CompassProjection {
  const [lx, ly, lz] = localOffset;
  const mag = Math.hypot(lx, ly, lz);
  if (mag < 1e-9) {
    return { x: 0, y: 0, ahead: true };
  }
  return {
    x: lx / mag,
    y: ly / mag,
    ahead: lz <= 0,
  };
}
