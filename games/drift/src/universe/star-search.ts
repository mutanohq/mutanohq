import type { Star } from "./bodies.ts";
import { offsetTo, type Position } from "./position.ts";
import { LIGHT_YEAR } from "./units.ts";

// The home system and development placements only need a small prefix of the distance order.
export function nearestStars(stars: readonly Star[], options: { from: Position; limit: number }): Star[] {
  const { from, limit } = options;
  if (limit <= 0) {
    return [];
  }
  const best: { star: Star; distance: number }[] = [];
  for (const star of stars) {
    const distance = Math.hypot(...offsetTo(from, star.ly));
    if (best.length === limit && best[limit - 1]!.distance <= distance) {
      continue;
    }
    let index = best.length;
    while (index > 0 && best[index - 1]!.distance > distance) {
      index--;
    }
    best.splice(index, 0, { star, distance });
    if (best.length > limit) {
      best.pop();
    }
  }
  return best.map((entry) => entry.star);
}

export const LOCAL_RANGE = 0.5 * LIGHT_YEAR;

// A new sector set replaces the catalog. Keep at most one neighborhood per live catalog.
const neighborhoods = new WeakMap<readonly Star[], { anchor: Position; candidates: Star[] }>();

// A conservative subset for local encounters, closest centre/surface and strongest light.
// Keep exact distances, orbits and flux in the callers, including after the ship moves.
export function localStars(stars: readonly Star[], position: Position): readonly Star[] {
  const cached = neighborhoods.get(stars);
  if (cached) {
    const { cell, local } = cached.anchor;
    const moved = Math.hypot(
      (position.cell[0] - cell[0]) * LIGHT_YEAR + (position.local[0] - local[0]),
      (position.cell[1] - cell[1]) * LIGHT_YEAR + (position.local[1] - local[1]),
      (position.cell[2] - cell[2]) * LIGHT_YEAR + (position.local[2] - local[2]),
    );
    if (moved <= LOCAL_RANGE) {
      return cached.candidates;
    }
  }

  // Until the next rebuild a star's distance can change by at most LOCAL_RANGE.
  // Discard only when a previous star is guaranteed to beat it throughout that ball.
  const candidates: Star[] = [];
  let nearestUpper = Infinity;
  let brightestLower = 0;
  for (const star of stars) {
    const distance = Math.hypot(...offsetTo(position, star.ly));
    const near = distance - LOCAL_RANGE;
    const far = distance + LOCAL_RANGE;
    if (near <= LOCAL_RANGE || near - star.radius <= nearestUpper || star.luminosity >= brightestLower * near * near) {
      candidates.push(star);
      nearestUpper = Math.min(nearestUpper, far);
      brightestLower = Math.max(brightestLower, star.luminosity / (far * far));
    }
  }
  neighborhoods.set(stars, { anchor: position, candidates });
  return candidates;
}
