// The forest around the middle tree: old trunks too tall to see the top of,
// pines, the fringe of the canopy overhead, and what grows on the ground.
// Wood is drawn in dots and everything leafy in characters. All of it is
// still. The wind and the fog act on it later, per frame.

import { DOTS_X, DOTS_Y, DotCanvas } from "./dots";
import { fbm } from "./noise";
import { hash2, mulberry32, pick, randInt, randRange, type Rng } from "./prng";
import { STEP, Timber, type WoodDot } from "./timber";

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
  /** 1 for every cell the middle tree needs to itself. Nothing small is planted in those. */
  reserved?: Uint8Array;
}

export interface Forest {
  /** Leaves, needles, grass and toadstools, as characters. */
  cells: SceneryCell[];
  /** Trunks, limbs and stems, as dots. */
  wood: WoodDot[];
}

/** Foliage glyphs from the lit side to the shaded side. */
const LEAF_TONES = "@&%*:.";
const NEEDLES = ["*", "'", "^", ":"];
const GRASS = ['"', "'", ",", "v", ";"];

class Plot {
  readonly cells: SceneryCell[] = [];
  /** Cells that hold a leaf or a needle of some tree. */
  readonly leafy = new Set<number>();
  readonly timber: Timber;
  /** The soil line, in dots. */
  readonly soil: number;

  constructor(
    readonly cols: number,
    rows: number,
    readonly ground: number,
  ) {
    this.timber = new Timber(cols, rows);
    this.soil = ground * DOTS_Y;
  }

  put(x: number, y: number, ch: string, kind: SceneryKind, sways = false): void {
    if (x < 0 || x >= this.cols || y < 0 || y >= this.ground) return;
    this.cells.push({ x, y, ch, kind, sways });
    if (kind === "bush") this.leafy.add(y * this.cols + x);
  }
}

function leafGlyph(tone: number): string {
  const index = Math.round((1 - Math.min(1, Math.max(0, tone))) * (LEAF_TONES.length - 1));
  return LEAF_TONES[index];
}

/** A small ragged clump of leaves, for the ends of side branches. Centre and radii in cells. */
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
 * The line a trunk follows on its way up, in dots. No tree in a forest is
 * straight: each one leans a little and bends a little, at its own pace.
 */
export interface Bole {
  x: number;
  /** Dots gained sideways per dot of height. */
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
    pace: randRange(rng, 0.05, 0.11),
    phase: randRange(rng, 0, Math.PI * 2),
  };
}

/** Where the bole is `up` dots above the ground. It starts exactly at `x`. */
export function boleAt(bole: Bole, up: number): number {
  return bole.x + bole.lean * up + bole.bend * (Math.sin(up * bole.pace + bole.phase) - Math.sin(bole.phase));
}

/**
 * An old tree whose crown is above the frame. It leans, bends and narrows as
 * it climbs; most fork into two limbs part of the way up, and most carry one
 * low branch with a few leaves on it. `x` and `width` are in cells.
 */
function tallTrunk(plot: Plot, rng: Rng, x: number, width: number): void {
  const { timber, soil } = plot;
  const bole = randomBole(rng, (x + width / 2) * DOTS_X, 0.1, 4.6);
  const girth = width * 1.1;
  const forkAt = rng() < 0.6 ? soil * randRange(rng, 0.4, 0.7) : Infinity;
  const spread = randRange(rng, 0.2, 0.42);
  const branchAt = rng() < 0.7 && soil > 36 ? randRange(rng, 16, soil - 16) : -1;
  const branchSide = rng() < 0.5 ? -1 : 1;
  let branched = false;

  // It starts a little under the soil line and leaves through the top of the frame.
  for (let up = -2; up <= soil + 2; up += STEP) {
    const y = soil - 1 - up;
    const above = Math.max(0, up);
    const centre = boleAt(bole, above);
    const radius = girth * (1 - (0.4 * above) / soil) + girth * 0.7 * Math.exp(-above / 2.2);
    if (up < forkAt) {
      timber.stamp(centre, y, radius, 0, true);
    } else {
      // Two limbs, drawing apart as they climb out of the frame.
      const out = (up - forkAt) * spread + radius * 0.35;
      const limb = Math.max(0.8, radius * 0.62);
      timber.stamp(centre - out, y, limb, 0, true);
      timber.stamp(centre + out, y, limb, 0, true);
    }

    if (!branched && branchAt >= 0 && up >= branchAt && up < forkAt) {
      branched = true;
      // A low branch: out from the side, then turning up, with a few leaves at its end.
      let bx = centre + branchSide * radius * 0.7;
      let by = y;
      let angle = branchSide * randRange(rng, 1.1, 1.45);
      const span = randRange(rng, 9, 16);
      for (let travelled = 0; travelled < span; travelled += STEP) {
        angle -= branchSide * 0.035 * STEP;
        bx += Math.sin(angle) * STEP;
        by -= Math.cos(angle) * STEP;
        timber.stamp(bx, by, Math.max(0.5, radius * 0.38 * (1 - travelled / span)), 0, false);
      }
      clump(plot, rng, bx / DOTS_X + branchSide * 1.5, by / DOTS_Y - 0.6, randRange(rng, 2.5, 4), randRange(rng, 1, 1.6));
    }
  }
}

/** A pine: tiers of needles that widen downward, each starting narrower than the last ended. */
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
  // The stem, from under the soil line up into the lowest tier.
  const stemDots = (trunkRows + 1) * DOTS_Y;
  for (let up = -1; up <= stemDots; up += STEP) {
    const stemX = (cx + 0.5) * DOTS_X + (up / DOTS_Y) * lean * DOTS_X;
    plot.timber.stamp(stemX, plot.soil - 1 - up, up < 2 ? 1.3 : 0.9, 0, true);
  }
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

/** How many spots a toadstool tries before giving up: some of the ground is taken. */
const TOADSTOOL_TRIES = 8;

/**
 * Grass, a few ferns and a few toadstools on the row above the soil, wherever
 * no tree stands. A character hides the dots of the cell it is in, so anything
 * planted on a trunk would punch a hole in it.
 */
function undergrowth(plot: Plot, rng: Rng, options: ForestOptions): void {
  const { cols, ground, seed, clearing, reserved } = options;
  const y = ground - 1;
  const { wood } = plot.timber.cells();
  const taken = new Set<number>();
  const free = (x: number, row: number): boolean => {
    if (x < 0 || x >= cols) return false;
    const cell = row * cols + x;
    return wood[cell] === 0 && !plot.leafy.has(cell) && !taken.has(cell) && !(reserved && reserved[cell]);
  };

  // Toadstools first, so the grass grows round them. They gather near the
  // middle tree, the way they do around old roots.
  const middle = Math.round((clearing.left + clearing.right) / 2);
  const toadstools = cols >= 80 ? 5 : 2;
  for (let i = 0; i < toadstools; i++) {
    for (let attempt = 0; attempt < TOADSTOOL_TRIES; attempt++) {
      const offset = randInt(rng, 5, Math.max(6, Math.round(cols * 0.2))) * (i % 2 === 0 ? -1 : 1);
      const x = middle + offset;
      // The cap is three cells wide; it wants one clear cell beyond it on either side.
      let clear = true;
      for (let dx = -2; dx <= 2; dx++) if (!free(x + dx, y) || !free(x + dx, y - 1)) clear = false;
      if (!clear) continue;
      plot.put(x - 1, y - 1, ".", "shroom");
      plot.put(x, y - 1, "-", "shroom");
      plot.put(x + 1, y - 1, ".", "shroom");
      plot.put(x, y, "|", "wood");
      for (let dx = -1; dx <= 1; dx++) {
        taken.add(y * cols + x + dx);
        taken.add((y - 1) * cols + x + dx);
      }
      break;
    }
  }

  const ferns = Math.max(1, Math.round(cols / 28));
  for (let i = 0; i < ferns; i++) {
    const x = randInt(rng, 2, cols - 3);
    if (!free(x - 1, y) || !free(x, y) || !free(x + 1, y)) continue;
    plot.put(x - 1, y, "\\", "grass", true);
    plot.put(x, y, "|", "grass", true);
    plot.put(x + 1, y, "/", "grass", true);
    for (let dx = -1; dx <= 1; dx++) taken.add(y * cols + x + dx);
  }

  for (let x = 0; x < cols; x++) {
    const h = hash2(x, 5, seed + 47);
    if (h < 0.24 && free(x, y)) plot.put(x, y, GRASS[Math.floor((h / 0.24) * GRASS.length)], "grass", true);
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

export function growForest(options: ForestOptions): Forest {
  const { cols, rows, ground, seed, clearing } = options;
  const rng = mulberry32(seed ^ 0x5f3759df);
  const plot = new Plot(cols, rows, ground);
  // Far things first: a later cell is drawn over an earlier one.
  fringe(plot, options);
  plantSide(plot, rng, 1, clearing.left - 3);
  plantSide(plot, rng, clearing.right + 3, cols - 3);
  undergrowth(plot, rng, options);
  return { cells: plot.cells, wood: plot.timber.dots({ lit: 0.14, shaded: 0.62 }) };
}

/**
 * Trunks far behind everything, as hairlines: one dot wide, leaning and
 * bending like the near ones. Some show both edges, some fork, and the
 * furthest are only dotted. The landscape layer draws them, as faintly as it
 * draws everything.
 */
export function farTrunks(cols: number, rows: number, ground: number, seed: number): DotCanvas {
  const rng = mulberry32(seed ^ 0x2545f491);
  const canvas = new DotCanvas(cols, rows);
  const soil = ground * DOTS_Y;
  let x = randInt(rng, 2, 14);
  while (x < canvas.width) {
    const dotted = rng() < 0.4;
    const bole = randomBole(rng, x, 0.12, 5);
    // The nearer of them are wide enough to show both edges.
    const girth = !dotted && rng() < 0.5 ? randInt(rng, 2, 3) : 0;
    const forkAt = !dotted && rng() < 0.5 ? Math.round(soil * randRange(rng, 0.45, 0.75)) : Infinity;
    for (let up = 0; up < soil; up++) {
      const y = soil - 1 - up;
      const centre = boleAt(bole, up);
      if (dotted) {
        if (up % 2 === 0) canvas.set(Math.round(centre), y);
      } else if (up < forkAt) {
        canvas.set(Math.round(centre), y);
        if (girth > 0) canvas.set(Math.round(centre) + girth, y);
      } else {
        const out = (up - forkAt) * 0.32;
        canvas.set(Math.round(centre - out), y);
        canvas.set(Math.round(centre + girth + out), y);
      }
    }
    x += randInt(rng, 16, 34);
  }
  return canvas;
}
