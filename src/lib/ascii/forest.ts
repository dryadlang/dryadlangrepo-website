// The forest around the middle tree: old trunks too tall to see the top of,
// pines, the fringe of the canopy overhead, and what grows on the ground.
// All of it is still. The wind and the fog act on it later, per frame.

import { fbm } from "./noise";
import { hash2, mulberry32, pick, randInt, randRange, type Rng } from "./prng";

export type SceneryKind = "wood" | "bush" | "grass" | "shroom";

export interface SceneryCell {
  x: number;
  y: number;
  ch: string;
  kind: SceneryKind;
  /** Leaves, needles and grass move with the wind; wood does not. */
  sways: boolean;
}

export interface ForestOptions {
  cols: number;
  rows: number;
  /** First row of soil. */
  ground: number;
  seed: number;
  /** Columns kept free of trunks, for the tree in the middle. */
  clearing: { left: number; right: number };
}

/** Foliage glyphs from the lit side to the shaded side. */
const LEAF_TONES = "@&%*:.";
const BARK = ["'", ":", ".", ")", "("];
const NEEDLES = ["*", "'", "^", ":"];
const GRASS = ['"', "'", ",", "v", ";"];

class Plot {
  readonly cells: SceneryCell[] = [];

  constructor(
    readonly cols: number,
    readonly ground: number,
  ) {}

  put(x: number, y: number, ch: string, kind: SceneryKind, sways = false): void {
    if (x < 0 || x >= this.cols || y < 0 || y >= this.ground) return;
    this.cells.push({ x, y, ch, kind, sways });
  }
}

function leafGlyph(tone: number): string {
  const index = Math.round((1 - Math.min(1, Math.max(0, tone))) * (LEAF_TONES.length - 1));
  return LEAF_TONES[index];
}

/** A small dithered clump of leaves, for the ends of side branches. */
function clump(plot: Plot, rng: Rng, cx: number, cy: number, rx: number, ry: number): void {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const distance = Math.hypot((x - cx) / rx, (y - cy) / ry);
      if (distance > 1) continue;
      if (1.05 - distance * distance <= rng()) continue;
      plot.put(x, y, leafGlyph(0.75 - distance * 0.4 - (y - cy) * 0.12 + (rng() - 0.5) * 0.2), "bush", true);
    }
  }
}

/**
 * The line a trunk follows on its way up. No tree in a forest is straight:
 * each one leans a little and bends a little, at its own pace.
 */
interface Bole {
  x: number;
  /** Columns gained per row of height. */
  lean: number;
  bend: number;
  pace: number;
  phase: number;
}

function randomBole(rng: Rng, x: number, lean: number, bend: number): Bole {
  return {
    x,
    lean: randRange(rng, -lean, lean),
    bend: randRange(rng, bend * 0.4, bend),
    pace: randRange(rng, 0.2, 0.45),
    phase: randRange(rng, 0, Math.PI * 2),
  };
}

/** Column of the bole `up` rows above the ground. It starts exactly at `x`. */
function boleAt(bole: Bole, up: number): number {
  return bole.x + bole.lean * up + bole.bend * (Math.sin(up * bole.pace + bole.phase) - Math.sin(bole.phase));
}

/** The stroke for one row of a line that moved `step` columns since the row below. */
function strokeFor(step: number): string {
  return step > 0 ? "/" : step < 0 ? "\\" : "|";
}

/**
 * An old tree whose crown is above the frame. It leans, bends and narrows as
 * it climbs, and most of them fork into two limbs part of the way up.
 */
function tallTrunk(plot: Plot, rng: Rng, x: number, width: number): void {
  const base = plot.ground - 1;
  const bole = randomBole(rng, x + width / 2, 0.2, 2.2);
  const forkAt = rng() < 0.6 ? Math.round(base * randRange(rng, 0.4, 0.7)) : Infinity;
  const spread = randRange(rng, 0.45, 0.9);
  const branchAt = rng() < 0.7 && base > 9 ? randInt(rng, 4, base - 4) : -1;
  const branchSide = rng() < 0.5 ? -1 : 1;

  let before = Math.round(boleAt(bole, 0));
  let limbLeft = 0;
  let limbRight = 0;
  for (let up = 0; up <= base; up++) {
    const y = base - up;
    const centre = Math.round(boleAt(bole, up));
    const step = centre - before;
    before = centre;
    const girth = Math.max(1, Math.round(width - (up / base) * (width - 1.3)));
    const left = centre - Math.floor(girth / 2);
    const right = left + girth - 1;

    if (up < forkAt) {
      plot.put(left, y, strokeFor(step), "wood");
      if (girth > 1) plot.put(right, y, strokeFor(step), "wood");
      for (let inside = left + 1; inside < right; inside++) {
        if (rng() < 0.14) plot.put(inside, y, pick(rng, BARK), "wood");
      }
      if (up === 0) {
        plot.put(left - 1, y, "/", "wood");
        plot.put(right + 1, y, "\\", "wood");
      }
      if (up === branchAt) {
        const edge = branchSide < 0 ? left : right;
        plot.put(edge + branchSide, y, "_", "wood");
        plot.put(edge + branchSide * 2, y - 1, branchSide < 0 ? "\\" : "/", "wood");
        clump(plot, rng, edge + branchSide * 4, y - 2, randRange(rng, 2.5, 4), randRange(rng, 1, 1.6));
      }
      limbLeft = left;
      limbRight = right;
    } else {
      // Two limbs, drawing apart as they climb out of the frame.
      const out = Math.floor((up - forkAt) * spread);
      const nextLeft = centre - Math.floor(girth / 2) - out;
      const nextRight = centre + Math.ceil(girth / 2) - 1 + out + (girth === 1 ? 1 : 0);
      plot.put(nextLeft, y, up === forkAt ? "\\" : strokeFor(nextLeft - limbLeft), "wood");
      plot.put(nextRight, y, up === forkAt ? "/" : strokeFor(nextRight - limbRight), "wood");
      limbLeft = nextLeft;
      limbRight = nextRight;
    }
  }
}

/** A pine: tiers that widen downward, each starting narrower than the last ended. */
function pine(plot: Plot, rng: Rng, cx: number, height: number): void {
  const trunkRows = height >= 9 ? 2 : 1;
  const base = plot.ground - 1;
  const crownRows = height - trunkRows;
  const tier = randInt(rng, 2, 3);
  // Pines grow straighter than the old trees, but not plumb.
  const lean = randRange(rng, -0.16, 0.16);
  const at = (y: number): number => cx + Math.round((base - y) * lean);
  let half = 0;
  let inTier = 0;
  for (let i = 0; i < crownRows; i++) {
    const y = base - height + 1 + i;
    const mid = at(y);
    if (i === 0) {
      plot.put(mid, y, "^", "bush", true);
      continue;
    }
    half += 1;
    inTier += 1;
    // One side of a tier often hangs a little lower and wider than the other.
    const heavy = rng() < 0.35 ? (rng() < 0.5 ? -1 : 1) : 0;
    const left = mid - half - (heavy < 0 ? 1 : 0);
    const right = mid + half + (heavy > 0 ? 1 : 0);
    plot.put(left, y, "/", "bush", true);
    plot.put(right, y, "\\", "bush", true);
    for (let x = left + 1; x < right; x++) {
      if (rng() < 0.85) plot.put(x, y, pick(rng, NEEDLES), "bush", true);
    }
    if (inTier === tier) {
      // Pull in, so the next tier starts one wider than this one did.
      half -= tier - 1;
      inTier = 0;
    }
  }
  for (let i = 0; i < trunkRows; i++) plot.put(at(base - i), base - i, "|", "wood");
}

/** Leaves hanging into the top of the frame: thin over the clearing, deep at the sides. */
function fringe(plot: Plot, options: ForestOptions): void {
  const { cols, ground, seed, clearing } = options;
  const centre = (clearing.left + clearing.right) / 2;
  const reach = Math.max(centre, cols - centre);
  const deepest = Math.max(1, ground - 7);
  for (let x = 0; x < cols; x++) {
    const edge = Math.min(1, Math.abs(x - centre) / reach);
    const depth = Math.min(deepest, (4.4 * edge ** 1.6 - 0.35) * (0.4 + fbm(x * 0.11, 1.5, seed + 41, 2) * 1.2));
    for (let y = 0; y < depth; y++) {
      const fall = y / Math.max(depth, 1);
      // Ragged, not a lattice: leaves are the one thing here that is not dithered.
      if (0.95 - fall * 0.75 <= hash2(x, y, seed + 45)) continue;
      plot.put(x, y, leafGlyph(0.8 - fall * 0.55 + (hash2(x, y, seed + 43) - 0.5) * 0.3), "bush", true);
    }
  }
}

/** Grass, a few ferns and a few toadstools on the row above the soil. */
function undergrowth(plot: Plot, rng: Rng, options: ForestOptions): void {
  const { cols, ground, seed, clearing } = options;
  const y = ground - 1;
  for (let x = 0; x < cols; x++) {
    const h = hash2(x, 5, seed + 47);
    if (h < 0.24) plot.put(x, y, GRASS[Math.floor((h / 0.24) * GRASS.length)], "grass", true);
  }
  const ferns = Math.max(1, Math.round(cols / 28));
  for (let i = 0; i < ferns; i++) {
    const x = randInt(rng, 2, cols - 3);
    plot.put(x - 1, y, "\\", "grass", true);
    plot.put(x, y, "|", "grass", true);
    plot.put(x + 1, y, "/", "grass", true);
  }
  // Toadstools gather near the middle tree, the way they do around old roots.
  const middle = Math.round((clearing.left + clearing.right) / 2);
  const toadstools = cols >= 80 ? 5 : 2;
  for (let i = 0; i < toadstools; i++) {
    const offset = randInt(rng, 5, Math.max(6, Math.round(cols * 0.2))) * (i % 2 === 0 ? -1 : 1);
    const x = Math.min(cols - 2, Math.max(1, middle + offset));
    plot.put(x - 1, y - 1, ".", "shroom");
    plot.put(x, y - 1, "-", "shroom");
    plot.put(x + 1, y - 1, ".", "shroom");
    plot.put(x, y, "|", "wood");
  }
}

/** Fills one side of the clearing with trunks and pines, left to right. */
function plantSide(plot: Plot, rng: Rng, from: number, to: number): void {
  let x = from + randInt(rng, 0, 3);
  // Each side starts with an old trunk, so there is always forest to stand in.
  let first = true;
  while (x < to || first) {
    const roll = first ? 0 : rng();
    first = false;
    if (roll < 0.46) {
      const width = randInt(rng, 2, 4);
      tallTrunk(plot, rng, x, width);
      x += width + randInt(rng, 4, 9);
    } else if (roll < 0.86) {
      const height = randInt(rng, 6, Math.max(6, Math.min(13, plot.ground - 4)));
      const half = Math.ceil(height / 2.4);
      pine(plot, rng, x + half, height);
      x += half * 2 + randInt(rng, 2, 6);
    } else {
      x += randInt(rng, 4, 8);
    }
  }
}

export function growForest(options: ForestOptions): SceneryCell[] {
  const { cols, ground, seed, clearing } = options;
  const rng = mulberry32(seed ^ 0x5f3759df);
  const plot = new Plot(cols, ground);
  // Far things first: a later cell is drawn over an earlier one.
  fringe(plot, options);
  plantSide(plot, rng, 1, clearing.left - 3);
  plantSide(plot, rng, clearing.right + 3, cols - 3);
  undergrowth(plot, rng, options);
  return plot.cells;
}

/** What a far trunk draws in a cell, by the code stored for it. */
export const FAR_STROKES = ["", "|", "/", "\\", ":"];

/**
 * Trunks far behind everything, as one code per cell (an index into
 * FAR_STROKES, 0 for nothing). They lean and bend like the near ones, and the
 * furthest are only dotted. The landscape layer draws them, as faintly as it
 * draws everything.
 */
export function farTrunks(cols: number, ground: number, seed: number): Uint8Array {
  const rng = mulberry32(seed ^ 0x2545f491);
  const strokes = new Uint8Array(cols * ground);
  const mark = (x: number, y: number, code: number): void => {
    if (x >= 0 && x < cols && y >= 0 && y < ground) strokes[y * cols + x] = code;
  };
  let x = randInt(rng, 1, 7);
  while (x < cols) {
    const dotted = rng() < 0.45;
    const bole = randomBole(rng, x, 0.24, 2.4);
    const forkAt = !dotted && rng() < 0.5 ? Math.round(ground * randRange(rng, 0.45, 0.75)) : Infinity;
    let before = x;
    let left = x;
    let right = x;
    for (let up = 0; up < ground; up++) {
      const y = ground - 1 - up;
      const centre = Math.round(boleAt(bole, up));
      const step = centre - before;
      before = centre;
      if (dotted) {
        mark(centre, y, 4);
      } else if (up < forkAt) {
        mark(centre, y, step > 0 ? 2 : step < 0 ? 3 : 1);
        left = centre;
        right = centre;
      } else {
        const out = Math.floor((up - forkAt) * 0.6);
        const nextLeft = centre - out;
        const nextRight = centre + 1 + out;
        mark(nextLeft, y, up === forkAt || nextLeft < left ? 3 : nextLeft > left ? 2 : 1);
        mark(nextRight, y, up === forkAt || nextRight > right ? 2 : nextRight < right ? 3 : 1);
        left = nextLeft;
        right = nextRight;
      }
    }
    x += randInt(rng, 6, 13);
  }
  return strokes;
}
