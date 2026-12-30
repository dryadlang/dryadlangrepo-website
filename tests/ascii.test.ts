import { describe, expect, it } from "vitest";
import { asciiBoxHtml, COPY_BUTTON } from "../src/lib/ascii/box";
import { bonsaiLines, growBonsai, LEAF_FADE_TICKS, revealTick } from "../src/lib/ascii/bonsai";
import { bayer, clamp01, ditherBit, ditherChar, RAMP } from "../src/lib/ascii/dither";
import { fbm, valueNoise } from "../src/lib/ascii/noise";
import { hash2, mulberry32, pick, randInt, randomSeed, randRange, seedFromQuery } from "../src/lib/ascii/prng";
import { asciiBar, cellsToHtml, escapeHtml, gridToHtml } from "../src/lib/ascii/render";
import { wordmark } from "../src/lib/ascii/wordmark";

const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;

describe("prng", () => {
  it("gives the same sequence for the same seed", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const first = Array.from({ length: 20 }, () => a());
    expect(Array.from({ length: 20 }, () => b())).toEqual(first);
    expect(first.every((value) => value >= 0 && value < 1)).toBe(true);
  });

  it("gives different sequences for different seeds", () => {
    expect(mulberry32(1)()).not.toBe(mulberry32(2)());
  });

  it("keeps randInt and randRange inside their bounds", () => {
    const rng = mulberry32(7);
    const ints = Array.from({ length: 500 }, () => randInt(rng, -2, 3));
    expect(Math.min(...ints)).toBe(-2);
    expect(Math.max(...ints)).toBe(3);
    const floats = Array.from({ length: 500 }, () => randRange(rng, 1.5, 2.5));
    expect(floats.every((value) => value >= 1.5 && value < 2.5)).toBe(true);
  });

  it("picks only from the list", () => {
    const rng = mulberry32(3);
    const items = ["a", "b", "c"] as const;
    for (let i = 0; i < 50; i++) expect(items).toContain(pick(rng, items));
  });

  it("makes six-digit seeds", () => {
    expect(randomSeed(() => 0)).toBe(100000);
    expect(randomSeed(() => 0.999999)).toBe(999999);
    const seed = randomSeed();
    expect(seed).toBeGreaterThanOrEqual(100000);
    expect(seed).toBeLessThan(1000000);
  });

  it("reads a seed from the query string and nothing else", () => {
    expect(seedFromQuery("?seed=864555")).toBe(864555);
    expect(seedFromQuery("?a=1&seed=42&b=2")).toBe(42);
    expect(seedFromQuery("")).toBeNull();
    expect(seedFromQuery("?seed=abc")).toBeNull();
    expect(seedFromQuery("?xseed=5")).toBeNull();
    expect(seedFromQuery("?seed=12x")).toBeNull();
  });

  it("hashes a cell to a stable value in [0, 1)", () => {
    expect(hash2(3, 9, 1)).toBe(hash2(3, 9, 1));
    expect(hash2(3, 9, 1)).not.toBe(hash2(9, 3, 1));
    for (let i = -20; i < 20; i++) {
      const value = hash2(i, i * 7, 5);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe("dither", () => {
  it("has sixteen distinct thresholds that repeat every four cells", () => {
    const values = new Set<number>();
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) values.add(bayer(x, y));
    expect(values.size).toBe(16);
    expect([...values].every((value) => value > 0 && value < 1)).toBe(true);
    expect(bayer(5, 6)).toBe(bayer(1, 2));
    expect(bayer(-3, -2)).toBe(bayer(1, 2));
  });

  it("clamps to [0, 1]", () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(2)).toBe(1);
    expect(clamp01(0.25)).toBe(0.25);
  });

  it("turns a brightness of k/16 into exactly k lit cells per 4x4 block", () => {
    for (let k = 0; k <= 16; k++) {
      let lit = 0;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (ditherBit(k / 16, x, y)) lit += 1;
      expect(lit).toBe(k);
    }
  });

  it("maps the ends of the range to the ends of the ramp", () => {
    expect(ditherChar(0, 0, 0)).toBe(RAMP[0]);
    expect(ditherChar(1, 0, 0)).toBe(RAMP[RAMP.length - 1]);
    expect(ditherChar(7, 2, 3)).toBe(RAMP[RAMP.length - 1]);
    expect(ditherChar(-7, 2, 3)).toBe(RAMP[0]);
  });

  it("only ever mixes two neighbouring glyphs for one brightness", () => {
    const seen = new Set<string>();
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) seen.add(ditherChar(0.5, x, y, " .#"));
    expect([...seen].sort()).toEqual(["."]);
    const between = new Set<string>();
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) between.add(ditherChar(0.25, x, y, " .#"));
    expect([...between].sort()).toEqual([" ", "."]);
  });
});

describe("noise", () => {
  it("is deterministic and stays in [0, 1)", () => {
    for (let i = 0; i < 200; i++) {
      const x = i * 0.37 - 20;
      const y = i * 0.11;
      const value = valueNoise(x, y, 9);
      expect(value).toBe(valueNoise(x, y, 9));
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      const layered = fbm(x, y, 9);
      expect(layered).toBeGreaterThanOrEqual(0);
      expect(layered).toBeLessThan(1);
    }
  });

  it("matches the cell hash on the lattice and moves smoothly between", () => {
    expect(valueNoise(4, 7, 2)).toBeCloseTo(hash2(4, 7, 2), 10);
    expect(Math.abs(valueNoise(4.5, 7.5, 2) - valueNoise(4.501, 7.5, 2))).toBeLessThan(0.01);
  });
});

describe("bonsai", () => {
  const sizes = [
    { width: 66, height: 19, pot: true },
    { width: 30, height: 12, pot: true },
    { width: 19, height: 6, pot: false },
  ];

  it("grows the same tree from the same seed", () => {
    const a = growBonsai({ width: 66, height: 19, seed: 864555 });
    const b = growBonsai({ width: 66, height: 19, seed: 864555 });
    expect(bonsaiLines(a)).toEqual(bonsaiLines(b));
    expect(a.duration).toBe(b.duration);
  });

  it("grows different trees from different seeds", () => {
    const a = bonsaiLines(growBonsai({ width: 66, height: 19, seed: 1 })).join("\n");
    const b = bonsaiLines(growBonsai({ width: 66, height: 19, seed: 2 })).join("\n");
    expect(a).not.toBe(b);
  });

  it("always produces a whole tree that stays on its canvas", () => {
    // Problems are collected and checked once: 450 trees is too many cells to expect() one by one.
    const problems: string[] = [];
    for (const size of sizes) {
      for (let seed = 1; seed <= 150; seed++) {
        const tree = growBonsai({ ...size, seed });
        const where = `seed ${seed} at ${size.width}x${size.height}`;
        const seen = new Set<string>();
        for (const cell of tree.cells) {
          const inside = cell.x >= 0 && cell.x < size.width && cell.y >= 0 && cell.y < size.height;
          if (!inside) problems.push(`${where}: cell off the canvas at ${cell.x},${cell.y}`);
          if (!/^[\x21-\x7e]$/.test(cell.ch)) problems.push(`${where}: not a printable glyph`);
          const key = `${cell.x},${cell.y}`;
          if (seen.has(key)) problems.push(`${where}: two cells at ${key}`);
          seen.add(key);
        }
        const kinds = new Set(tree.cells.map((cell) => cell.kind));
        if (!kinds.has("trunk") || !kinds.has("leaf")) problems.push(`${where}: no trunk or no leaves`);
        if (kinds.has("pot") !== size.pot) problems.push(`${where}: pot ${size.pot ? "missing" : "unexpected"}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("keeps the pot on the bottom three rows and the tree above it", () => {
    const tree = growBonsai({ width: 66, height: 19, seed: 12 });
    for (const cell of tree.cells) {
      if (cell.kind === "pot") expect(cell.y).toBeGreaterThanOrEqual(16);
      else expect(cell.y).toBeLessThan(16);
    }
    const lines = bonsaiLines(tree);
    expect(lines).toHaveLength(19);
    expect(lines.every((line) => line.length === 66)).toBe(true);
    expect(lines[16]).toMatch(/\.=+\./);
    expect(lines[18]).toMatch(/`-+'/);
  });

  it("stands a potless tree on the bottom row", () => {
    const tree = growBonsai({ width: 19, height: 6, seed: 4, pot: false });
    expect(tree.cells.some((cell) => cell.kind === "trunk" && cell.y === 5)).toBe(true);
  });

  it("flares the foot of a tree that stands in the ground", () => {
    const plain = growBonsai({ width: 57, height: 19, seed: 5, pot: false });
    const rooted = growBonsai({ width: 57, height: 19, seed: 5, pot: false, roots: true });
    const foot = (tree: typeof plain) => bonsaiLines(tree)[18].trim();
    expect(foot(plain)).toBe("/|\\");
    expect(foot(rooted)).toBe("_/|\\_");
  });

  it("reveals wood on its growth tick and fades leaves in after theirs", () => {
    const tree = growBonsai({ width: 66, height: 19, seed: 9 });
    for (const cell of tree.cells) {
      const tick = revealTick(cell);
      if (cell.kind === "leaf") {
        expect(tick).toBeGreaterThan(cell.order);
        expect(tick).toBeLessThan(cell.order + LEAF_FADE_TICKS);
      } else {
        expect(tick).toBe(cell.order);
      }
      expect(tick).toBeLessThanOrEqual(tree.duration);
    }
  });
});

describe("render", () => {
  it("escapes the characters HTML cares about", () => {
    expect(escapeHtml(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
  });

  it("joins neighbouring cells of one kind into one span", () => {
    const html = cellsToHtml(6, 2, [
      { x: 1, y: 0, ch: "&", kind: "leaf" },
      { x: 2, y: 0, ch: "@", kind: "leaf" },
      { x: 3, y: 0, ch: "|", kind: "trunk" },
      { x: 0, y: 1, ch: "<", kind: "pot" },
      { x: 9, y: 9, ch: "x", kind: "leaf" },
      { x: -1, y: 0, ch: "x", kind: "leaf" },
    ]);
    expect(html).toBe(
      ' <span class="k-leaf">&amp;@</span><span class="k-trunk">|</span>\n<span class="k-pot">&lt;</span>',
    );
  });

  it("renders a prepared grid the same way", () => {
    const grid = new Array(6);
    grid[1] = { x: 1, y: 0, ch: "|", kind: "trunk" };
    grid[5] = { x: 2, y: 1, ch: "*", kind: "leaf" };
    expect(gridToHtml(3, 2, grid)).toBe(' <span class="k-trunk">|</span>\n  <span class="k-leaf">*</span>');
  });

  it("draws bars from 0 to 100 percent and clamps outside that", () => {
    expect(asciiBar(0, 10)).toBe("[..........]");
    expect(asciiBar(100, 10)).toBe("[##########]");
    expect(asciiBar(50, 10)).toBe("[#####.....]");
    expect(asciiBar(-20, 4)).toBe("[....]");
    expect(asciiBar(140, 4)).toBe("[####]");
    expect(asciiBar(73)).toHaveLength(22);
  });

  it("marks a target the bar has not reached, and covers one it has", () => {
    expect(asciiBar(50, 10, 80)).toBe("[#####...|.]");
    expect(asciiBar(90, 10, 80)).toBe("[#########.]");
    expect(asciiBar(10, 10, 100)).toBe("[#........|]");
  });
});

describe("box", () => {
  it("builds a titled frame and escapes the title", () => {
    const html = asciiBoxHtml({ title: "a < b", body: "<p>hi</p>", className: "acode" });
    expect(html).toContain('<div class="abox acode">');
    expect(html).toContain("a &lt; b");
    expect(html).toContain('<div class="abox-body"><p>hi</p></div>');
    expect(html.match(/abox-edge/g)).toHaveLength(2);
    expect(html).toContain("+--");
  });

  it("leaves the title and the action out when there are none", () => {
    const html = asciiBoxHtml({ body: "x" });
    expect(html).toContain('<div class="abox">');
    expect(html).not.toContain("abox-title");
    expect(html).not.toContain("+--");
    expect(html).not.toContain("data-copy");
  });

  it("puts an action at the right end of the top edge", () => {
    const html = asciiBoxHtml({ body: "x", action: COPY_BUTTON });
    expect(html).toContain("data-copy");
    expect(html.indexOf("abox-fill")).toBeLessThan(html.indexOf("data-copy"));
  });
});

describe("wordmark", () => {
  it("is plain ASCII and narrow enough for a phone", () => {
    expect(wordmark.length).toBeGreaterThan(5);
    for (const line of wordmark) {
      expect(line).toMatch(PRINTABLE_ASCII);
      expect(line.length).toBeLessThanOrEqual(53);
    }
  });
});
