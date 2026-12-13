import { describe, expect, it } from "vitest";

import type { Star } from "./bodies.ts";
import { offsetTo, positionAt, translate } from "./position.ts";
import { localStars, nearestStars } from "./star-search.ts";
import { LIGHT_YEAR } from "./units.ts";
import { Universe } from "./universe.ts";

const origin = positionAt([0.5, 0.5, 0.5]);

function star(id: number, x: number): Star {
  return {
    kind: "star",
    id,
    ly: [x, 0.5, 0.5],
    luminosity: 1,
    radius: 1,
    mass: 1,
    stage: "main-sequence",
    temperature: 5772,
    color: [1, 1, 1],
  };
}

describe("nearestStars", () => {
  it("retains catalog order at ties, including the last place", () => {
    const stars = [star(1, 2), star(2, 1), star(3, 0), star(4, 1), star(5, 0.6)];
    expect(nearestStars(stars, { from: origin, limit: 3 }).map((s) => s.id)).toEqual([5, 2, 3]);
    expect(nearestStars(stars, { from: origin, limit: 10 })).toHaveLength(5);
    expect(nearestStars([], { from: origin, limit: 40 })).toEqual([]);
    expect(nearestStars(stars, { from: origin, limit: 0 })).toEqual([]);
  });

  it.each([40, 400])("matches an exhaustive distance sort for the nearest %i stars", (limit) => {
    const universe = new Universe(2);
    universe.update(origin);
    const sorted = universe.stars
      .map((body) => ({ body, distance: Math.hypot(...offsetTo(origin, body.ly)) }))
      .sort((a, b) => a.distance - b.distance);
    expect(nearestStars(universe.stars, { from: origin, limit })).toEqual(
      sorted.slice(0, limit).map((entry) => entry.body),
    );
  });
});

describe("localStars", () => {
  it("keeps local obstacles, large surfaces, and faraway lights as the ship moves", () => {
    const large = { ...star(3, 4), radius: 3.45 * LIGHT_YEAR };
    const light = { ...star(4, 70), luminosity: 1e8 };
    const stars = [star(1, 0.6), star(2, 1.5), large, light, star(5, 50)];
    const nearby = localStars(stars, origin);
    expect(nearby).toEqual(expect.arrayContaining(stars.slice(0, 4)));
    expect(nearby.length).toBeLessThan(stars.length);
    expect(localStars(stars, positionAt([1, 0.5, 0.5]))).toContain(stars[1]);
    expect(localStars(stars, positionAt(stars[4]!.ly))).toContain(stars[4]);
    expect(localStars([light], origin)).toEqual([light]);
  });

  it("retains every possible winner and every local system across a cell boundary", () => {
    const universe = new Universe(1);
    universe.update(origin);
    const stars = universe.stars;
    localStars(stars, origin);
    for (const step of [-0.5, -0.15, 0, 0.5, 6]) {
      const position = translate(origin, [step * LIGHT_YEAR, 0, 0]);
      const candidates = localStars(stars, position);
      const distance = (body: Star) => Math.hypot(...offsetTo(position, body.ly));
      const brightest = (body: Star) => -body.luminosity / distance(body) ** 2;
      for (const score of [distance, brightest, (body: Star) => distance(body) - body.radius]) {
        const best = stars.reduce((a, b) => (score(a) <= score(b) ? a : b));
        expect(candidates).toContain(best);
      }
      expect(candidates.filter((body) => distance(body) <= 0.5 * LIGHT_YEAR)).toEqual(
        stars.filter((body) => distance(body) <= 0.5 * LIGHT_YEAR),
      );
    }
  });
});
