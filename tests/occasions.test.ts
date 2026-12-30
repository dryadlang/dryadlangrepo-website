import { describe, expect, it } from "vitest";
import type { Click } from "../src/lib/ascii/clicks";
import { DOTS_X, DOTS_Y, DotCanvas } from "../src/lib/ascii/dots";
import {
  bulbOn,
  celebrate,
  easterSunday,
  LANTERN_WIDTH,
  moodForOccasion,
  occasionFromQuery,
  occasionOn,
  OCCASION_MOODS,
  OCCASION_PHRASE,
  OCCASIONS,
  ROCKET_BURST,
  ROCKET_RISE,
  starGlyph,
  type Occasion,
} from "../src/lib/ascii/occasions";
import { compose, createScene, renderFrame, type Scene } from "../src/lib/ascii/scene";
import { MOODS, type Mood } from "../src/lib/ascii/weather";

const SIZES = [
  { cols: 112, rows: 22 },
  { cols: 49, rows: 18 },
  { cols: 24, rows: 18 },
];

const BRAILLE_ROWS = /^[\u2800-\u28ff\n]*$/;

function scene(occasion: Occasion | null, mood: Mood = "night", seed = 12, cols = 112, rows = 22): Scene {
  return createScene({ cols, rows, seed, mood, occasion });
}

/** Dots that are on in `a` and not in `b`. */
function extra(a: DotCanvas, b: DotCanvas): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  a.each((x, y) => {
    if (!b.has(x, y)) out.push({ x, y });
  });
  return out;
}

function count(made: ReturnType<typeof compose>, kind: string): number {
  return made.grid.filter((cell) => cell !== undefined && cell.kind.startsWith(kind)).length;
}

describe("the calendar", () => {
  it("finds Easter Sunday", () => {
    const known: [number, number, number][] = [
      [1818, 3, 22],
      [1943, 4, 25],
      [1961, 4, 2],
      [2000, 4, 23],
      [2008, 3, 23],
      [2011, 4, 24],
      [2019, 4, 21],
      [2024, 3, 31],
      [2025, 4, 20],
      [2026, 4, 5],
      [2027, 3, 28],
      [2028, 4, 16],
      [2038, 4, 25],
      [2285, 3, 22],
    ];
    for (const [year, month, day] of known) expect(easterSunday(year), String(year)).toEqual({ month, day });
  });

  it("always lands on a Sunday between 22 March and 25 April", () => {
    const problems: string[] = [];
    for (let year = 1900; year <= 2200; year++) {
      const { month, day } = easterSunday(year);
      if (new Date(year, month - 1, day).getDay() !== 0) problems.push(`${year}: not a Sunday`);
      const early = month === 3 && day < 22;
      const late = month === 4 && day > 25;
      if ((month !== 3 && month !== 4) || early || late) problems.push(`${year}: ${month}/${day}`);
    }
    expect(problems).toEqual([]);
  });

  it("knows which days the forest keeps", () => {
    const on = (year: number, month: number, day: number): Occasion | null => occasionOn(new Date(year, month - 1, day));
    // New Year is two days, and comes before Christmas is looked at.
    expect(on(2026, 12, 30)).toBeNull();
    expect(on(2026, 12, 31)).toBe("newyear");
    expect(on(2027, 1, 1)).toBe("newyear");
    expect(on(2027, 1, 2)).toBeNull();
    // Christmas runs from the 20th to the 26th.
    expect(on(2026, 12, 19)).toBeNull();
    expect(on(2026, 12, 20)).toBe("christmas");
    expect(on(2026, 12, 25)).toBe("christmas");
    expect(on(2026, 12, 26)).toBe("christmas");
    expect(on(2026, 12, 27)).toBeNull();
    // Halloween is the last three days of October.
    expect(on(2026, 10, 28)).toBeNull();
    expect(on(2026, 10, 29)).toBe("halloween");
    expect(on(2026, 10, 31)).toBe("halloween");
    expect(on(2026, 11, 1)).toBeNull();
    // Easter moves: Good Friday to Easter Monday. In 2026 the Sunday is 5 April.
    expect(on(2026, 4, 2)).toBeNull();
    expect(on(2026, 4, 3)).toBe("easter");
    expect(on(2026, 4, 5)).toBe("easter");
    expect(on(2026, 4, 6)).toBe("easter");
    expect(on(2026, 4, 7)).toBeNull();
    // In 2024 it straddles two months: Sunday 31 March.
    expect(on(2024, 3, 28)).toBeNull();
    expect(on(2024, 3, 29)).toBe("easter");
    expect(on(2024, 4, 1)).toBe("easter");
    expect(on(2024, 4, 2)).toBeNull();
    // An ordinary day.
    expect(on(2026, 7, 14)).toBeNull();
  });

  it("goes by the calendar day, whatever the hour", () => {
    expect(occasionOn(new Date(2026, 11, 25, 23, 59, 59))).toBe("christmas");
    expect(occasionOn(new Date(2026, 11, 31, 0, 0, 1))).toBe("newyear");
    expect(occasionOn(new Date(2026, 3, 6, 23, 59))).toBe("easter");
    expect(occasionOn(new Date(2026, 3, 7, 0, 1))).toBeNull();
  });

  it("keeps sixteen days a year and no day twice", () => {
    for (let year = 2024; year <= 2032; year++) {
      const days: Record<string, number> = {};
      for (let date = new Date(year, 0, 1); date.getFullYear() === year; date.setDate(date.getDate() + 1)) {
        const occasion = occasionOn(date);
        if (occasion) days[occasion] = (days[occasion] ?? 0) + 1;
      }
      expect(days, String(year)).toEqual({ newyear: 2, easter: 4, halloween: 3, christmas: 7 });
    }
  });

  it("reads an occasion from the link, and ignores anything else", () => {
    expect(occasionFromQuery("?event=halloween")).toBe("halloween");
    expect(occasionFromQuery("?seed=5&event=easter&mood=day")).toBe("easter");
    expect(occasionFromQuery("?seed=5&event=christmas")).toBe("christmas");
    // "none" is an answer: no occasion, whatever the day.
    expect(occasionFromQuery("?event=none")).toBeNull();
    // No answer at all.
    expect(occasionFromQuery("")).toBeUndefined();
    expect(occasionFromQuery("?seed=5")).toBeUndefined();
    expect(occasionFromQuery("?event=birthday")).toBeUndefined();
    expect(occasionFromQuery("?event=")).toBeUndefined();
    expect(occasionFromQuery("?xevent=easter")).toBeUndefined();
  });

  it("gives each occasion weather that suits it, picked by the seed", () => {
    for (const occasion of OCCASIONS) {
      expect(OCCASION_PHRASE[occasion].length).toBeGreaterThan(5);
      const allowed = OCCASION_MOODS[occasion];
      expect(allowed.length).toBeGreaterThan(0);
      for (const mood of allowed) expect(MOODS).toContain(mood);
      const seen = new Set<Mood>();
      for (let seed = 1; seed <= 200; seed++) {
        const mood = moodForOccasion(occasion, seed);
        expect(allowed).toContain(mood);
        expect(moodForOccasion(occasion, seed)).toBe(mood);
        seen.add(mood);
      }
      expect(seen.size).toBe(allowed.length);
    }
    // Fireworks want the dark.
    expect(OCCASION_MOODS.newyear).toEqual(["night"]);
  });
});

describe("an ordinary day", () => {
  it("has no occasion, no decorations and nothing in the air", () => {
    const plain = createScene({ cols: 112, rows: 22, seed: 12, mood: "night" });
    expect(plain.occasion).toBeNull();
    expect(plain.decor).toEqual({ lanterns: [], eggs: [], star: null });
    for (const time of [0, 3.3, 41]) {
      const nothing = celebrate(plain, time, [{ x: 50, y: 8, age: 1 }]);
      expect(nothing.cells).toEqual([]);
      expect(nothing.lights).toEqual([]);
      expect(nothing.dots.count()).toBe(0);
      expect(compose(plain, { time }).festive.count()).toBe(0);
    }
    expect(bulbOn(plain, plain.tree.leaves[0], 1)).toBeNull();
    // Asking for none is the same as not asking.
    expect(renderFrame(scene(null), { time: 5 })).toEqual(renderFrame(plain, { time: 5 }));
  });

  it("is not changed by an occasion: same tree, same forest, same sky", () => {
    const plain = scene(null);
    for (const occasion of OCCASIONS) {
      const dressed = scene(occasion);
      expect(dressed.occasion).toBe(occasion);
      expect(dressed.tree).toEqual(plain.tree);
      expect(dressed.scenery).toEqual(plain.scenery);
      expect(dressed.forestWood).toEqual(plain.forestWood);
      expect(dressed.stars).toEqual(plain.stars);
      expect(dressed.mood).toBe(plain.mood);
      // The same decorations each time.
      expect(scene(occasion).decor).toEqual(dressed.decor);
      // Everything the plain scene draws is drawn the same, except in the
      // cells where the occasion has put a character of its own.
      const a = compose(dressed, { time: 5 });
      const b = compose(plain, { time: 5 });
      let same = 0;
      let changed = 0;
      for (let index = 0; index < a.cover.length; index++) {
        const mine = a.grid[index]?.kind ?? "";
        if (/^(bulb|star|lantern|flame|stalk|bat|egg|hare)/.test(mine)) continue;
        const equal =
          a.grid[index]?.ch === b.grid[index]?.ch &&
          a.forest.cells[index] === b.forest.cells[index] &&
          a.wood.cells[index] === b.wood.cells[index] &&
          a.sky.cells[index] === b.sky.cells[index] &&
          a.sparks.cells[index] === b.sparks.cells[index];
        if (equal) same += 1;
        else changed += 1;
      }
      expect(changed).toBe(0);
      expect(same).toBeGreaterThan(2000);
    }
  });
});

describe("decorations on the ground", () => {
  it("stands lanterns and eggs on open ground, never on a tree, whole and apart", () => {
    const problems: string[] = [];
    const found = { lanterns: 0, eggs: 0, scenes: 0 };
    for (const { cols, rows } of SIZES) {
      for (let seed = 1; seed <= 40; seed++) {
        for (const occasion of ["halloween", "easter"] as const) {
          const made = createScene({ cols, rows, seed, mood: "night", occasion });
          const where = `${occasion} seed ${seed} at ${cols}x${rows}`;
          // Every cell a tree is in, or that something other than grass is planted in.
          const taken = new Set<number>();
          for (let index = 0; index < made.woodCells.length; index++) if (made.woodCells[index]) taken.add(index);
          for (const dot of made.tree.wood) taken.add((dot.y >> 2) * cols + (dot.x >> 1));
          for (const leaf of made.tree.leaves) taken.add(leaf.y * cols + leaf.x);
          for (const cell of made.scenery) if (cell.kind !== "grass") taken.add(cell.y * cols + cell.x);

          const mine = new Set<number>();
          const claim = (x: number, y: number, what: string): void => {
            const index = y * cols + x;
            if (x < 0 || x >= cols || y < 0 || y >= made.ground) problems.push(`${where}: ${what} off the frame at ${x},${y}`);
            if (taken.has(index)) problems.push(`${where}: ${what} on a tree at ${x},${y}`);
            if (mine.has(index)) problems.push(`${where}: two decorations at ${x},${y}`);
            mine.add(index);
          };
          for (const lantern of made.decor.lanterns) {
            for (let dx = 0; dx < LANTERN_WIDTH; dx++) claim(lantern.x + dx, made.ground - 1, "lantern");
            claim(lantern.x + 2, made.ground - 2, "stalk");
            if (lantern.face.length !== LANTERN_WIDTH - 2) problems.push(`${where}: face "${lantern.face}"`);
          }
          for (const egg of made.decor.eggs) {
            claim(egg.x, made.ground - 1, "egg");
            if (!["0", "o"].includes(egg.ch) || egg.hue < 0 || egg.hue > 2) problems.push(`${where}: egg ${JSON.stringify(egg)}`);
          }
          if (occasion === "halloween" && made.decor.eggs.length > 0) problems.push(`${where}: eggs on Halloween`);
          if (occasion === "easter" && made.decor.lanterns.length > 0) problems.push(`${where}: lanterns at Easter`);
          if (made.decor.star !== null) problems.push(`${where}: a star`);
          if (cols === 112) {
            found.scenes += 1;
            found.lanterns += made.decor.lanterns.length;
            found.eggs += made.decor.eggs.length;
          }
        }
      }
    }
    expect(problems.slice(0, 8)).toEqual([]);
    // A wide scene has room for nearly all of them: four lanterns, nine eggs.
    expect(found.lanterns).toBeGreaterThan((found.scenes / 2) * 3);
    expect(found.eggs).toBeGreaterThan((found.scenes / 2) * 8);
  });

  it("spreads them along the frame", () => {
    let spread = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const xs = scene("easter", "day", seed).decor.eggs.map((egg) => egg.x);
      if (Math.min(...xs) < 40 && Math.max(...xs) > 72) spread += 1;
    }
    expect(spread).toBeGreaterThan(25);
  });

  it("puts out fewer where there is less room, and none where there is none", () => {
    const narrow = scene("easter", "day", 5, 49, 18);
    expect(narrow.decor.eggs.length).toBeGreaterThan(0);
    expect(narrow.decor.eggs.length).toBeLessThanOrEqual(5);
    // Ground with a tree in every cell.
    const full = scene("halloween", "night", 5);
    const crowded = createScene({ cols: 8, rows: 18, seed: 5, mood: "night", occasion: "halloween" });
    expect(crowded.decor.lanterns.length).toBeLessThanOrEqual(1);
    expect(full.decor.lanterns.length).toBeGreaterThan(0);
  });
});

describe("christmas", () => {
  const dressed = scene("christmas");

  it("strings lights on some of the middle tree's leaves, in three colours, each blinking", () => {
    const kinds = new Set<string>();
    let strung = 0;
    for (const leaf of dressed.tree.leaves) {
      let lit = 0;
      let out = 0;
      for (let i = 0; i < 40; i++) {
        const bulb = bulbOn(dressed, leaf, i * 0.31);
        if (!bulb) {
          out += 1;
          continue;
        }
        lit += 1;
        kinds.add(bulb.kind);
        expect(bulb.ch).toBe("o");
        expect(bulb.power).toBeGreaterThan(0);
        expect(bulb.power).toBeLessThanOrEqual(0.5);
      }
      if (lit === 0) continue;
      strung += 1;
      // A bulb is lit more often than not, and out now and then.
      expect(lit).toBeGreaterThan(out);
      expect(out).toBeGreaterThan(0);
    }
    expect([...kinds].sort()).toEqual(["bulb-a", "bulb-b", "bulb-c"]);
    expect(strung).toBeGreaterThan(dressed.tree.leaves.length * 0.05);
    expect(strung).toBeLessThan(dressed.tree.leaves.length * 0.25);
    // The same leaf carries the same light every time.
    const leaf = dressed.tree.leaves.find((candidate) => bulbOn(dressed, candidate, 1) !== null)!;
    expect(bulbOn(dressed, leaf, 1)).toEqual(bulbOn(dressed, leaf, 1));
  });

  it("draws a lit bulb in place of its leaf, and lights the air round it", () => {
    for (const time of [0.4, 2, 7.7]) {
      const made = compose(dressed, { time });
      const bulbs = count(made, "bulb-");
      expect(bulbs).toBeGreaterThan(4);
      // Leaf or bulb, never both and never neither: a calm night hides nothing.
      expect(count(made, "leaf") + bulbs).toBe(dressed.tree.leaves.length);
      // One light for every bulb, one for the star, and the night's fireflies.
      const plain = compose(scene(null), { time });
      expect(made.lights.length).toBe(plain.lights.length + bulbs + 1);
      for (const light of made.lights) {
        expect(light.power).toBeGreaterThan(0);
        expect(light.power).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it("puts a star on top of the tree, once the top has grown", () => {
    const star = dressed.decor.star!;
    const top = dressed.tree.leaves[star];
    for (const leaf of dressed.tree.leaves) expect(leaf.y).toBeGreaterThanOrEqual(top.y);

    const grown = compose(dressed, { time: 1 });
    const cell = grown.grid[(top.y - 1) * dressed.cols + top.x];
    expect(cell?.kind).toBe("star");
    expect(["*", "+"]).toContain(cell?.ch);
    expect(count(grown, "star")).toBe(1);

    // A tree that has only just started has no top to stand it on.
    expect(count(compose(dressed, { time: 1, tick: 0 }), "star")).toBe(0);
    expect(count(compose(dressed, { time: 1, tick: dressed.tree.duration }), "star")).toBe(1);

    // It twinkles between two shapes.
    const shapes = new Set(Array.from({ length: 30 }, (_, i) => starGlyph(i * 0.17)));
    expect([...shapes].sort()).toEqual(["*", "+"]);
  });

  it("hangs lights and a star on a tree that the wind is moving, too", () => {
    const windy = scene("christmas", "wind");
    const made = compose(windy, { time: 3 });
    expect(count(made, "bulb-")).toBeGreaterThan(3);
    // In fog the star goes with the leaf it stands on.
    const foggy = scene("christmas", "fog");
    let seen = 0;
    for (let i = 0; i < 30; i++) seen += count(compose(foggy, { time: i * 2.1 }), "star");
    expect(seen).toBeGreaterThan(0);
    expect(seen).toBeLessThanOrEqual(30);
  });

  it("snows: flakes all the way down the frame, and no lower than the ground", () => {
    for (const { cols, rows } of SIZES) {
      const made = scene("christmas", "night", 12, cols, rows);
      const soil = made.ground * DOTS_Y;
      const bands = [0, 0, 0, 0];
      const snow = celebrate(made, 4).dots;
      let low = 0;
      snow.each((_x, y) => {
        if (y > soil + 1) low += 1;
        bands[Math.min(3, Math.floor((y / soil) * 4))] += 1;
      });
      expect(low).toBe(0);
      expect(snow.count()).toBeGreaterThan(cols * 2);
      for (const band of bands) expect(band).toBeGreaterThan(cols / 8);
      expect(celebrate(made, 4).dots.toText()).toBe(snow.toText());
      expect(snow.toText()).toMatch(BRAILLE_ROWS);
    }
  });

  it("falls downward, slowly", () => {
    const at = (time: number): DotCanvas => celebrate(dressed, time).dots;
    const soil = dressed.ground * DOTS_Y;
    // Shift one moment's flakes a dot down, or a dot up, and see which matches the next moment.
    let down = 0;
    let up = 0;
    for (const time of [1, 2.3, 5.9, 9.4]) {
      const before = at(time);
      const after = at(time + 0.12);
      before.each((x, y) => {
        // Only the air: what lies on the ground does not move.
        if (y > soil - 8) return;
        if (after.has(x, y + 1) && !before.has(x, y + 1)) down += 1;
        if (after.has(x, y - 1) && !before.has(x, y - 1)) up += 1;
      });
    }
    expect(down).toBeGreaterThan(up * 3);
    expect(down).toBeGreaterThan(40);
  });

  it("lies on the ground in a broken line", () => {
    const snow = celebrate(dressed, 2).dots;
    const width = dressed.cols * DOTS_X;
    let lying = 0;
    let deep = 0;
    for (let px = 0; px < width; px++) {
      if (snow.has(px, dressed.surface[px] - 1)) lying += 1;
      if (snow.has(px, dressed.surface[px] - 2)) deep += 1;
    }
    expect(lying).toBeGreaterThan(width * 0.6);
    expect(lying).toBeLessThan(width);
    expect(deep).toBeGreaterThan(width * 0.1);
    expect(deep).toBeLessThan(lying);
  });
});

describe("new year", () => {
  const dressed = scene("newyear");
  const soil = dressed.ground * DOTS_Y;
  const at = (time: number, clicks: readonly Click[] = []) => celebrate(dressed, time, clicks);

  it("puts on a show without being asked: rockets go up and burst, with dark between", () => {
    let busy = 0;
    let most = 0;
    let flashes = 0;
    let low = 0;
    const frames = 300;
    for (let i = 0; i < frames; i++) {
      const moment = at(i * 0.1);
      const dots = moment.dots.count();
      if (dots > 30) busy += 1;
      most = Math.max(most, dots);
      flashes += moment.lights.length;
      for (const light of moment.lights) {
        expect(light.power).toBeGreaterThan(0);
        expect(light.power).toBeLessThanOrEqual(0.5);
      }
      moment.dots.each((_x, y) => {
        if (y >= soil) low += 1;
      });
      // Nothing but dots: a firework is light.
      expect(moment.cells).toEqual([]);
    }
    expect(busy).toBeGreaterThan(frames * 0.6);
    expect(busy).toBeLessThanOrEqual(frames);
    expect(most).toBeGreaterThan(150);
    expect(flashes).toBeGreaterThan(20);
    expect(low).toBe(0);
    expect(at(7.7).dots.toText()).toBe(at(7.7).dots.toText());
  });

  it("sends up a rocket for a click, which bursts where the visitor pointed", () => {
    const click = { x: 60, y: 6 };
    const px = click.x * DOTS_X;
    const py = click.y * DOTS_Y;
    const mine = (time: number, age: number) => extra(at(time, [{ ...click, age }]).dots, at(time).dots);

    // Climbing: a short tail, straight above where it was fired from, still under the mark.
    const climbing = mine(20, ROCKET_RISE * 0.4);
    expect(climbing.length).toBeGreaterThan(1);
    expect(climbing.length).toBeLessThanOrEqual(5);
    for (const dot of climbing) {
      expect(Math.abs(dot.x - px)).toBeLessThanOrEqual(2);
      expect(dot.y).toBeGreaterThan(py);
      expect(dot.y).toBeLessThan(soil);
    }
    // It climbs.
    const higher = mine(20, ROCKET_RISE * 0.9);
    expect(Math.min(...higher.map((dot) => dot.y))).toBeLessThan(Math.min(...climbing.map((dot) => dot.y)));

    // Burst: a head of sparks round the mark, as wide as it is tall on screen.
    const burst = mine(20, ROCKET_RISE + 0.5);
    expect(burst.length).toBeGreaterThan(100);
    const xs = burst.map((dot) => dot.x);
    const ys = burst.map((dot) => dot.y);
    const wide = (Math.max(...xs) - Math.min(...xs)) * 1.2;
    const tall = Math.max(...ys) - Math.min(...ys);
    expect(wide).toBeGreaterThan(20);
    expect(wide / tall).toBeGreaterThan(0.6);
    expect(wide / tall).toBeLessThan(1.6);
    expect(Math.abs((Math.max(...xs) + Math.min(...xs)) / 2 - px)).toBeLessThan(6);
    expect(Math.min(...ys)).toBeLessThan(py);
    expect(Math.max(...ys)).toBeGreaterThan(py);

    // The flash lights the air there, for half a second.
    const flash = at(20, [{ ...click, age: ROCKET_RISE + 0.1 }]).lights.filter((light) => light.x === click.x && light.y === click.y);
    expect(flash).toHaveLength(1);
    expect(at(20, [{ ...click, age: ROCKET_RISE + 0.7 }]).lights.filter((light) => light.x === click.x)).toHaveLength(0);

    // Then nothing is left of it.
    expect(mine(20, ROCKET_RISE + ROCKET_BURST)).toEqual([]);
    expect(mine(20, ROCKET_RISE + ROCKET_BURST + 3)).toEqual([]);
  });

  it("lets the sparks sink and go out one by one", () => {
    const click = { x: 40, y: 7 };
    const mine = (since: number) => extra(at(31, [{ ...click, age: ROCKET_RISE + since }]).dots, at(31).dots);
    const mean = (dots: { y: number }[]): number => dots.reduce((sum, dot) => sum + dot.y, 0) / dots.length;
    const early = mine(0.5);
    const late = mine(1.3);
    const last = mine(1.6);
    expect(mean(late)).toBeGreaterThan(mean(early) + 3);
    expect(late.length).toBeLessThan(early.length);
    expect(last.length).toBeLessThan(late.length);
    expect(last.length).toBeGreaterThan(0);
    // The tails go first: by now most of what is left is single sparks.
    expect(last.length).toBeLessThan(early.length / 4);
  });

  it("bursts above the ground even when the click was on it, and stays in the frame at the edges", () => {
    for (const click of [
      { x: 30, y: 21 },
      { x: 0, y: 0 },
      { x: 111, y: 3 },
    ]) {
      for (const since of [0.2, 0.8, 1.5]) {
        const moment = at(11, [{ ...click, age: ROCKET_RISE + since }]);
        let low = 0;
        moment.dots.each((_x, y) => {
          if (y >= soil) low += 1;
        });
        expect(low).toBe(0);
        expect(extra(moment.dots, at(11).dots).length).toBeGreaterThan(0);
      }
    }
  });

  it("shows fireworks behind the trees, never through a trunk or over a leaf", () => {
    let seen = 0;
    for (let i = 0; i < 40; i++) {
      const made = compose(dressed, { time: i * 0.37, clicks: [{ x: 56, y: 8, age: ROCKET_RISE + 0.4 }] });
      seen += made.festive.count();
      let hidden = 0;
      made.festive.each((x, y) => {
        if (made.solid.has(x, y) || made.cover[(y >> 2) * dressed.cols + (x >> 1)]) hidden += 1;
      });
      expect(hidden).toBe(0);
    }
    expect(seen).toBeGreaterThan(1000);
  });
});

describe("halloween", () => {
  const dressed = scene("halloween");

  it("carves a lantern at every spot, with a stalk on top and a candle that flickers", () => {
    expect(dressed.decor.lanterns.length).toBeGreaterThan(1);
    const faces = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const moment = celebrate(dressed, i * 0.13);
      expect(moment.dots.count()).toBe(0);
      const rind = moment.cells.filter((cell) => cell.kind === "lantern");
      const face = moment.cells.filter((cell) => cell.kind === "flame" || cell.kind === "flame-low");
      const stalks = moment.cells.filter((cell) => cell.kind === "stalk");
      expect(rind).toHaveLength(dressed.decor.lanterns.length * 2);
      expect(face).toHaveLength(dressed.decor.lanterns.length * 3);
      expect(stalks).toHaveLength(dressed.decor.lanterns.length);
      expect([...rind, ...face, ...stalks].every((cell) => cell.front)).toBe(true);
      for (const cell of face) faces.add(cell.kind);
      dressed.decor.lanterns.forEach((lantern, index) => {
        const row = moment.cells.filter((cell) => cell.y === dressed.ground - 1 && cell.x >= lantern.x && cell.x < lantern.x + LANTERN_WIDTH);
        expect(row.map((cell) => cell.ch).join("")).toBe(`(${lantern.face})`);
        expect(stalks[index]).toMatchObject({ x: lantern.x + 2, y: dressed.ground - 2, ch: "," });
      });
      // Each one lights the ground round it.
      const lights = moment.lights.filter((light) => light.y === dressed.ground - 1);
      expect(lights).toHaveLength(dressed.decor.lanterns.length);
      for (const light of lights) {
        expect(light.power).toBeGreaterThan(0.15);
        expect(light.power).toBeLessThanOrEqual(0.5);
      }
    }
    expect([...faces].sort()).toEqual(["flame", "flame-low"]);
  });

  it("flies bats across the sky, wings beating, each one whole", () => {
    const wings = new Set<string>();
    const columns = new Set<number>();
    let seen = 0;
    for (let i = 0; i < 200; i++) {
      const bats = celebrate(dressed, i * 0.19).cells.filter((cell) => cell.kind === "bat");
      // Four of them, three cells each, less whatever is past the edge of the frame.
      expect(bats.length).toBeLessThanOrEqual(12);
      const groups = new Map<number, typeof bats>();
      for (const cell of bats) groups.set(cell.group!, [...(groups.get(cell.group!) ?? []), cell]);
      for (const cells of groups.values()) {
        seen += 1;
        // Three in a row, on one line, behind the whole forest.
        expect(cells.map((cell) => cell.x - cells[0].x)).toEqual([0, 1, 2].slice(0, cells.length));
        expect(new Set(cells.map((cell) => cell.y)).size).toBe(1);
        expect(cells.every((cell) => !cell.front && cell.behind === "forest")).toBe(true);
        expect(cells[0].y).toBeLessThan(dressed.ground * 0.75);
        if (cells.length === 3) wings.add(cells.map((cell) => cell.ch).join(""));
        columns.add(Math.floor(cells[0].x / 28));
      }
    }
    expect(seen).toBeGreaterThan(400);
    expect([...wings].sort()).toEqual(["-v-", "^v^"]);
    // They cover the whole width over time.
    expect(columns.size).toBe(4);
    // Two on a narrow scene.
    const narrow = scene("halloween", "night", 12, 49, 18);
    const few = celebrate(narrow, 3).cells.filter((cell) => cell.kind === "bat");
    expect(few.length).toBeLessThanOrEqual(6);
  });

  it("hides a bat behind the trees whole, and shows it whole in the gaps", () => {
    let shown = 0;
    let hidden = 0;
    for (let i = 0; i < 200; i++) {
      const time = i * 0.19;
      const made = compose(dressed, { time });
      const flying = celebrate(dressed, time).cells.filter((cell) => cell.kind === "bat" && cell.ch === "v");
      for (const body of flying) {
        const index = body.y * dressed.cols + body.x;
        if (made.grid[index]?.kind !== "bat") {
          hidden += 1;
          continue;
        }
        shown += 1;
        // Its wings are there too, unless the edge of the frame has them.
        if (body.x > 0) expect(made.grid[index - 1]?.kind).toBe("bat");
        if (body.x < dressed.cols - 1) expect(made.grid[index + 1]?.kind).toBe("bat");
      }
      // A wing is never left over on its own.
      made.grid.forEach((cell, index) => {
        if (cell?.kind !== "bat" || cell.ch === "v") return;
        // At the very edge of the frame the rest of the bat is outside it.
        if (cell.x === 0 || cell.x === dressed.cols - 1) return;
        const left = made.grid[index - 1];
        const right = made.grid[index + 1];
        if (left?.kind !== "bat" && right?.kind !== "bat") throw new Error(`a lone wing at ${cell.x},${cell.y}`);
      });
    }
    expect(shown).toBeGreaterThan(50);
    expect(hidden).toBeGreaterThan(50);
  });

  it("shows the lanterns in the scene, lit", () => {
    const made = compose(dressed, { time: 2 });
    expect(count(made, "lantern")).toBe(dressed.decor.lanterns.length * 2);
    expect(count(made, "flame")).toBe(dressed.decor.lanterns.length * 3);
    expect(count(made, "stalk")).toBe(dressed.decor.lanterns.length);
    const plain = compose(scene(null), { time: 2 });
    expect(made.lights.length).toBe(plain.lights.length + dressed.decor.lanterns.length);
  });
});

describe("easter", () => {
  const dressed = scene("easter", "day");

  it("hides painted eggs in the grass", () => {
    const moment = celebrate(dressed, 3);
    const eggs = moment.cells.filter((cell) => cell.kind.startsWith("egg-"));
    expect(eggs).toHaveLength(dressed.decor.eggs.length);
    expect(eggs.length).toBeGreaterThan(5);
    expect(eggs.every((cell) => cell.y === dressed.ground - 1 && cell.front)).toBe(true);
    const paints = new Set<string>();
    for (let seed = 1; seed <= 10; seed++) {
      for (const cell of celebrate(scene("easter", "day", seed), 0).cells) if (cell.kind.startsWith("egg-")) paints.add(cell.kind);
    }
    expect([...paints].sort()).toEqual(["egg-a", "egg-b", "egg-c"]);
    expect(moment.dots.count()).toBe(0);
    expect(moment.lights).toEqual([]);
  });

  it("sends a hare across in hops, then keeps it away for a while", () => {
    const lefts: number[] = [];
    let away = 0;
    let inTheAir = 0;
    let faces = "";
    const step = 0.05;
    for (let i = 0; i < 1400; i++) {
      const cells = celebrate(dressed, i * step).cells.filter((cell) => cell.kind === "hare");
      if (cells.length === 0) {
        away += 1;
        continue;
      }
      // Ears over a face, on two rows, one above the other.
      const rows = [...new Set(cells.map((cell) => cell.y))].sort((a, b) => a - b);
      expect(rows).toHaveLength(2);
      expect(rows[1] - rows[0]).toBe(1);
      expect(rows[1]).toBeLessThanOrEqual(dressed.ground - 1);
      expect(rows[1]).toBeGreaterThanOrEqual(dressed.ground - 3);
      if (rows[1] < dressed.ground - 1) inTheAir += 1;
      expect(cells.every((cell) => !cell.front && cell.behind === "tree" && cell.group === cells[0].group)).toBe(true);
      if (cells.length === 10) {
        lefts.push(Math.min(...cells.map((cell) => cell.x)));
        const face = cells.filter((cell) => cell.y === rows[1]).map((cell) => cell.ch).join("");
        const ears = cells.filter((cell) => cell.y === rows[0]).map((cell) => cell.ch).join("");
        expect(ears).toBe("(\\_/)");
        if (!faces.includes(face)) faces += face;
      }
    }
    expect(away).toBeGreaterThan(100);
    expect(inTheAir).toBeGreaterThan(100);
    expect(lefts.length).toBeGreaterThan(400);
    // Now and then it blinks.
    expect(faces).toContain("(o.o)");
    expect(faces).toContain("(-.-)");
    // It never turns back: each crossing goes one way, a few columns at a time.
    let turns = 0;
    let direction = 0;
    for (let i = 1; i < lefts.length; i++) {
      const moved = lefts[i] - lefts[i - 1];
      if (Math.abs(moved) > 6) {
        direction = 0;
        continue;
      }
      if (moved === 0) continue;
      if (direction !== 0 && Math.sign(moved) !== direction) turns += 1;
      direction = Math.sign(moved);
    }
    expect(turns).toBe(0);
    expect(Math.max(...lefts) - Math.min(...lefts)).toBeGreaterThan(dressed.cols * 0.8);
  });

  it("runs the hare behind the middle tree and in front of everything else", () => {
    let shown = 0;
    let behindTree = 0;
    const leaves = new Set(dressed.tree.leaves.map((leaf) => leaf.y * dressed.cols + leaf.x));
    for (let i = 0; i < 700; i++) {
      const time = i * 0.1;
      const cells = celebrate(dressed, time).cells.filter((cell) => cell.kind === "hare");
      if (cells.length === 0) continue;
      const made = compose(dressed, { time });
      const drawn = cells.filter((cell) => made.grid[cell.y * dressed.cols + cell.x]?.kind === "hare").length;
      const treeInFront = cells.some((cell) => {
        const index = cell.y * dressed.cols + cell.x;
        return leaves.has(index) || dressed.tree.trunkCells[index] === 1;
      });
      if (treeInFront) {
        behindTree += 1;
        expect(drawn).toBe(0);
      } else if (drawn === cells.length) shown += 1;
      // A fairy may pass in front of it; a trunk of the forest never hides it.
      else expect(cells.length - drawn).toBeLessThanOrEqual(3);
    }
    expect(shown).toBeGreaterThan(100);
    expect(behindTree).toBeGreaterThan(3);
  });
});

describe("an occasion in a frame", () => {
  it("draws every occasion in every weather, each layer in its place", () => {
    const problems: string[] = [];
    for (const occasion of OCCASIONS) {
      for (const mood of MOODS) {
        const made = scene(occasion, mood, 31);
        for (const time of [0.6, 3.1, 8.8]) {
          const where = `${occasion} ${mood} t=${time}`;
          const clicks = [{ x: 50, y: 7, age: 1 }];
          const composed = compose(made, { time, clicks });
          for (let index = 0; index < composed.grid.length; index++) {
            const cell = composed.grid[index];
            if (Boolean(cell) !== (composed.cover[index] === 1)) problems.push(`${where}: cover and grid disagree at ${index}`);
            if (!cell) continue;
            if (!/^[\x21-\x7e]$/.test(cell.ch)) problems.push(`${where}: ${cell.kind} is not a printable glyph`);
            for (const layer of ["forest", "wood", "sky", "sparks", "festive"] as const) {
              if (composed[layer].cells[index] !== 0) problems.push(`${where}: ${layer} draws under the ${cell.kind}`);
            }
          }
          for (const light of composed.lights) {
            if (!(light.power > 0 && light.power <= 0.5)) problems.push(`${where}: light power ${light.power}`);
          }
          const frame = renderFrame(made, { time, clicks, pointer: { x: 20, y: 5 } });
          if (!BRAILLE_ROWS.test(frame.festive)) problems.push(`${where}: festive layer is not Braille`);
          if (frame.festive.split("\n").length !== made.rows) problems.push(`${where}: festive layer has the wrong height`);
          if (JSON.stringify(renderFrame(made, { time, clicks, pointer: { x: 20, y: 5 } })) !== JSON.stringify(frame)) {
            problems.push(`${where}: not the same twice`);
          }
        }
      }
    }
    expect(problems.slice(0, 8)).toEqual([]);
  });

  it("marks what it draws, so the page can colour it", () => {
    const glyphs = (occasion: Occasion, mood: Mood, time: number): string => renderFrame(scene(occasion, mood), { time }).glyphs;
    const dots = (text: string): number => text.replace(/[\u2800\n]/g, "").length;
    const christmas = glyphs("christmas", "night", 2);
    expect(christmas).toContain('class="k-star"');
    expect(christmas).toMatch(/class="k-bulb-[abc]"/);
    const halloween = glyphs("halloween", "night", 2);
    expect(halloween).toContain('class="k-lantern"');
    expect(halloween).toMatch(/class="k-flame(-low)?"/);
    expect(halloween).toContain('class="k-stalk"');
    expect(glyphs("easter", "day", 2)).toMatch(/class="k-egg-[abc]"/);
    let hare = false;
    let bat = false;
    for (let i = 0; i < 40; i++) {
      if (glyphs("easter", "day", i * 0.9).includes('class="k-hare"')) hare = true;
      if (glyphs("halloween", "night", i * 0.9).includes('class="k-bat"')) bat = true;
    }
    expect(hare).toBe(true);
    expect(bat).toBe(true);
    // Snow and fireworks are in the layer of their own, and only there.
    expect(dots(renderFrame(scene("christmas"), { time: 2 }).festive)).toBeGreaterThan(100);
    // A burst well to one side of the middle tree, where there is sky to see it against.
    expect(dots(renderFrame(scene("newyear"), { time: 2, clicks: [{ x: 28, y: 6, age: ROCKET_RISE + 0.4 }] }).festive)).toBeGreaterThan(20);
    expect(dots(renderFrame(scene("halloween"), { time: 2 }).festive)).toBe(0);
    expect(dots(renderFrame(scene("easter", "day"), { time: 2 }).festive)).toBe(0);
  });

  it("leaves the weather's own creatures in front of the decorations", () => {
    // Frogs hop about in the rain, lanterns or no lanterns: none of them goes missing.
    const rainy = scene("halloween", "rain");
    const plain = scene(null, "rain");
    for (const time of [1, 4.4, 9]) {
      expect(count(compose(rainy, { time }), "frog")).toBe(count(compose(plain, { time }), "frog"));
    }
  });
});
