// Seeded random numbers. Everything procedural on the site (the bonsai, the
// hero scene) takes a seed, so a tree can be reproduced from the number shown
// under it and the generators can be tested.

export type Rng = () => number;

/** mulberry32: small, fast, good enough for drawing trees. Returns [0, 1). */
export function mulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [min, max], both inclusive. */
export function randInt(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

/** Float in [min, max). */
export function randRange(rng: Rng, min: number, max: number): number {
  return min + rng() * (max - min);
}

export function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}

/** A fresh six-digit seed, short enough to read out and type back in. */
export function randomSeed(random: Rng = Math.random): number {
  return 100000 + Math.floor(random() * 900000);
}

/** Reads `?seed=123456` so a particular tree can be linked to. */
export function seedFromQuery(search: string): number | null {
  const match = /[?&]seed=(\d{1,9})(?:&|$)/.exec(search);
  return match ? Number(match[1]) : null;
}

/** Stable integer hash of a cell, for per-cell randomness that needs no state. */
export function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2246822519)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
