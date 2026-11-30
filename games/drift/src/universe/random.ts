// Deterministic randomness: every place in the universe derives its contents from a hash of the universe
// seed and its own coordinates, so it looks the same on every visit without being stored anywhere.

export type Random = () => number;

const TWO_POW_32 = 4_294_967_296;

function mixWord(hash: number, word: number): number {
  let k = Math.imul(word, 0xcc9e2d51);
  k = (k << 15) | (k >>> 17);
  k = Math.imul(k, 0x1b873593);
  let h = hash ^ k;
  h = (h << 13) | (h >>> 19);
  return (Math.imul(h, 5) + 0xe6546b64) | 0;
}

// MurmurHash3's mixing over each integer's low and high 32-bit words, so coordinates far beyond 2³² stay
// distinct. Inputs must be integers.
export function hashInts(values: readonly number[]): number {
  let hash = 0x9747b28c;
  for (const value of values) {
    hash = mixWord(hash, value >>> 0);
    hash = mixWord(hash, Math.floor(value / TWO_POW_32) >>> 0);
  }
  hash ^= values.length;
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

// Mulberry32: small, fast, and good enough for placing stars.
export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / TWO_POW_32;
  };
}

export function between(random: Random, min: number, max: number): number {
  return min + (max - min) * random();
}

// Uniform in the logarithm, for quantities that span orders of magnitude, such as mass.
export function logBetween(random: Random, min: number, max: number): number {
  return min * (max / min) ** random();
}

export function gaussian(random: Random): number {
  const u = Math.max(random(), Number.MIN_VALUE);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

// Knuth's method for small means; above it the normal approximation is indistinguishable and does not
// underflow.
const KNUTH_LIMIT = 30;

export function poisson(random: Random, mean: number): number {
  if (mean <= 0) {
    return 0;
  }
  if (mean >= KNUTH_LIMIT) {
    return Math.max(0, Math.round(mean + Math.sqrt(mean) * gaussian(random)));
  }
  const limit = Math.exp(-mean);
  let count = 0;
  let product = random();
  while (product > limit) {
    count++;
    product *= random();
  }
  return count;
}

function lattice(seed: number, x: number, y: number, z: number): number {
  return hashInts([seed, x, y, z]) / TWO_POW_32;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// Value noise on the integer lattice, smoothly interpolated: in [0, 1), continuous, deterministic.
export function valueNoise3(seed: number, x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const fz = smooth(z - iz);
  const corner = (dx: number, dy: number, dz: number) => lattice(seed, ix + dx, iy + dy, iz + dz);
  return lerp(
    lerp(lerp(corner(0, 0, 0), corner(1, 0, 0), fx), lerp(corner(0, 1, 0), corner(1, 1, 0), fx), fy),
    lerp(lerp(corner(0, 0, 1), corner(1, 0, 1), fx), lerp(corner(0, 1, 1), corner(1, 1, 1), fx), fy),
    fz,
  );
}
