// Procedural ASCII bonsai.
//
// A trunk climbs in an S-curve, throws branches off the outside of its bends
// (the way a bonsai is trained), and every tip ends in a flat-bottomed pad of
// foliage. Pads are shaded and their edges broken up with the same Bayer
// thresholds the rest of the site dithers with, so the canopy reads as 1-bit
// artwork made of letters. Same seed, same tree.

import { bayer } from "./dither";
import { mulberry32, randInt, randRange, type Rng } from "./prng";

export type CellKind = "trunk" | "branch" | "leaf" | "pot";

export interface BonsaiCell {
  x: number;
  y: number;
  ch: string;
  kind: CellKind;
  /** Growth clock tick at which this cell appears; drives the grow-in animation. */
  order: number;
}

export interface BonsaiOptions {
  width: number;
  height: number;
  seed: number;
  /** Draw a pot under the tree. Without one the trunk starts on the bottom row. */
  pot?: boolean;
  /** For a tree that stands in the ground: flare the foot of the trunk into roots. */
  roots?: boolean;
}

export interface Bonsai {
  width: number;
  height: number;
  seed: number;
  cells: BonsaiCell[];
  /** Last growth tick, including the dithered fade-in of the leaves. */
  duration: number;
}

/** Leaves fade in over this many ticks, ordered by their Bayer threshold. */
export const LEAF_FADE_TICKS = 10;

const POT_ROWS = 3;
const RANK: Record<CellKind, number> = { leaf: 1, branch: 2, trunk: 3, pot: 4 };

/** Tick at which a cell becomes visible while the tree grows in. */
export function revealTick(cell: BonsaiCell): number {
  return cell.kind === "leaf" ? cell.order + bayer(cell.x, cell.y) * LEAF_FADE_TICKS : cell.order;
}

class Canvas {
  private readonly grid: (BonsaiCell | undefined)[];

  constructor(
    readonly width: number,
    readonly height: number,
    /** Rows from here down belong to the pot; limbs and leaves stay above. */
    readonly floor: number,
  ) {
    this.grid = new Array<BonsaiCell | undefined>(width * height);
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && x < this.width && y >= 0 && y < this.height;
  }

  get(x: number, y: number): BonsaiCell | undefined {
    return this.inside(x, y) ? this.grid[y * this.width + x] : undefined;
  }

  put(x: number, y: number, ch: string, kind: CellKind, order: number): void {
    if (!this.inside(x, y)) return;
    if (kind !== "pot" && y >= this.floor) return;
    const index = y * this.width + x;
    const existing = this.grid[index];
    if (existing && RANK[existing.kind] > RANK[kind]) return;
    this.grid[index] = { x, y, ch, kind, order };
  }

  cells(): BonsaiCell[] {
    const out: BonsaiCell[] = [];
    for (const cell of this.grid) if (cell) out.push(cell);
    return out;
  }
}

/**
 * Glyphs for one step of a limb. The pen sits on the bottom edge of a row: a
 * climbing step draws through that row and a flat step runs along its floor,
 * which is why "_" and "/" on the same row join up.
 */
function strokeGlyphs(dx: number, climbing: boolean, thick: number): { offset: number; text: string } {
  if (!climbing) {
    if (thick >= 3) return { offset: -1, text: "/~\\" };
    if (thick === 2) return { offset: dx < 0 ? -1 : 0, text: "__" };
    return { offset: 0, text: "_" };
  }
  if (dx === 0) {
    if (thick >= 3) return { offset: -1, text: "/|\\" };
    if (thick === 2) return { offset: 0, text: "||" };
    return { offset: 0, text: "|" };
  }
  if (dx < 0) {
    if (thick >= 3) return { offset: -1, text: "\\\\|" };
    if (thick === 2) return { offset: 0, text: "\\\\" };
    return { offset: 0, text: "\\" };
  }
  if (thick >= 3) return { offset: -1, text: "|//" };
  if (thick === 2) return { offset: -1, text: "//" };
  return { offset: 0, text: "/" };
}

function stamp(canvas: Canvas, x: number, y: number, dx: number, climbing: boolean, thick: number, kind: CellKind, order: number): void {
  const { offset, text } = strokeGlyphs(dx, climbing, thick);
  for (let i = 0; i < text.length; i++) canvas.put(x + offset + i, y, text[i], kind, order);
}

/** A flat-bottomed pad of foliage, lit from the top left, dithered at the edge. */
function growPad(canvas: Canvas, rng: Rng, cx: number, cy: number, rx: number, ry: number, clock: number, boost = 0): number {
  const left = Math.floor(cx - rx);
  const right = Math.ceil(cx + rx);
  const top = Math.floor(cy - ry);
  const bottom = Math.ceil(cy + ry * 0.55);
  let last = clock;
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const nx = (x - cx) / rx;
      const ny = (y - cy) / ry;
      const distance = Math.hypot(nx, ny);
      if (distance > 1 || ny > 0.55) continue;
      // Solid in the middle, broken up toward the rim; the rim is where the dither shows.
      const light = 0.5 - 0.4 * ny - 0.18 * nx;
      const density = (1 - distance * distance * distance) * 0.85 + light * 0.35 + (rng() - 0.5) * 0.2 + boost;
      if (density <= bayer(x, y) * 0.95) continue;
      const existing = canvas.get(x, y);
      // Thin limbs get half buried in their own leaves; the trunk never does.
      if (existing && existing.kind === "branch" && rng() < 0.45) continue;
      // The glyph is the shading: heavy letters where the light falls, light ones in shadow.
      const tone = light * 0.8 + (1 - distance) * 0.2 + (rng() - 0.5) * 0.16;
      let ch: string;
      if (tone > 0.62) ch = "@";
      else if (tone > 0.5) ch = "&";
      else if (tone > 0.38) ch = "%";
      else if (tone > 0.27) ch = "*";
      else ch = rng() < 0.5 ? ":" : ".";
      const order = clock + Math.round(distance * 6);
      canvas.put(x, y, ch, "leaf", order);
      if (order > last) last = order;
    }
  }
  return last;
}

interface BranchPlan {
  x: number;
  y: number;
  /** -1 grows left, 1 grows right. */
  side: number;
  length: number;
  /** Chance that a step climbs a row instead of running flat. */
  rise: number;
  thick: number;
  depth: number;
  clock: number;
}

interface GrowContext {
  canvas: Canvas;
  rng: Rng;
  /** Foliage never shrinks as far as the limbs do, or a small tree is all twig. */
  padScale: number;
  /** Extra leaf density for small trees, where a thin pad disappears. */
  padBoost: number;
  last: number;
}

function growBranch(ctx: GrowContext, plan: BranchPlan): void {
  const { canvas, rng, padScale } = ctx;
  let { x, y } = plan;
  let clock = plan.clock;
  const margin = 2;
  for (let step = 0; step < plan.length; step++) {
    const climb = rng() < plan.rise;
    let dx = plan.side * (rng() < 0.72 ? 1 : 2);
    if (climb && rng() < 0.22) dx = 0;
    // Stay on the canvas: near an edge the limb turns upward instead.
    if (x + dx < margin || x + dx >= canvas.width - margin) dx = 0;
    const climbing = climb || dx === 0;
    if (climbing && y < 3) break;
    clock += 1;
    if (Math.abs(dx) === 2) canvas.put(x + plan.side, y, "_", "branch", clock);
    x += dx;
    stamp(canvas, x, y, dx, climbing, plan.thick, "branch", clock);
    if (climbing) y -= 1;

    const room = plan.length - step;
    if (plan.depth < 2 && step >= 1 && room > 3 && rng() < 0.2) {
      growBranch(ctx, {
        x,
        y,
        side: rng() < 0.65 ? plan.side : -plan.side,
        length: Math.max(2, Math.round(room * randRange(rng, 0.45, 0.7))),
        rise: randRange(rng, 0.5, 0.75),
        thick: 1,
        depth: plan.depth + 1,
        clock,
      });
    }
  }
  const rx = Math.max(2, padScale * randRange(rng, 5, 8.5) * (plan.depth === 0 ? 1 : 0.75));
  const ry = Math.max(1, padScale * randRange(rng, 1.5, 2.3));
  const end = growPad(canvas, rng, x + plan.side * rx * 0.25, y - ry * 0.35, rx, ry, clock, ctx.padBoost);
  if (end > ctx.last) ctx.last = end;
}

function drawPot(canvas: Canvas, centre: number, potWidth: number): void {
  const top = canvas.height - POT_ROWS;
  const left = centre - Math.floor(potWidth / 2);
  const rim = "." + "=".repeat(potWidth - 2) + ".";
  let wall = "\\";
  for (let i = 0; i < potWidth - 4; i++) wall += i % 2 === 0 ? "." : " ";
  wall += "/";
  const base = "`" + "-".repeat(potWidth - 6) + "'";
  for (let i = 0; i < rim.length; i++) canvas.put(left + i, top, rim[i], "pot", 0);
  for (let i = 0; i < wall.length; i++) {
    if (wall[i] !== " ") canvas.put(left + 1 + i, top + 1, wall[i], "pot", 0);
  }
  for (let i = 0; i < base.length; i++) canvas.put(left + 2 + i, top + 2, base[i], "pot", 0);
}

export function growBonsai(options: BonsaiOptions): Bonsai {
  const { width, height, seed } = options;
  const pot = options.pot ?? true;
  const roots = options.roots ?? false;
  const rng = mulberry32(seed);
  const floor = pot ? height - POT_ROWS : height;
  const canvas = new Canvas(width, height, floor);

  // Everything is sized off the room the tree has to grow in.
  const usable = floor - 1;
  const scale = Math.min(1.35, Math.max(0.28, usable / 15));
  const maxThick = scale >= 0.8 ? 3 : scale >= 0.5 ? 2 : 1;
  const small = scale < 0.6;
  const trunkRows = Math.max(2, Math.round(usable * (small ? randRange(rng, 0.45, 0.6) : randRange(rng, 0.56, 0.7))));

  const slant = randRange(rng, -0.45, 0.45);
  const sway = randRange(rng, 0.55, 1.25);
  const waves = randRange(rng, 0.75, 1.5);
  const phase = randRange(rng, 0, Math.PI * 2);

  const centre = Math.floor(width / 2);
  const reach = Math.max(2, Math.floor(width / 2) - 3);
  const baseX = Math.round(Math.min(centre + reach * 0.35, Math.max(centre - reach * 0.35, centre - slant * trunkRows * 0.7)));

  if (pot) {
    let potWidth = Math.round(Math.min(27, Math.max(9, width * 0.4)));
    if (potWidth % 2 === 0) potWidth += 1;
    const half = Math.floor(potWidth / 2);
    drawPot(canvas, Math.min(width - half - 1, Math.max(half, baseX)), potWidth);
  }

  const ctx: GrowContext = { canvas, rng, padScale: Math.max(scale, 0.62), padBoost: small ? 0.2 : 0, last: 0 };

  let x = baseX;
  let y = floor - 1;
  let clock = 0;
  let climbed = 0;
  let sinceBranch = 0;
  let nextSide = rng() < 0.5 ? -1 : 1;
  let lastFlat = false;
  // Guard against a run of flat steps never finishing the climb.
  for (let guard = 0; climbed < trunkRows && guard < trunkRows * 4; guard++) {
    const progress = climbed / trunkRows;
    const thick = progress < 0.34 ? maxThick : progress < 0.68 ? Math.max(1, maxThick - 1) : 1;
    const lean = slant + sway * Math.sin(phase + progress * waves * Math.PI * 2);
    let dx = Math.round(lean + randRange(rng, -0.55, 0.55));
    dx = Math.max(-1, Math.min(1, dx));
    // The first step always goes straight up, so the base sits square on the soil.
    if (guard === 0 || x + dx < 3 || x + dx >= width - 3) dx = 0;
    // A flat step jogs the trunk sideways. Thick wood does not jog, and never twice running.
    const climbing: boolean = dx === 0 || thick >= 3 || lastFlat || rng() >= 0.2;
    lastFlat = !climbing;
    if (climbing && y < 2) break;
    clock += 1;
    x += dx;
    stamp(canvas, x, y, dx, climbing, thick, "trunk", clock);
    if (guard === 0 && (pot || roots) && maxThick >= 2) {
      // Roots flaring over the rim, or into the soil.
      const flare = maxThick >= 3 ? 2 : 1;
      canvas.put(x - flare, y, "_", "trunk", clock);
      canvas.put(x + flare + (maxThick >= 3 ? 0 : 1), y, "_", "trunk", clock);
    }
    if (climbing) {
      y -= 1;
      climbed += 1;
    }

    sinceBranch += 1;
    const lowBare = progress < 0.26;
    const spacing = Math.max(1, Math.round(2 * scale));
    if (!lowBare && climbing && sinceBranch > spacing && (rng() < 0.62 || sinceBranch > spacing + 2)) {
      // Prefer the outside of the bend, otherwise alternate sides.
      const side = dx !== 0 && rng() < 0.7 ? -dx : nextSide;
      nextSide = -side;
      sinceBranch = 0;
      const span = side < 0 ? x - 2 : width - 3 - x;
      const wanted = Math.round(scale * randRange(rng, 7, 13) * (1.15 - progress * 0.6));
      const length = Math.max(2, Math.min(wanted, Math.floor(span * 0.75)));
      growBranch(ctx, {
        x: x + side * (thick >= 3 ? 1 : 0),
        y,
        side,
        length,
        rise: randRange(rng, 0.22, 0.42) + progress * 0.25,
        thick: 1,
        depth: 0,
        clock,
      });
    }
  }

  // The apex: one wider pad over the top of the trunk.
  const apexRx = Math.max(2, ctx.padScale * randRange(rng, 6, 9.5));
  const apexRy = Math.max(1, ctx.padScale * randRange(rng, 1.7, 2.6));
  const apexEnd = growPad(canvas, rng, x + randInt(rng, -1, 1), y - apexRy * 0.3, apexRx, apexRy, clock, ctx.padBoost);
  if (apexEnd > ctx.last) ctx.last = apexEnd;

  if (pot) {
    // A little moss on the soil either side of the trunk.
    for (let offset = -5; offset <= 5; offset++) {
      if (Math.abs(offset) < 3) continue;
      const mx = baseX + offset;
      if (rng() < 0.55 && !canvas.get(mx, floor - 1)) {
        canvas.put(mx, floor - 1, rng() < 0.5 ? "," : ".", "leaf", 0);
      }
    }
  }

  const cells = canvas.cells();
  let duration = Math.max(ctx.last, clock);
  for (const cell of cells) duration = Math.max(duration, Math.ceil(revealTick(cell)));
  return { width, height, seed, cells, duration };
}

/** The whole tree as plain text rows, mostly for tests and no-script fallbacks. */
export function bonsaiLines(bonsai: Bonsai): string[] {
  const rows: string[][] = Array.from({ length: bonsai.height }, () => new Array<string>(bonsai.width).fill(" "));
  for (const cell of bonsai.cells) rows[cell.y][cell.x] = cell.ch;
  return rows.map((row) => row.join(""));
}
