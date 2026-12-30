// Wood, drawn in dots.
//
// A trunk or a limb is a pen stroke: a row of round stamps along a path, wide
// where the wood is thick and narrow where it thins. The strokes fill in a
// body; shading then decides which dots of that body are actually inked. The
// rest stay dark, and the body as a whole still hides what is behind it.

import { bayer } from "./dither";
import { DOTS_X, DOTS_Y } from "./dots";

export interface WoodDot {
  /** Position in dots. */
  x: number;
  y: number;
  /** Growth clock tick at which this dot appears. */
  order: number;
  /** Whether the dot is drawn. Dots that are not still hide what is behind the wood. */
  ink: boolean;
}

/**
 * How the body is inked: always an outline, and inside it a dither that
 * thickens away from the light, which comes from the left. `lit` and `shaded`
 * are how much of the wood is inked at its left and right edges, 0 to 1.
 * Far apart for a tree that stands in front, close together for one further
 * back, which reads flatter.
 */
export interface Bark {
  lit: number;
  shaded: number;
}

/** How far a pen moves between stamps. Half a dot leaves no gaps in a stroke. */
export const STEP = 0.5;

export class Timber {
  /** Size in dots. */
  readonly width: number;
  readonly height: number;
  /** Tick each dot appears at; Infinity where there is no wood. */
  readonly order: Float32Array;
  /** 1 where the dot belongs to a trunk, not a limb. */
  readonly core: Uint8Array;
  /** Where across its stroke a dot sits: -1 at the left edge, 1 at the right. */
  private readonly across: Float32Array;
  private readonly nearest: Float32Array;
  /** The latest tick any stamp was made at. */
  last = 0;

  constructor(
    readonly cols: number,
    readonly rows: number,
  ) {
    this.width = cols * DOTS_X;
    this.height = rows * DOTS_Y;
    const size = this.width * this.height;
    this.order = new Float32Array(size).fill(Infinity);
    this.core = new Uint8Array(size);
    this.across = new Float32Array(size);
    this.nearest = new Float32Array(size).fill(Infinity);
  }

  /** A round stamp of wood. */
  stamp(cx: number, cy: number, radius: number, order: number, core: boolean): void {
    const reach = Math.ceil(radius);
    const midX = Math.round(cx);
    const midY = Math.round(cy);
    for (let y = midY - reach; y <= midY + reach; y++) {
      if (y < 0 || y >= this.height) continue;
      for (let x = midX - reach; x <= midX + reach; x++) {
        if (x < 0 || x >= this.width) continue;
        const distance = Math.hypot(x - cx, y - cy) / radius;
        if (distance > 1) continue;
        const index = y * this.width + x;
        if (order < this.order[index]) this.order[index] = order;
        if (core) this.core[index] = 1;
        // The stroke whose centre line passes closest says which side of it this dot is on.
        if (distance < this.nearest[index]) {
          this.nearest[index] = distance;
          this.across[index] = (x - cx) / radius;
        }
      }
    }
    if (order > this.last) this.last = order;
  }

  has(x: number, y: number): boolean {
    return x >= 0 && x < this.width && y >= 0 && y < this.height && this.order[y * this.width + x] !== Infinity;
  }

  /** Wood carries on past the frame, so the frame's edge is never an outline. */
  private open(x: number, y: number): boolean {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return false;
    return this.order[y * this.width + x] === Infinity;
  }

  /** Which character cells hold trunk, and which hold any wood at all. */
  cells(): { core: Uint8Array; wood: Uint8Array } {
    const core = new Uint8Array(this.cols * this.rows);
    const wood = new Uint8Array(this.cols * this.rows);
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const index = y * this.width + x;
        if (this.order[index] === Infinity) continue;
        const cell = Math.floor(y / DOTS_Y) * this.cols + Math.floor(x / DOTS_X);
        wood[cell] = 1;
        if (this.core[index]) core[cell] = 1;
      }
    }
    return { core, wood };
  }

  /** Every dot of the body, with whether the bark inks it. */
  dots(bark: Bark): WoodDot[] {
    const out: WoodDot[] = [];
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const index = y * this.width + x;
        const order = this.order[index];
        if (order === Infinity) continue;
        const edge = this.open(x - 1, y) || this.open(x + 1, y) || this.open(x, y - 1) || this.open(x, y + 1);
        const tone = bark.lit + (bark.shaded - bark.lit) * (this.across[index] + 1) * 0.5;
        out.push({ x, y, order, ink: edge || tone > bayer(x, y) });
      }
    }
    return out;
  }
}
