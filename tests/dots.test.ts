import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LEAF_FADE_TICKS } from "../src/lib/ascii/bonsai";
import { DOTS_X, DOTS_Y, DotCanvas, dotChar } from "../src/lib/ascii/dots";
import { STEP, Timber } from "../src/lib/ascii/timber";
import { growTree, leafReveal } from "../src/lib/ascii/tree";

const BRAILLE_ROWS = /^[\u2800-\u28ff\n]*$/;

describe("dots", () => {
  it("maps a byte to its Braille pattern", () => {
    expect(dotChar(0)).toBe("\u2800");
    expect(dotChar(0xff)).toBe("\u28ff");
    expect(dotChar(0x1ff)).toBe("\u28ff");
    expect(DOTS_X * DOTS_Y).toBe(8);
  });

  it("puts each of a cell's eight dots on the bit Unicode gives it", () => {
    // Left column top to bottom, then right column: dots 1 2 3 7 and 4 5 6 8.
    const expected = [
      [0, 0, "\u2801"],
      [0, 1, "\u2802"],
      [0, 2, "\u2804"],
      [0, 3, "\u2840"],
      [1, 0, "\u2808"],
      [1, 1, "\u2810"],
      [1, 2, "\u2820"],
      [1, 3, "\u2880"],
    ] as const;
    for (const [x, y, ch] of expected) {
      const canvas = new DotCanvas(1, 1);
      canvas.set(x, y);
      expect(canvas.toText()).toBe(ch);
      expect(canvas.has(x, y)).toBe(true);
      expect(canvas.count()).toBe(1);
    }
  });

  it("is two dots wide and four tall per cell, and ignores dots outside it", () => {
    const canvas = new DotCanvas(3, 2);
    expect([canvas.width, canvas.height]).toEqual([6, 8]);
    for (const [x, y] of [
      [-1, 0],
      [6, 0],
      [0, -1],
      [0, 8],
    ]) {
      canvas.set(x, y);
      expect(canvas.has(x, y)).toBe(false);
      expect(canvas.inside(x, y)).toBe(false);
    }
    expect(canvas.count()).toBe(0);
    canvas.set(5, 7);
    expect(canvas.cells[5]).toBe(0x80);
  });

  it("prints rows of Braille, blank inside a row and nothing after its last dot", () => {
    const canvas = new DotCanvas(4, 3);
    canvas.set(4, 0);
    canvas.set(0, 9);
    expect(canvas.toText()).toBe("\u2800\u2800\u2801\n\n\u2802");
    expect(canvas.toText()).toMatch(BRAILLE_ROWS);
    expect(new DotCanvas(4, 3).toText()).toBe("\n\n");
  });

  it("visits every dot that is on, once", () => {
    const canvas = new DotCanvas(5, 4);
    const wanted = new Set(["0,0", "9,15", "3,7", "4,8", "7,2"]);
    for (const key of wanted) {
      const [x, y] = key.split(",").map(Number);
      canvas.set(x, y);
    }
    const seen: string[] = [];
    canvas.each((x, y) => seen.push(`${x},${y}`));
    expect(seen).toHaveLength(wanted.size);
    expect(new Set(seen)).toEqual(wanted);
  });

  it("copies, adds, cuts and wipes", () => {
    const a = new DotCanvas(3, 2);
    a.set(0, 0);
    a.set(3, 5);
    const b = a.copy();
    b.set(5, 7);
    expect(a.count()).toBe(2);
    expect(b.count()).toBe(3);

    a.add(b);
    expect(a.count()).toBe(3);

    const mask = new DotCanvas(3, 2);
    mask.set(0, 0);
    mask.set(1, 1);
    a.cut(mask);
    expect(a.has(0, 0)).toBe(false);
    expect(a.count()).toBe(2);

    // Whole cells at a time: the cell (1, 1) holds the dot at (3, 5).
    const covered = new Uint8Array(6);
    covered[4] = 1;
    a.cutCells(covered);
    expect(a.has(3, 5)).toBe(false);
    expect(a.has(5, 7)).toBe(true);

    a.wipe();
    expect(a.count()).toBe(0);
  });

  it("grows a halo one dot in every direction, clipped at the edges", () => {
    const canvas = new DotCanvas(3, 2);
    canvas.set(3, 4);
    const halo = canvas.halo();
    expect(halo.count()).toBe(5);
    for (const [x, y] of [
      [3, 4],
      [2, 4],
      [4, 4],
      [3, 3],
      [3, 5],
    ]) {
      expect(halo.has(x, y)).toBe(true);
    }
    expect(halo.has(2, 3)).toBe(false);
    // The original is left alone.
    expect(canvas.count()).toBe(1);

    const corner = new DotCanvas(3, 2);
    corner.set(0, 0);
    expect(corner.halo().count()).toBe(3);
  });
});

describe("timber", () => {
  it("stamps a round body and keeps the earliest tick for every dot", () => {
    const timber = new Timber(10, 5);
    timber.stamp(10, 10, 3, 7, false);
    expect(timber.has(10, 10)).toBe(true);
    expect(timber.has(13, 10)).toBe(true);
    expect(timber.has(10, 7)).toBe(true);
    // Round, not square.
    expect(timber.has(13, 13)).toBe(false);
    expect(timber.has(14, 10)).toBe(false);
    expect(timber.has(-1, 0)).toBe(false);
    expect(timber.last).toBe(7);

    timber.stamp(11, 10, 3, 2, false);
    expect(timber.order[10 * timber.width + 10]).toBe(2);
    timber.stamp(11, 10, 3, 9, false);
    expect(timber.order[10 * timber.width + 10]).toBe(2);
    expect(timber.last).toBe(9);
  });

  it("clips a stamp at the frame", () => {
    const timber = new Timber(4, 2);
    timber.stamp(0, 0, 3, 0, true);
    timber.stamp(7, 7, 3, 0, true);
    expect(timber.has(0, 0)).toBe(true);
    expect(timber.has(7, 7)).toBe(true);
    expect(timber.dots({ lit: 1, shaded: 1 }).every((dot) => dot.x >= 0 && dot.x < 8 && dot.y >= 0 && dot.y < 8)).toBe(true);
  });

  it("says which cells hold wood and which hold trunk", () => {
    const timber = new Timber(10, 5);
    timber.stamp(3, 6, 1.2, 0, true);
    timber.stamp(15, 14, 1.2, 0, false);
    const { core, wood } = timber.cells();
    // Dot (3, 6) is in cell (1, 1); dot (15, 14) is in cell (7, 3).
    expect(wood[1 * 10 + 1]).toBe(1);
    expect(core[1 * 10 + 1]).toBe(1);
    expect(wood[3 * 10 + 7]).toBe(1);
    expect(core[3 * 10 + 7]).toBe(0);
    expect(wood[0]).toBe(0);
  });

  it("always inks the outline, and the inside more the further it is from the light", () => {
    const timber = new Timber(20, 12);
    // A wide upright trunk that runs off the top and the bottom of the frame.
    for (let y = -4; y < timber.height + 4; y += STEP) timber.stamp(20, y, 9, 0, true);
    const dots = timber.dots({ lit: 0.1, shaded: 0.9 });
    const at = new Map(dots.map((dot) => [`${dot.x},${dot.y}`, dot]));

    const edges = dots.filter((dot) => !timber.has(dot.x - 1, dot.y) || !timber.has(dot.x + 1, dot.y));
    expect(edges.length).toBeGreaterThan(80);
    expect(edges.every((dot) => dot.ink)).toBe(true);

    const share = (from: number, to: number): number => {
      const band = dots.filter((dot) => dot.x >= from && dot.x <= to);
      return band.filter((dot) => dot.ink).length / band.length;
    };
    expect(share(13, 16)).toBeLessThan(0.4);
    expect(share(24, 27)).toBeGreaterThan(0.6);

    // The frame's edge is not an outline: wood carries on past it.
    const top = dots.filter((dot) => dot.y === 0);
    expect(top.some((dot) => !dot.ink)).toBe(true);
    expect(at.get("20,0")).toBeDefined();
  });

  it("can ink nothing but the outline, or every dot", () => {
    const timber = new Timber(10, 6);
    for (let y = 2; y < 22; y += STEP) timber.stamp(10, y, 5, 0, true);
    const bare = timber.dots({ lit: 0, shaded: 0 });
    const full = timber.dots({ lit: 1, shaded: 1 });
    expect(full).toHaveLength(bare.length);
    expect(full.every((dot) => dot.ink)).toBe(true);
    const inked = bare.filter((dot) => dot.ink).length;
    expect(inked).toBeGreaterThan(30);
    expect(inked).toBeLessThan(bare.length / 2);
  });
});

describe("tree", () => {
  const sizes = [
    { cols: 112, rows: 22, ground: 20 },
    { cols: 49, rows: 18, ground: 16 },
    { cols: 24, rows: 18, ground: 16 },
  ];

  it("grows the same tree from the same seed, and another from another", () => {
    const options = { ...sizes[0], seed: 31 };
    expect(growTree(options)).toEqual(growTree(options));
    expect(growTree({ ...options, seed: 32 }).wood).not.toEqual(growTree(options).wood);
  });

  it("always produces a whole tree that stays in its frame", () => {
    const problems: string[] = [];
    for (const size of sizes) {
      for (let seed = 1; seed <= 80; seed++) {
        const tree = growTree({ ...size, seed });
        const where = `seed ${seed} at ${size.cols}x${size.rows}`;
        if (tree.wood.length < 40) problems.push(`${where}: only ${tree.wood.length} dots of wood`);
        if (tree.leaves.length < 12) problems.push(`${where}: only ${tree.leaves.length} leaves`);
        if (!tree.wood.some((dot) => dot.ink)) problems.push(`${where}: no wood is inked`);
        for (const dot of tree.wood) {
          if (dot.x < 0 || dot.x >= size.cols * DOTS_X || dot.y < 0 || dot.y >= size.rows * DOTS_Y) {
            problems.push(`${where}: wood off the frame at ${dot.x},${dot.y}`);
          }
          if (dot.order > tree.duration) problems.push(`${where}: wood after the tree is grown`);
        }
        const seen = new Set<number>();
        for (const leaf of tree.leaves) {
          if (leaf.x < 0 || leaf.x >= size.cols || leaf.y < 0 || leaf.y >= size.ground) {
            problems.push(`${where}: leaf off the frame at ${leaf.x},${leaf.y}`);
          }
          if (!/^[\x21-\x7e]$/.test(leaf.ch)) problems.push(`${where}: leaf is not a printable glyph`);
          const cell = leaf.y * size.cols + leaf.x;
          if (seen.has(cell)) problems.push(`${where}: two leaves in one cell`);
          seen.add(cell);
          // Leaves never cover the trunk.
          if (tree.trunkCells[cell]) problems.push(`${where}: leaf on the trunk at ${leaf.x},${leaf.y}`);
          if (leafReveal(leaf) > tree.duration) problems.push(`${where}: leaf after the tree is grown`);
        }
        if (tree.trunkX < size.cols * 0.2 || tree.trunkX > size.cols * 0.8) problems.push(`${where}: foot at ${tree.trunkX}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("stands on the soil line and grows upward from it", () => {
    for (const seed of [3, 12, 864555]) {
      const tree = growTree({ ...sizes[0], seed });
      const soil = sizes[0].ground * DOTS_Y;
      const foot = tree.wood.filter((dot) => dot.y === soil - 1);
      expect(foot.length).toBeGreaterThan(2);
      expect(Math.min(...foot.map((dot) => dot.order))).toBeLessThan(1);
      // The highest wood is the last to appear.
      const top = Math.min(...tree.wood.map((dot) => dot.y));
      const crown = tree.wood.filter((dot) => dot.y <= top + 2);
      expect(Math.min(...crown.map((dot) => dot.order))).toBeGreaterThan(5);
      // Roots reach into the soil rows, where a trunk alone would stop.
      expect(tree.wood.some((dot) => dot.y >= soil)).toBe(true);
    }
  });

  it("does not grow plumb: the trunk wanders and throws limbs to both sides", () => {
    let wandering = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const tree = growTree({ ...sizes[0], seed });
      const xs = tree.wood.map((dot) => dot.x);
      const spread = Math.max(...xs) - Math.min(...xs);
      // A plumb trunk would be a handful of dots wide.
      expect(spread).toBeGreaterThan(16);
      const foot = tree.trunkX * DOTS_X;
      if (xs.some((x) => x < foot - 8) && xs.some((x) => x > foot + 8)) wandering += 1;
    }
    expect(wandering).toBeGreaterThan(24);
  });

  it("fades each leaf in a little after the limb that carries it", () => {
    const tree = growTree({ ...sizes[0], seed: 12 });
    for (const leaf of tree.leaves) {
      expect(leafReveal(leaf)).toBeGreaterThanOrEqual(leaf.order);
      expect(leafReveal(leaf)).toBeLessThan(leaf.order + LEAF_FADE_TICKS);
    }
    expect(tree.duration).toBeGreaterThan(10);
  });
});

describe("the dot font", () => {
  // Built by scripts/gen-dots-font.py. These only check that both faces are there and small.
  for (const face of ["regular", "bold"]) {
    it(`ships a ${face} face as a small WOFF2 file`, () => {
      const path = fileURLToPath(new URL(`../public/fonts/dryad-dots-${face}.woff2`, import.meta.url));
      const file = readFileSync(path);
      expect(file.subarray(0, 4).toString("latin1")).toBe("wOF2");
      expect(file.length).toBeGreaterThan(600);
      expect(file.length).toBeLessThan(4096);
    });
  }
});
