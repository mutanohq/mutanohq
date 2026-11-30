import { describe, expect, it } from "vitest";

import { createRandom, hashInts, poisson, valueNoise3 } from "./random.ts";

describe("hashInts", () => {
  it("returns the same unsigned 32-bit hash for the same input", () => {
    const hash = hashInts([7, -3, 12]);
    expect(hash).toBe(hashInts([7, -3, 12]));
    expect(Number.isInteger(hash) && hash >= 0 && hash < 2 ** 32).toBe(true);
  });

  it("tells apart integers that share their low 32 bits", () => {
    expect(hashInts([2 ** 32])).not.toBe(hashInts([0]));
    expect(hashInts([-1])).not.toBe(hashInts([2 ** 32 - 1]));
  });

  it("depends on the order of its inputs", () => {
    expect(hashInts([1, 2])).not.toBe(hashInts([2, 1]));
  });
});

describe("createRandom", () => {
  it("repeats its sequence for the same seed and stays in [0, 1)", () => {
    const a = createRandom(42);
    const b = createRandom(42);
    for (let i = 0; i < 1000; i++) {
      const value = a();
      expect(value).toBe(b());
      expect(value >= 0 && value < 1).toBe(true);
    }
  });

  it("gives a different sequence for a different seed", () => {
    expect(createRandom(1)()).not.toBe(createRandom(2)());
  });
});

describe("poisson", () => {
  it.each([0.3, 4, 80])("averages its mean %f over many draws", (mean) => {
    const random = createRandom(9);
    let sum = 0;
    const draws = 20_000;
    for (let i = 0; i < draws; i++) {
      sum += poisson(random, mean);
    }
    expect(sum / draws).toBeCloseTo(mean, mean < 1 ? 1 : 0);
  });

  it("returns zero for a zero mean", () => {
    expect(poisson(createRandom(3), 0)).toBe(0);
  });
});

describe("valueNoise3", () => {
  it("is deterministic, stays in [0, 1), and changes smoothly", () => {
    for (let i = 0; i < 200; i++) {
      const x = i * 0.37;
      const value = valueNoise3(5, x, -x * 0.5, 2.1);
      expect(value).toBe(valueNoise3(5, x, -x * 0.5, 2.1));
      expect(value >= 0 && value < 1).toBe(true);
      expect(Math.abs(valueNoise3(5, x + 1e-4, -x * 0.5, 2.1) - value)).toBeLessThan(1e-2);
    }
  });
});
