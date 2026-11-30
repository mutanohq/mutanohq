import { LIGHT_YEAR } from "./units.ts";

export type Vec3 = [number, number, number];

// A place in the universe, split so it stays precise however far the ship goes: `cell` is the whole
// light-years on each axis and `local` the metres inside that cell, in [0, LIGHT_YEAR). A single double
// in metres would lose metre precision past about a light-year from the origin.
export interface Position {
  readonly cell: Vec3;
  readonly local: Vec3;
}

function normalize(cell: Vec3, local: Vec3): Position {
  const nextCell: Vec3 = [0, 0, 0];
  const nextLocal: Vec3 = [0, 0, 0];
  for (let axis = 0; axis < 3; axis++) {
    const carry = Math.floor(local[axis]! / LIGHT_YEAR);
    nextCell[axis] = cell[axis]! + carry;
    nextLocal[axis] = local[axis]! - carry * LIGHT_YEAR;
  }
  return { cell: nextCell, local: nextLocal };
}

export function positionAt(ly: Vec3): Position {
  const cell: Vec3 = [Math.floor(ly[0]), Math.floor(ly[1]), Math.floor(ly[2])];
  return normalize(cell, [
    (ly[0] - cell[0]) * LIGHT_YEAR,
    (ly[1] - cell[1]) * LIGHT_YEAR,
    (ly[2] - cell[2]) * LIGHT_YEAR,
  ]);
}

export function translate(position: Position, metres: Vec3): Position {
  return normalize(position.cell, [
    position.local[0] + metres[0],
    position.local[1] + metres[1],
    position.local[2] + metres[2],
  ]);
}

// The vector in metres from `position` to a point given in absolute light-years.
export function offsetTo(position: Position, ly: Vec3): Vec3 {
  return [
    (ly[0] - position.cell[0]) * LIGHT_YEAR - position.local[0],
    (ly[1] - position.cell[1]) * LIGHT_YEAR - position.local[1],
    (ly[2] - position.cell[2]) * LIGHT_YEAR - position.local[2],
  ];
}

export function absoluteLy(position: Position): Vec3 {
  return [
    position.cell[0] + position.local[0] / LIGHT_YEAR,
    position.cell[1] + position.local[1] / LIGHT_YEAR,
    position.cell[2] + position.local[2] / LIGHT_YEAR,
  ];
}
