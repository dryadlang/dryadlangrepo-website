// The tree in the middle of the home page's forest.
//
// Its wood is drawn in dots: a trunk that climbs in an S-curve and tapers,
// limbs thrown off the outside of its bends that lift as they thin, roots
// going into the soil. Its leaves stay characters: every limb ends in a
// flat-bottomed pad of them, shaded by which glyph is used. Same seed, same
// tree.

import { LEAF_FADE_TICKS } from "./bonsai";
import { bayer } from "./dither";
import { DOTS_X, DOTS_Y } from "./dots";
import { hash2, mulberry32, randInt, randRange, type Rng } from "./prng";
import { STEP, Timber, type WoodDot } from "./timber";

export interface LeafCell {
  /** Position in character cells. */
  x: number;
  y: number;
  ch: string;
  order: number;
}

export interface TreeOptions {
  cols: number;
  rows: number;
  /** First row of soil, in character cells. */
  ground: number;
  seed: number;
}

export interface Tree {
  seed: number;
  wood: WoodDot[];
  leaves: LeafCell[];
  /** Last growth tick, including the dithered fade-in of the leaves. */
  duration: number;
  /** Column, in character cells, of the foot of the trunk. */
  trunkX: number;
  /** 1 for every character cell the trunk passes through. */
  trunkCells: Uint8Array;
}

/** Growth ticks per dot of wood: a limb grows about three dots a tick. */
const TICKS_PER_DOT = 1 / 3;

/** Tick at which a leaf becomes visible while the tree grows in. */
export function leafReveal(leaf: LeafCell): number {
  return leaf.order + bayer(leaf.x, leaf.y) * LEAF_FADE_TICKS;
}

interface PadPlan {
  /** Centre and radii, in character cells. */
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  clock: number;
}

interface LimbPlan {
  x: number;
  y: number;
  /** Radians from straight up; positive leans right. */
  angle: number;
  length: number;
  radius: number;
  depth: number;
  clock: number;
}

interface GrowContext {
  timber: Timber;
  pads: PadPlan[];
  rng: Rng;
  scale: number;
}

/** A limb: it leaves the trunk nearly level, lifts as it goes, thins, and ends in a pad. */
function growLimb(ctx: GrowContext, plan: LimbPlan): void {
  const { timber, rng, scale } = ctx;
  let { x, y, angle } = plan;
  const side = angle < 0 ? -1 : 1;
  const wobble = randRange(rng, 0.2, 0.5);
  const phase = randRange(rng, 0, Math.PI * 2);
  const lift = randRange(rng, 0.008, 0.02);
  let clock = plan.clock;
  for (let travelled = 0; travelled < plan.length; travelled += STEP) {
    const along = travelled / plan.length;
    // Turn toward the light, a little, all the way out.
    angle -= side * lift * STEP * (1 - along * 0.4);
    angle += Math.sin(travelled * wobble + phase) * 0.012;
    // Near an edge of the frame the limb turns up instead of leaving it.
    if (x < 5 || x > timber.width - 6) angle *= 0.85;
    x += Math.sin(angle) * STEP;
    y -= Math.cos(angle) * STEP;
    if (y < 7) break;
    clock = plan.clock + travelled * TICKS_PER_DOT;
    timber.stamp(x, y, Math.max(0.5, plan.radius * (1 - along * 0.65)), clock, false);

    const room = plan.length - travelled;
    if (plan.depth < 2 && along > 0.25 && room > 8 && rng() < 0.028) {
      growLimb(ctx, {
        x,
        y,
        angle: angle + (rng() < 0.6 ? -side : side) * randRange(rng, 0.45, 0.95),
        length: Math.max(6, room * randRange(rng, 0.45, 0.75)),
        radius: Math.max(0.5, plan.radius * 0.6),
        depth: plan.depth + 1,
        clock,
      });
    }
  }
  const rx = Math.max(2, scale * randRange(rng, 5, 8.5) * (plan.depth === 0 ? 1 : 0.75));
  const ry = Math.max(1, scale * randRange(rng, 1.5, 2.3));
  ctx.pads.push({ cx: x / DOTS_X + side * rx * 0.25, cy: y / DOTS_Y - ry * 0.35, rx, ry, clock });
}

/** Foliage glyphs from the lit side to the shaded side. */
function leafGlyph(tone: number, rng: Rng): string {
  if (tone > 0.62) return "@";
  if (tone > 0.5) return "&";
  if (tone > 0.38) return "%";
  if (tone > 0.27) return "*";
  return rng() < 0.5 ? ":" : ".";
}

/** A flat-bottomed pad of leaves, lit from the top left, ragged at the edge. */
function growPad(
  leaves: Map<number, LeafCell>,
  rng: Rng,
  pad: PadPlan,
  cols: number,
  floor: number,
  taken: { core: Uint8Array; wood: Uint8Array },
  seed: number,
): void {
  for (let y = Math.floor(pad.cy - pad.ry); y <= Math.ceil(pad.cy + pad.ry * 0.55); y++) {
    for (let x = Math.floor(pad.cx - pad.rx); x <= Math.ceil(pad.cx + pad.rx); x++) {
      if (x < 0 || x >= cols || y < 0 || y >= floor) continue;
      const nx = (x - pad.cx) / pad.rx;
      const ny = (y - pad.cy) / pad.ry;
      const distance = Math.hypot(nx, ny);
      if (distance > 1 || ny > 0.55) continue;
      // Solid in the middle, ragged toward the rim. Leaves are not dithered: a
      // lattice of them reads as a pattern, not as a tree.
      const light = 0.5 - 0.4 * ny - 0.18 * nx;
      const density = (1 - distance * distance * distance) * 0.85 + light * 0.35;
      if (density <= 0.08 + hash2(x, y, seed + 91) * 0.84) continue;
      const cell = y * cols + x;
      // Leaves never cover the trunk, and only half bury a limb.
      if (taken.core[cell]) continue;
      if (taken.wood[cell] && rng() < 0.45) continue;
      // The glyph is the shading: heavy letters where the light falls, light ones in shadow.
      const tone = light * 0.8 + (1 - distance) * 0.2 + (rng() - 0.5) * 0.16;
      leaves.set(cell, { x, y, ch: leafGlyph(tone, rng), order: pad.clock + Math.round(distance * 6) });
    }
  }
}

export function growTree(options: TreeOptions): Tree {
  const { cols, rows, ground, seed } = options;
  const rng = mulberry32(seed);
  const timber = new Timber(cols, rows);
  const soil = ground * DOTS_Y;

  // Everything is sized off the room the tree has to grow in.
  const usable = soil - 6;
  const scale = Math.min(1.35, Math.max(0.3, usable / 60));
  const length = usable * randRange(rng, 0.58, 0.72);
  const girth = 1.4 + 1.7 * scale;

  const slant = randRange(rng, -0.28, 0.28);
  const sway = randRange(rng, 0.4, 0.85);
  const waves = randRange(rng, 0.75, 1.5);
  const phase = randRange(rng, 0, Math.PI * 2);
  const lean = (along: number): number => slant + sway * Math.sin(phase + along * waves * Math.PI * 2);

  // Walk the trunk once without drawing, to learn how far it wanders, then
  // start it where that puts the whole tree in the middle of the frame.
  let drift = 0;
  let furthest = 0;
  let nearest = 0;
  for (let travelled = 0; travelled < length; travelled += STEP) {
    drift += Math.sin(lean(travelled / length)) * STEP;
    furthest = Math.max(furthest, drift);
    nearest = Math.min(nearest, drift);
  }
  const middle = timber.width / 2;
  const reach = timber.width / 2 - 8;
  const baseX = Math.min(middle + reach * 0.4, Math.max(middle - reach * 0.4, middle - (furthest + nearest) / 2));

  const ctx: GrowContext = { timber, pads: [], rng, scale: Math.max(scale, 0.62) };
  let x = baseX;
  let y = soil - 1;
  let sinceLimb = 0;
  let nextSide = rng() < 0.5 ? -1 : 1;
  const spacing = 5 + 5 * scale;

  // Roots: a short stroke to either side that leaves the foot of the trunk and dives.
  for (const side of [-1, 1]) {
    let rootX = baseX + side * girth * 0.5;
    let rootY = soil - 2;
    let angle = side * randRange(rng, 1.5, 1.9);
    const span = randRange(rng, 5, 9) * scale + 3;
    for (let travelled = 0; travelled < span; travelled += STEP) {
      angle += side * 0.06 * STEP;
      rootX += Math.sin(angle) * STEP;
      rootY -= Math.cos(angle) * STEP;
      timber.stamp(rootX, rootY, Math.max(0.5, girth * 0.45 * (1 - travelled / span)), 0, true);
    }
  }

  for (let travelled = 0; travelled < length; travelled += STEP) {
    const along = travelled / length;
    const angle = lean(along);
    x += Math.sin(angle) * STEP;
    y -= Math.cos(angle) * STEP;
    if (y < 8) break;
    const clock = travelled * TICKS_PER_DOT;
    const flare = 1.3 * scale * Math.exp(-travelled / 3);
    timber.stamp(x, y, Math.max(0.7, girth * (1 - along) ** 0.75) + flare, clock, true);

    sinceLimb += STEP;
    if (along > 0.22 && sinceLimb > spacing && (rng() < 0.1 || sinceLimb > spacing * 1.8)) {
      // Prefer the outside of the bend, otherwise alternate sides.
      const side = Math.abs(angle) > 0.2 && rng() < 0.7 ? -Math.sign(angle) : nextSide;
      nextSide = -side;
      sinceLimb = 0;
      const span = side < 0 ? x - 6 : timber.width - 7 - x;
      const wanted = scale * randRange(rng, 16, 30) * (1.15 - along * 0.6);
      growLimb(ctx, {
        x,
        y,
        angle: side * randRange(rng, 0.95, 1.4),
        length: Math.max(5, Math.min(wanted, span * 0.8)),
        radius: Math.max(0.6, girth * 0.42 * (1 - along * 0.5)),
        depth: 0,
        clock,
      });
    }
  }

  // The apex: one wider pad over the top of the trunk.
  const apexRx = Math.max(2, ctx.scale * randRange(rng, 6, 9.5));
  const apexRy = Math.max(1, ctx.scale * randRange(rng, 1.7, 2.6));
  ctx.pads.push({
    cx: x / DOTS_X + randInt(rng, -1, 1),
    cy: y / DOTS_Y - apexRy * 0.3,
    rx: apexRx,
    ry: apexRy,
    clock: timber.last,
  });

  // Leaves go on last, once it is known where all the wood is.
  const taken = timber.cells();
  const leafMap = new Map<number, LeafCell>();
  for (const pad of ctx.pads) growPad(leafMap, rng, pad, cols, ground, taken, seed);
  const leaves = [...leafMap.values()];

  let duration = timber.last;
  for (const leaf of leaves) duration = Math.max(duration, leafReveal(leaf));
  return {
    seed,
    wood: timber.dots({ lit: 0.16, shaded: 0.84 }),
    leaves,
    duration: Math.ceil(duration),
    trunkX: Math.round(baseX / DOTS_X),
    trunkCells: taken.core,
  };
}
