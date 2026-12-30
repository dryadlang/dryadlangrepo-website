// Dots: a second, finer grid inside the character grid.
//
// A Braille pattern (U+2800 to U+28FF) is a character that holds a 2x4 block
// of dots, any of them on or off. Treat each dot as a pixel and a row of text
// becomes a strip of bitmap four pixels tall: the scene gets eight times the
// resolution and is still nothing but text.
//
// The dots only line up into one even matrix in a font drawn for it, which is
// what the "Dryad Dots" face is (see scripts/gen-dots-font.py).

/** Dots per character cell, across and down. */
export const DOTS_X = 2;
export const DOTS_Y = 4;

// Unicode numbers the dots down the left column, then down the right, with
// the bottom row added later: hence the order of the bits.
const BIT = [0x01, 0x08, 0x02, 0x10, 0x04, 0x20, 0x40, 0x80];

const PATTERN: string[] = Array.from({ length: 256 }, (_, bits) => String.fromCharCode(0x2800 + bits));

/** The character for a cell's eight dots. */
export function dotChar(bits: number): string {
  return PATTERN[bits & 0xff];
}

/** A bitmap stored the way it will be printed: one byte of dots per character cell. */
export class DotCanvas {
  /** Size in dots. */
  readonly width: number;
  readonly height: number;
  readonly cells: Uint8Array;

  constructor(
    readonly cols: number,
    readonly rows: number,
  ) {
    this.width = cols * DOTS_X;
    this.height = rows * DOTS_Y;
    this.cells = new Uint8Array(cols * rows);
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && x < this.width && y >= 0 && y < this.height;
  }

  set(x: number, y: number): void {
    if (!this.inside(x, y)) return;
    this.cells[(y >> 2) * this.cols + (x >> 1)] |= BIT[(y & 3) * 2 + (x & 1)];
  }

  has(x: number, y: number): boolean {
    if (!this.inside(x, y)) return false;
    return (this.cells[(y >> 2) * this.cols + (x >> 1)] & BIT[(y & 3) * 2 + (x & 1)]) !== 0;
  }

  wipe(): void {
    this.cells.fill(0);
  }

  copy(): DotCanvas {
    const twin = new DotCanvas(this.cols, this.rows);
    twin.cells.set(this.cells);
    return twin;
  }

  /** Adds every dot of another canvas of the same size. */
  add(other: DotCanvas): void {
    for (let i = 0; i < this.cells.length; i++) this.cells[i] |= other.cells[i];
  }

  /** Removes every dot that is on in `mask`. */
  cut(mask: DotCanvas): void {
    for (let i = 0; i < this.cells.length; i++) this.cells[i] &= ~mask.cells[i];
  }

  /** Empties whole character cells: the ones marked 1 in `covered`. */
  cutCells(covered: Uint8Array): void {
    for (let i = 0; i < this.cells.length; i++) if (covered[i]) this.cells[i] = 0;
  }

  /** How many dots are on. */
  count(): number {
    let total = 0;
    for (const cell of this.cells) {
      let bits = cell;
      while (bits) {
        bits &= bits - 1;
        total += 1;
      }
    }
    return total;
  }

  /** Calls back with every dot that is on. */
  each(visit: (x: number, y: number) => void): void {
    for (let i = 0; i < this.cells.length; i++) {
      const bits = this.cells[i];
      if (bits === 0) continue;
      const left = (i % this.cols) * DOTS_X;
      const top = Math.floor(i / this.cols) * DOTS_Y;
      for (let k = 0; k < 8; k++) if (bits & BIT[k]) visit(left + (k & 1), top + (k >> 1));
    }
  }

  /**
   * This canvas with every dot grown by one in each direction. Cutting a
   * lower layer with it leaves a dark line round whatever stands in front.
   */
  halo(): DotCanvas {
    const grown = new DotCanvas(this.cols, this.rows);
    this.each((x, y) => {
      grown.set(x, y);
      grown.set(x - 1, y);
      grown.set(x + 1, y);
      grown.set(x, y - 1);
      grown.set(x, y + 1);
    });
    return grown;
  }

  /**
   * Rows of Braille characters joined by newlines. Empty cells inside a row
   * are blank patterns, so the whole row is set in one font; empty cells at
   * the end of a row are left off.
   */
  toText(): string {
    const lines: string[] = [];
    for (let row = 0; row < this.rows; row++) {
      const start = row * this.cols;
      let end = this.cols;
      while (end > 0 && this.cells[start + end - 1] === 0) end -= 1;
      let line = "";
      for (let col = 0; col < end; col++) line += PATTERN[this.cells[start + col]];
      lines.push(line);
    }
    return lines.join("\n");
  }
}
