// Value noise: smooth randomness for mist, ground and anything else that
// should look grown rather than drawn.

import { hash2 } from "./prng";

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Smooth 2D noise in [0, 1). */
export function valueNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = smooth(x - x0);
  const ty = smooth(y - y0);
  const a = hash2(x0, y0, seed);
  const b = hash2(x0 + 1, y0, seed);
  const c = hash2(x0, y0 + 1, seed);
  const d = hash2(x0 + 1, y0 + 1, seed);
  const top = a + (b - a) * tx;
  const bottom = c + (d - c) * tx;
  return top + (bottom - top) * ty;
}

/** A few octaves of value noise layered together, still in [0, 1). */
export function fbm(x: number, y: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amplitude = 0.5;
  let total = 0;
  let fx = x;
  let fy = y;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(fx, fy, seed + i * 101) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / total;
}
