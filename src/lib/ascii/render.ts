// Turning cells and frames into markup. Kept apart from the generators so
// those stay plain data and are easy to test.

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export interface DrawCell {
  x: number;
  y: number;
  ch: string;
  kind: string;
}

/**
 * Rows of HTML for a character grid, one slot per cell, row by row.
 * Neighbouring cells of the same kind share one span, so a whole tree is a
 * few dozen elements, not a few hundred. Empty cells are spaces: the result
 * goes inside a <pre>.
 */
export function gridToHtml(cols: number, rows: number, grid: readonly (DrawCell | undefined)[]): string {
  const lines: string[] = [];
  for (let y = 0; y < rows; y++) {
    let line = "";
    let runKind: string | null = null;
    let run = "";
    const flush = (): void => {
      if (run === "") return;
      line += runKind === null ? run : `<span class="k-${runKind}">${run}</span>`;
      run = "";
    };
    for (let x = 0; x < cols; x++) {
      const cell = grid[y * cols + x];
      const kind = cell ? cell.kind : null;
      if (kind !== runKind) {
        flush();
        runKind = kind;
      }
      run += cell ? escapeHtml(cell.ch) : " ";
    }
    flush();
    lines.push(line.replace(/ +$/, ""));
  }
  return lines.join("\n");
}

/** The same, from a loose list of cells. A later cell replaces an earlier one. */
export function cellsToHtml(cols: number, rows: number, cells: Iterable<DrawCell>): string {
  const grid: (DrawCell | undefined)[] = new Array<DrawCell | undefined>(cols * rows);
  for (const cell of cells) {
    if (cell.x < 0 || cell.x >= cols || cell.y < 0 || cell.y >= rows) continue;
    grid[cell.y * cols + cell.x] = cell;
  }
  return gridToHtml(cols, rows, grid);
}

/** A bar like `[#########.......]`, for anything that used to be a progress bar. */
export function asciiBar(percent: number, width = 20, mark?: number): string {
  const clamped = Math.max(0, Math.min(100, percent));
  const filled = Math.round((clamped / 100) * width);
  // The mark sits in the cell the bar has to fill to reach it; a bar that got there covers it.
  const markAt = mark === undefined ? -1 : Math.min(width - 1, Math.max(0, Math.floor((mark / 100) * width)));
  let bar = "";
  for (let i = 0; i < width; i++) {
    if (i < filled) bar += "#";
    else bar += i === markAt ? "|" : ".";
  }
  return `[${bar}]`;
}
