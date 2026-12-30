// The fog's memory of the pointer.
//
// Everything else in the scene is a function of the seed and the clock. A
// fluid is not: where it is now depends on where it was a moment ago. So the
// fog gets a small solver of its own, one cell per character. The pointer
// drags the air along with it and parts the fog: what it pushes out of its
// way heaps up ahead of it and to its sides, and a clear wake is left behind.
// The air keeps moving after the pointer has gone, curls round behind it,
// and comes to rest; the fog closes in again.
//
// It is the usual stable-fluids recipe (Stam, 1999): push, make the flow
// divergence-free, carry everything along the flow, let it die down. Each
// step is a fixed, deterministic function of the last, so it can be tested.

import { COLUMN } from "./clicks";

export interface Stir {
  /** Where the pointer is, in character cells. */
  x: number;
  y: number;
  /** How fast it is moving, in columns and rows per second. */
  vx: number;
  vy: number;
}

/** A column is narrower than a row is tall, so pressure pushes harder across than down. */
const ACROSS = 1 / (COLUMN * COLUMN);
const PRESSURE_ROUNDS = 10;

/** How much of the pointer's speed the air takes on. */
const DRAG = 0.5;
/** The fastest the pointer is taken to move, in columns and rows per second. */
const TOP_SPEED = { x: 90, y: 40 };
/** How wide the pointer's touch is: the square of its radius, in row heights. */
const TOUCH = 6;
/** The share of the fog the pointer clears from the cell it is in. */
const CLEARS = 0.92;
/** Where it would clear less than this share it clears nothing: that is the edge of its wake. */
const WAKE_EDGE = 0.25;
/** How far from the pointer the fog it pushed aside heaps up, in row heights, and how wide the heap is. */
const HEAP_AT = 4;
const HEAP_WIDTH = 1.3;
/** Beyond this many row heights the pointer touches nothing. */
const REACH = 7;
/** How much fog the pointer heaps up for every row height it travels. */
const HEAPS = 0.5;
/** The furthest fog can be carried from where it belongs, in columns and rows. */
const FARTHEST = { x: 14, y: 6 };

/** Seconds for each thing to fall to about a third of what it was. */
const AIR_SETTLES = 0.7;
const FOG_RETURNS = 2.2;
const SHAPE_RETURNS = 1.8;

export class Flow {
  /** Velocity of the air, in columns and rows per second. */
  readonly ux: Float32Array;
  readonly uy: Float32Array;
  /** How far the fog now in a cell has been carried, in columns and rows. */
  readonly shiftX: Float32Array;
  readonly shiftY: Float32Array;
  /** The share of its fog a cell has lost, up to 1. Below 0 where fog has been heaped up instead. */
  readonly gap: Float32Array;
  /** False once everything has settled: there is nothing to work out and nothing to show. */
  moving = false;

  private readonly pressure: Float32Array;
  private readonly spread: Float32Array;
  private readonly spare: Float32Array[];

  constructor(
    readonly cols: number,
    readonly rows: number,
  ) {
    const size = cols * rows;
    this.ux = new Float32Array(size);
    this.uy = new Float32Array(size);
    this.shiftX = new Float32Array(size);
    this.shiftY = new Float32Array(size);
    this.gap = new Float32Array(size);
    this.pressure = new Float32Array(size);
    this.spread = new Float32Array(size);
    this.spare = Array.from({ length: 5 }, () => new Float32Array(size));
  }

  /** Moves the fog on by `dt` seconds. `stir` is the pointer, if it is over the scene. */
  step(dt: number, stir: Stir | null): void {
    if (dt <= 0 || (!stir && !this.moving)) return;
    if (stir) this.push(stir, dt);
    this.balance();
    this.carry(dt);
    this.settle(dt);
  }

  /** The pointer drags the air it passes through, clears the fog where it is, and heaps it up ahead. */
  private push(stir: Stir, dt: number): void {
    const vx = Math.max(-TOP_SPEED.x, Math.min(TOP_SPEED.x, stir.vx));
    const vy = Math.max(-TOP_SPEED.y, Math.min(TOP_SPEED.y, stir.vy));
    // Its speed and heading as they look on screen.
    const speed = Math.hypot(vx * COLUMN, vy);
    const headX = speed > 0 ? (vx * COLUMN) / speed : 0;
    const headY = speed > 0 ? vy / speed : 0;
    // Along the whole path since the last step, not only where it ended up.
    const stops = Math.min(12, Math.max(1, Math.ceil((speed * dt) / 0.8)));
    // What it pushes aside depends on how far it went, not on how long it took.
    const pushed = ((speed * dt) / stops) * HEAPS;
    for (let stop = 1; stop <= stops; stop++) {
      const back = (1 - stop / stops) * dt;
      const px = stir.x - vx * back;
      const py = stir.y - vy * back;
      const top = Math.max(0, Math.floor(py - REACH));
      const bottom = Math.min(this.rows - 1, Math.ceil(py + REACH));
      const left = Math.max(0, Math.floor(px - REACH / COLUMN));
      const right = Math.min(this.cols - 1, Math.ceil(px + REACH / COLUMN));
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
          const dx = (x - px) * COLUMN;
          const dy = y - py;
          const far = Math.hypot(dx, dy);
          const touch = Math.exp(-(far * far) / TOUCH);
          const index = y * this.cols + x;
          this.ux[index] += (vx * DRAG - this.ux[index]) * touch * 0.6;
          this.uy[index] += (vy * DRAG - this.uy[index]) * touch * 0.6;
          // Only where it actually is: further out, a heap it left earlier stays.
          const cleared = touch * CLEARS;
          if (cleared > WAKE_EDGE && cleared > this.gap[index]) this.gap[index] = cleared;
          // The fog it pushed out goes ahead of it and to its sides, never behind.
          if (pushed > 0 && far > 0.5) {
            const ahead = Math.max(0, 0.4 + 0.6 * ((dx * headX + dy * headY) / far));
            const off = (far - HEAP_AT) / HEAP_WIDTH;
            this.gap[index] = Math.max(-1, this.gap[index] - Math.exp(-off * off) * ahead * pushed);
          }
        }
      }
    }
  }

  /**
   * Air does not pile up. Wherever the push left more flowing into a cell
   * than out of it, pressure builds and turns the flow aside, which is what
   * makes it curl round behind the pointer instead of just following it.
   */
  private balance(): void {
    const { cols, rows, ux, uy, pressure, spread } = this;
    const lastCol = cols - 1;
    const lastRow = rows - 1;
    for (let y = 0; y < rows; y++) {
      const up = y > 0 ? cols : 0;
      const down = y < lastRow ? cols : 0;
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        spread[i] = 0.5 * (ux[x < lastCol ? i + 1 : i] - ux[x > 0 ? i - 1 : i]) + 0.5 * (uy[i + down] - uy[i - up]);
      }
    }
    // The frame's edges are open: pressure outside is nothing, and air can leave.
    const share = 1 / (2 * ACROSS + 2);
    for (let round = 0; round < PRESSURE_ROUNDS; round++) {
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x;
          const beside = (x > 0 ? pressure[i - 1] : 0) + (x < lastCol ? pressure[i + 1] : 0);
          const above = (y > 0 ? pressure[i - cols] : 0) + (y < lastRow ? pressure[i + cols] : 0);
          pressure[i] = (ACROSS * beside + above - spread[i]) * share;
        }
      }
    }
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        ux[i] -= ACROSS * 0.5 * ((x < lastCol ? pressure[i + 1] : 0) - (x > 0 ? pressure[i - 1] : 0));
        uy[i] -= 0.5 * ((y < lastRow ? pressure[i + cols] : 0) - (y > 0 ? pressure[i - cols] : 0));
      }
    }
  }

  /** Everything rides the flow: what is in a cell now is what was upstream of it a moment ago. */
  private carry(dt: number): void {
    const { cols, rows, ux, uy, shiftX, shiftY, gap, spare } = this;
    const [nextUx, nextUy, nextShiftX, nextShiftY, nextGap] = spare;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        const u = ux[i];
        const v = uy[i];
        if (u === 0 && v === 0) {
          // Still air carries nothing anywhere.
          nextUx[i] = 0;
          nextUy[i] = 0;
          nextGap[i] = gap[i];
          nextShiftX[i] = shiftX[i];
          nextShiftY[i] = shiftY[i];
          continue;
        }
        // Where it came from, and the four cells round that spot.
        const fromX = Math.min(cols - 1, Math.max(0, x - u * dt));
        const fromY = Math.min(rows - 1, Math.max(0, y - v * dt));
        const x0 = Math.floor(fromX);
        const y0 = Math.floor(fromY);
        const tx = fromX - x0;
        const ty = fromY - y0;
        const a = y0 * cols + x0;
        const b = x0 < cols - 1 ? a + 1 : a;
        const c = y0 < rows - 1 ? a + cols : a;
        const d = c + (b - a);
        const wa = (1 - tx) * (1 - ty);
        const wb = tx * (1 - ty);
        const wc = (1 - tx) * ty;
        const wd = tx * ty;
        nextUx[i] = ux[a] * wa + ux[b] * wb + ux[c] * wc + ux[d] * wd;
        nextUy[i] = uy[a] * wa + uy[b] * wb + uy[c] * wc + uy[d] * wd;
        nextGap[i] = gap[a] * wa + gap[b] * wb + gap[c] * wc + gap[d] * wd;
        // The fog that arrives has been carried this much further.
        nextShiftX[i] = shiftX[a] * wa + shiftX[b] * wb + shiftX[c] * wc + shiftX[d] * wd + u * dt;
        nextShiftY[i] = shiftY[a] * wa + shiftY[b] * wb + shiftY[c] * wc + shiftY[d] * wd + v * dt;
      }
    }
    ux.set(nextUx);
    uy.set(nextUy);
    gap.set(nextGap);
    shiftX.set(nextShiftX);
    shiftY.set(nextShiftY);
  }

  /** The air slows, the fog seeps back, and its shape returns to what the weather made it. */
  private settle(dt: number): void {
    const slow = Math.exp(-dt / AIR_SETTLES);
    const fill = Math.exp(-dt / FOG_RETURNS);
    const ease = Math.exp(-dt / SHAPE_RETURNS);
    let most = 0;
    for (let index = 0; index < this.gap.length; index++) {
      this.ux[index] = Math.abs(this.ux[index]) < 0.01 ? 0 : this.ux[index] * slow;
      this.uy[index] = Math.abs(this.uy[index]) < 0.01 ? 0 : this.uy[index] * slow;
      this.gap[index] = Math.min(1, Math.max(-1, this.gap[index] * fill));
      this.shiftX[index] = Math.max(-FARTHEST.x, Math.min(FARTHEST.x, this.shiftX[index] * ease));
      this.shiftY[index] = Math.max(-FARTHEST.y, Math.min(FARTHEST.y, this.shiftY[index] * ease));
      most = Math.max(
        most,
        Math.abs(this.ux[index]) * 0.2,
        Math.abs(this.uy[index]) * 0.2,
        Math.abs(this.gap[index]),
        Math.abs(this.shiftX[index]) * 0.15,
        Math.abs(this.shiftY[index]) * 0.15,
      );
    }
    this.moving = most > 0.02;
    if (!this.moving) this.still();
  }

  /** Back to untouched fog. */
  still(): void {
    for (const field of [this.ux, this.uy, this.shiftX, this.shiftY, this.gap, this.pressure]) field.fill(0);
    this.moving = false;
  }
}
