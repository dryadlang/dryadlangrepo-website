// Ordered dithering, with characters standing in for pixels.
//
// A 4x4 Bayer matrix gives every cell a fixed threshold. Comparing a
// brightness against it turns a smooth gradient into the regular cross-hatch
// of 1-bit artwork. Here the "pixel" is a glyph, picked from a ramp ordered
// from empty to dense.

const BAYER_4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Threshold in (0, 1) for a cell. Same cell, same threshold, every time. */
export function bayer(x: number, y: number): number {
  const col = ((x % 4) + 4) % 4;
  const row = ((y % 4) + 4) % 4;
  return (BAYER_4[row * 4 + col] + 0.5) / 16;
}

/** Plain ASCII only, so it lines up in any monospace font. */
export const RAMP = " .:;+*#%@";

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * Glyph for a brightness in [0, 1]. Brightness between two ramp steps is
 * resolved by the cell's Bayer threshold, which is what makes the pattern.
 */
export function ditherChar(intensity: number, x: number, y: number, ramp: string = RAMP): string {
  const scaled = clamp01(intensity) * (ramp.length - 1);
  const base = Math.floor(scaled);
  if (base >= ramp.length - 1) return ramp[ramp.length - 1];
  return scaled - base > bayer(x, y) ? ramp[base + 1] : ramp[base];
}

/** Strict 1-bit: the glyph is either there or it is not. */
export function ditherBit(intensity: number, x: number, y: number): boolean {
  return clamp01(intensity) > bayer(x, y);
}
