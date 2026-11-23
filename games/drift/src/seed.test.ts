import { describe, expect, it } from "vitest";

import { parseSeed, randomSeed } from "./seed.ts";

describe("parseSeed", () => {
  it("accepts whole numbers across the seed range", () => {
    expect(parseSeed("0")).toBe(0);
    expect(parseSeed("42")).toBe(42);
    expect(parseSeed("4294967295")).toBe(4294967295);
  });

  it("rejects missing, malformed, and out-of-range seeds", () => {
    for (const text of [null, "", " 42", "42 ", "-1", "1e3", "4.2", "0x10", "abc", "4294967296", "99999999999"]) {
      expect(parseSeed(text)).toBeNull();
    }
  });
});

describe("randomSeed", () => {
  it("covers the seed range", () => {
    expect(randomSeed(() => 0)).toBe(0);
    expect(randomSeed(() => 0.9999999999)).toBe(4294967295);
  });
});
