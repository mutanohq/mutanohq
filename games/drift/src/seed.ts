const MAX_SEED = 0xffff_ffff;

// The universe seed a shared link asks for, or null when it gives none or one that is not a whole number
// from 0 to 4294967295, so a bad link still opens a universe instead of failing.
export function parseSeed(text: string | null): number | null {
  if (text === null || !/^\d{1,10}$/.test(text)) {
    return null;
  }
  const seed = Number(text);
  return seed <= MAX_SEED ? seed : null;
}

export function randomSeed(random: () => number): number {
  return Math.floor(random() * (MAX_SEED + 1));
}
