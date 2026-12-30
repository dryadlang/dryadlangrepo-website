import { describe, expect, it } from "vitest";
import { FAR_STROKES, farTrunks, growForest } from "../src/lib/ascii/forest";
import {
  compose,
  createScene,
  fieldGlyph,
  fieldIntensity,
  glowOf,
  renderField,
  renderFrame,
  RIPPLE_LIFE,
} from "../src/lib/ascii/scene";
import {
  fogDensity,
  gustStrength,
  leanGrass,
  moodFromQuery,
  moodFromSeed,
  MOOD_PHRASE,
  MOODS,
  nextMood,
  swayOffset,
  weatherAt,
  type Mood,
  type WeatherContext,
} from "../src/lib/ascii/weather";

const SIZES = [
  { cols: 112, rows: 22 },
  { cols: 49, rows: 18 },
  { cols: 24, rows: 18 },
];

function context(mood: Mood, cols = 112, rows = 22): WeatherContext {
  return { cols, rows, ground: rows - 2, seed: 9, mood, canopy: { x: cols / 2, y: 7, rx: 20, ry: 4 }, trunkX: Math.round(cols / 2) };
}

describe("moods", () => {
  it("picks one weather per seed, and every weather for some seed", () => {
    const seen = new Set<Mood>();
    for (let seed = 1; seed <= 200; seed++) {
      const mood = moodFromSeed(seed);
      expect(MOODS).toContain(mood);
      expect(moodFromSeed(seed)).toBe(mood);
      seen.add(mood);
    }
    expect(seen.size).toBe(MOODS.length);
  });

  it("reads a mood from the query string and ignores anything else", () => {
    expect(moodFromQuery("?mood=rain")).toBe("rain");
    expect(moodFromQuery("?seed=12&mood=night")).toBe("night");
    expect(moodFromQuery("?mood=fog&seed=12")).toBe("fog");
    expect(moodFromQuery("?mood=snow")).toBeNull();
    expect(moodFromQuery("?mood=")).toBeNull();
    expect(moodFromQuery("?xmood=rain")).toBeNull();
    expect(moodFromQuery("")).toBeNull();
  });

  it("cycles through all five and comes back", () => {
    let mood: Mood = "day";
    const order: Mood[] = [];
    for (let i = 0; i < MOODS.length; i++) {
      order.push(mood);
      mood = nextMood(mood);
    }
    expect(new Set(order).size).toBe(MOODS.length);
    expect(mood).toBe("day");
  });

  it("has a phrase for each", () => {
    for (const mood of MOODS) expect(MOOD_PHRASE[mood].length).toBeGreaterThan(3);
  });
});

describe("wind and fog", () => {
  it("keeps gusts between a lull and a peak", () => {
    let low = 1;
    let high = 0;
    for (let i = 0; i < 400; i++) {
      const value = gustStrength(i * 3.1, i * 0.17);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    expect(low).toBeLessThan(0.15);
    expect(high).toBeGreaterThan(0.85);
  });

  it("pushes leaves a whole number of columns, further the higher they are", () => {
    let top = 0;
    let bottom = 0;
    for (let i = 0; i < 300; i++) {
      const time = i * 0.11;
      const high = swayOffset(40, 1, time, 20);
      const low = swayOffset(40, 19, time, 20);
      for (const offset of [high, low]) {
        expect(Number.isInteger(offset)).toBe(true);
        expect(offset).toBeGreaterThanOrEqual(-1);
        expect(offset).toBeLessThanOrEqual(3);
      }
      top += high;
      bottom += low;
    }
    expect(top).toBeGreaterThan(bottom);
  });

  it("leans grass over as the gust builds", () => {
    expect(leanGrass('"', 0.1)).toBe('"');
    expect(leanGrass('"', 0.5)).toBe(",");
    expect(leanGrass('"', 0.9)).toBe("/");
  });

  it("makes fog that drifts, stays in range and lies low", () => {
    let high = 0;
    let low = 0;
    for (let x = 0; x < 300; x++) {
      const up = fogDensity(5, x, 2, 0, 22);
      const down = fogDensity(5, x, 19, 0, 22);
      for (const value of [up, down]) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
      high += up;
      low += down;
    }
    expect(low).toBeGreaterThan(high);
    expect(fogDensity(5, 40, 10, 0, 22)).not.toBe(fogDensity(5, 40, 10, 30, 22));
  });
});

describe("weather", () => {
  it("draws the same moment the same way, and nothing outside the frame", () => {
    const problems: string[] = [];
    for (const mood of MOODS) {
      for (const { cols, rows } of SIZES) {
        const ctx = context(mood, cols, rows);
        for (let i = 0; i < 40; i++) {
          const time = i * 0.37;
          const where = `${mood} ${cols}x${rows} t=${time}`;
          const weather = weatherAt(ctx, time);
          if (JSON.stringify(weatherAt(ctx, time)) !== JSON.stringify(weather)) problems.push(`${where}: not repeatable`);
          for (const cell of weather.cells) {
            if (cell.x < 0 || cell.x >= cols || cell.y < 0 || cell.y >= rows) problems.push(`${where}: ${cell.kind} off the frame`);
            if (!/^[\x21-\x7e]$/.test(cell.ch)) problems.push(`${where}: ${cell.kind} is not a printable glyph`);
          }
          for (const light of weather.lights) {
            if (!(light.power > 0 && light.power <= 0.5)) problems.push(`${where}: light power ${light.power}`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("sends fairies round the tree by day: five on a wide scene, three on a narrow one", () => {
    const wide = weatherAt(context("day"), 4);
    const bodies = wide.cells.filter((cell) => cell.kind === "fairy" && cell.ch === "i");
    expect(bodies).toHaveLength(5);
    expect(wide.cells.filter((cell) => cell.kind === "fairy")).toHaveLength(15);
    expect(wide.cells.some((cell) => cell.kind === "dust")).toBe(true);
    // Only the fairies on the near side of the tree light the air.
    expect(wide.lights).toHaveLength(bodies.filter((cell) => cell.front).length);
    // Their dust is laid down before any of them, so it never covers a wing.
    const firstBody = wide.cells.findIndex((cell) => cell.kind === "fairy");
    expect(wide.cells.slice(firstBody).every((cell) => cell.kind === "fairy")).toBe(true);

    const narrow = weatherAt(context("day", 49, 18), 4);
    expect(narrow.cells.filter((cell) => cell.ch === "i")).toHaveLength(3);
  });

  it("moves the fairies and flaps their wings", () => {
    const ctx = context("day");
    const at = (time: number) => weatherAt(ctx, time).cells.filter((cell) => cell.kind === "fairy");
    expect(at(1)).not.toEqual(at(2.5));
    const wings = new Set<string>();
    const sides = new Set<boolean>();
    for (let i = 0; i < 60; i++) {
      for (const cell of at(i * 0.21)) {
        if (cell.ch !== "i") wings.add(cell.ch);
        sides.add(cell.front);
      }
    }
    expect([...wings].sort()).toEqual(["<", ">", "{", "}"]);
    expect(sides.size).toBe(2);
  });

  it("scatters fireflies across the whole night, each on its own blink", () => {
    const ctx = context("night");
    const columns = new Set<number>();
    const counts = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const weather = weatherAt(ctx, i * 0.6);
      const lit = weather.cells.filter((cell) => cell.kind === "firefly" || cell.kind === "glow");
      expect(lit).toHaveLength(weather.cells.length);
      expect(lit.every((cell) => cell.front)).toBe(true);
      expect(weather.lights.length).toBeGreaterThanOrEqual(lit.length);
      counts.add(lit.length);
      for (const cell of lit) columns.add(Math.floor(cell.x / 28));
    }
    // Left to right, all four quarters of the scene get some.
    expect(columns.size).toBe(4);
    // They do not blink in step.
    expect(counts.size).toBeGreaterThan(3);
  });

  it("rains behind the trees and puts frogs on the ground in front", () => {
    const ctx = context("rain");
    const frogCount = Math.max(2, Math.round(ctx.cols / 14));
    const poses = new Set<string>();
    for (let i = 0; i < 120; i++) {
      const weather = weatherAt(ctx, i * 0.19);
      const drops = weather.cells.filter((cell) => cell.kind === "drop" || cell.kind === "splash");
      const frogs = weather.cells.filter((cell) => cell.kind === "frog");
      expect(drops.length + frogs.length).toBe(weather.cells.length);
      expect(drops.length).toBeGreaterThan(60);
      expect(drops.every((cell) => !cell.front && cell.y < ctx.ground)).toBe(true);
      expect(weather.cells.filter((cell) => cell.kind === "splash").every((cell) => cell.y === ctx.ground - 1)).toBe(true);

      // Every frog is whole: four cells of eyes over four of body.
      expect(frogs).toHaveLength(frogCount * 8);
      expect(frogs.every((cell) => cell.front)).toBe(true);
      // Never deeper than the soil line, never more than a hop above it.
      for (const cell of frogs) {
        expect(cell.y).toBeLessThan(ctx.ground);
        expect(cell.y).toBeGreaterThanOrEqual(ctx.ground - 5);
      }
      // No two frogs on the same spot.
      expect(new Set(frogs.map((cell) => `${cell.x},${cell.y}`)).size).toBe(frogs.length);
      for (const cell of frogs) if (cell.ch === "(" || cell.ch === "/") poses.add(cell.ch);
      for (const cell of frogs) if (cell.ch === "o" || cell.ch === "-") poses.add(cell.ch);
    }
    // Over time they sit, croak and hop.
    expect([...poses].sort()).toEqual(["(", "-", "/", "o"]);
    expect(weatherAt(ctx, 1).lights).toHaveLength(0);
  });

  it("keeps frogs off the roots of the middle tree", () => {
    for (const { cols, rows } of SIZES.slice(0, 2)) {
      const ctx = context("rain", cols, rows);
      for (let i = 0; i < 80; i++) {
        const sitting = weatherAt(ctx, i * 0.23).cells.filter((cell) => cell.kind === "frog" && cell.y === ctx.ground - 1);
        for (const cell of sitting) expect(Math.abs(cell.x - ctx.trunkX)).toBeGreaterThan(1);
      }
    }
  });

  it("blows loose leaves across a windy day, left to right", () => {
    const ctx = context("wind");
    const now = weatherAt(ctx, 2);
    expect(now.cells.length).toBeGreaterThan(10);
    // Loose leaves pass behind the trees.
    expect(now.cells.every((cell) => cell.kind === "gust" && !cell.front)).toBe(true);
    expect(now.lights).toHaveLength(0);
    // A moment later most of them are further right; a few have wrapped round.
    const later = weatherAt(ctx, 2.1);
    const mean = (cells: typeof now.cells) => cells.reduce((sum, cell) => sum + cell.x, 0) / cells.length;
    expect(mean(later.cells)).toBeGreaterThan(mean(now.cells) - 4);
    expect(later.cells).not.toEqual(now.cells);
  });

  it("puts nothing in the air when it is only foggy", () => {
    expect(weatherAt(context("fog"), 3)).toEqual({ cells: [], lights: [] });
  });
});

describe("forest", () => {
  const options = { cols: 112, rows: 22, ground: 20, seed: 12, clearing: { left: 40, right: 72 } };

  it("grows the same forest from the same seed, and another from another", () => {
    expect(growForest(options)).toEqual(growForest(options));
    expect(growForest({ ...options, seed: 13 })).not.toEqual(growForest(options));
  });

  it("stays above the soil and inside the frame, at every size", () => {
    const problems: string[] = [];
    for (const { cols, rows } of SIZES) {
      for (let seed = 1; seed <= 60; seed++) {
        const ground = rows - 2;
        const where = `seed ${seed} at ${cols}x${rows}`;
        const cells = growForest({ cols, rows, ground, seed, clearing: { left: Math.round(cols * 0.36), right: Math.round(cols * 0.64) } });
        if (cells.length <= 20) problems.push(`${where}: only ${cells.length} cells`);
        for (const cell of cells) {
          if (cell.x < 0 || cell.x >= cols || cell.y < 0 || cell.y >= ground) problems.push(`${where}: ${cell.kind} off the plot`);
          if (!/^[\x21-\x7e]$/.test(cell.ch)) problems.push(`${where}: ${cell.kind} is not a printable glyph`);
          // Only leaves, needles and grass move in the wind.
          if (cell.sways && cell.kind !== "bush" && cell.kind !== "grass") problems.push(`${where}: ${cell.kind} sways`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("has trunks, foliage, grass and toadstools", () => {
    const kinds = new Set(growForest(options).map((cell) => cell.kind));
    expect([...kinds].sort()).toEqual(["bush", "grass", "shroom", "wood"]);
  });

  it("grows trunks that lean and bend instead of standing plumb", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const wood = growForest({ ...options, seed }).filter((cell) => cell.kind === "wood" && cell.y < options.ground - 2);
      const slanted = wood.filter((cell) => cell.ch === "/" || cell.ch === "\\").length;
      // Not one seed in thirty gives a forest of nothing but vertical strokes.
      expect(slanted).toBeGreaterThan(3);
    }
  });

  it("keeps the canopy thin over the clearing and deep at the sides", () => {
    const cells = growForest(options).filter((cell) => cell.kind === "bush" && cell.y < 4);
    const middle = cells.filter((cell) => cell.x > 48 && cell.x < 64).length;
    const side = cells.filter((cell) => cell.x < 16).length;
    expect(side).toBeGreaterThan(middle * 3);
  });

  it("marks far trunks cell by cell, and they wander too", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const strokes = farTrunks(112, 20, seed);
      expect(strokes).toHaveLength(112 * 20);
      expect(farTrunks(112, 20, seed)).toEqual(strokes);
      let marked = 0;
      let slanted = 0;
      for (const code of strokes) {
        expect(code).toBeLessThan(FAR_STROKES.length);
        if (code > 0) marked += 1;
        if (code === 2 || code === 3) slanted += 1;
      }
      expect(marked).toBeGreaterThan(100);
      expect(slanted).toBeGreaterThan(5);
      // A trunk is not in the same column at the top as at the bottom.
      const columns = (y: number) => [...strokes.slice(y * 112, (y + 1) * 112)].map((code, x) => (code ? x : -1)).filter((x) => x >= 0);
      expect(columns(0)).not.toEqual(columns(19));
    }
  });
});

describe("scene", () => {
  it("takes its weather from the seed unless told otherwise", () => {
    expect(createScene({ cols: 112, rows: 22, seed: 12 }).mood).toBe(moodFromSeed(12));
    expect(createScene({ cols: 112, rows: 22, seed: 12, mood: "fog" }).mood).toBe("fog");
  });

  it("stands the tree in the middle, with the forest cut back from it", () => {
    for (const { cols, rows } of SIZES) {
      for (let seed = 1; seed <= 25; seed++) {
        const scene = createScene({ cols, rows, seed, mood: "day" });
        expect(scene.treeX).toBeGreaterThanOrEqual(0);
        expect(scene.treeX + scene.tree.width).toBeLessThanOrEqual(cols);
        expect(scene.treeY + scene.tree.height).toBe(scene.ground);
        expect(scene.trunkX).toBeGreaterThan(cols * 0.25);
        expect(scene.trunkX).toBeLessThan(cols * 0.75);
        expect(scene.canopy.x).toBeGreaterThan(0);
        expect(scene.canopy.x).toBeLessThan(cols);
        expect(scene.canopy.y).toBeLessThan(scene.ground);
        expect(scene.canopy.rx).toBeGreaterThanOrEqual(4);
        expect(scene.canopy.ry).toBeGreaterThanOrEqual(2);

        // No trunk, leaf or blade of the forest touches the tree or the column beside it.
        const tree = new Set<string>();
        for (const cell of scene.tree.cells) {
          for (let dx = -1; dx <= 1; dx++) tree.add(`${cell.x + scene.treeX + dx},${cell.y + scene.treeY}`);
        }
        for (const cell of scene.scenery) expect(tree.has(`${cell.x},${cell.y}`)).toBe(false);
      }
    }
  });

  it("hangs a moon only at night, where the least of it is hidden", () => {
    for (const mood of MOODS) {
      const scene = createScene({ cols: 112, rows: 22, seed: 12, mood });
      if (mood !== "night") {
        expect(scene.moon).toHaveLength(0);
        continue;
      }
      expect(scene.moon.length).toBeGreaterThan(30);
      const taken = new Set(scene.scenery.map((cell) => `${cell.x},${cell.y}`));
      let hidden = 0;
      for (const cell of scene.moon) {
        expect(cell.kind).toBe("moon");
        expect(cell.x).toBeGreaterThanOrEqual(0);
        expect(cell.x).toBeLessThan(112);
        expect(cell.y).toBeGreaterThanOrEqual(0);
        expect(cell.y).toBeLessThan(scene.ground);
        if (taken.has(`${cell.x},${cell.y}`)) hidden += 1;
      }
      expect(hidden).toBeLessThan(scene.moon.length / 2);
    }
    expect(createScene({ cols: 24, rows: 18, seed: 3, mood: "night" }).moon.length).toBeGreaterThan(10);
  });

  it("keeps every brightness in [0, 1] in every weather, with every light on", () => {
    for (const mood of MOODS) {
      const scene = createScene({ cols: 112, rows: 22, seed: 12, mood });
      const input = {
        time: 3.2,
        pointer: { x: 40, y: 8 },
        ripples: [{ x: 60, y: 10, age: 0.4 }],
        glow: glowOf(scene, [{ x: 30, y: 6, power: 0.5 }]),
      };
      for (let y = 0; y < scene.rows; y++) {
        for (let x = 0; x < scene.cols; x++) {
          const value = fieldIntensity(scene, x, y, input);
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("gives each weather its own air", () => {
    const total = (mood: Mood, time: number): number => {
      const scene = createScene({ cols: 112, rows: 22, seed: 12, mood });
      let sum = 0;
      for (let y = 0; y < scene.ground; y++) for (let x = 0; x < scene.cols; x++) sum += fieldIntensity(scene, x, y, { time });
      return sum;
    };
    // Fog fills the air and night empties it.
    expect(total("fog", 1)).toBeGreaterThan(total("day", 1));
    expect(total("day", 1)).toBeGreaterThan(total("night", 1));
    // Rain, wind and fog move; the scene is not a still.
    for (const mood of ["rain", "wind", "fog", "night"] as const) expect(total(mood, 1)).not.toBe(total(mood, 2));
    // The soil is darker at night.
    const day = createScene({ cols: 112, rows: 22, seed: 12, mood: "day" });
    const night = createScene({ cols: 112, rows: 22, seed: 12, mood: "night" });
    expect(fieldIntensity(night, 10, 21, { time: 0 })).toBeLessThan(fieldIntensity(day, 10, 21, { time: 0 }));
  });

  const scene = createScene({ cols: 112, rows: 22, seed: 12, mood: "rain" });

  it("brightens the cells under the pointer", () => {
    const dark = fieldIntensity(scene, 70, 2, { time: 0 });
    const lit = fieldIntensity(scene, 70, 2, { time: 0, pointer: { x: 70, y: 2 } });
    expect(lit).toBeGreaterThan(dark + 0.4);
    const far = fieldIntensity(scene, 70, 2, { time: 0, pointer: { x: 5, y: 20 } });
    expect(far).toBeCloseTo(dark, 5);
  });

  it("brightens a ring around a click, then lets it go", () => {
    const at = { x: 79, y: 2 };
    const still = fieldIntensity(scene, at.x, at.y, { time: 0 });
    // 0.5s in, the ring has travelled 4.5 rows, which is 9 columns.
    const ring = fieldIntensity(scene, at.x, at.y, { time: 0, ripples: [{ x: 70, y: 2, age: 0.5 }] });
    expect(ring).toBeGreaterThan(still + 0.2);
    const gone = fieldIntensity(scene, at.x, at.y, { time: 0, ripples: [{ x: 70, y: 2, age: RIPPLE_LIFE + 0.1 }] });
    expect(gone).toBe(still);
  });

  it("splats each light over the few cells it reaches, and clips at the edges", () => {
    const glow = glowOf(scene, [
      { x: 50, y: 10, power: 0.4 },
      { x: 0, y: 0, power: 0.3 },
      { x: 111, y: 21, power: 0.3 },
    ]);
    expect(glow).toHaveLength(112 * 22);
    expect(glow[10 * 112 + 50]).toBeCloseTo(0.4, 5);
    expect(glow[10 * 112 + 52]).toBeLessThan(0.4);
    expect(glow[10 * 112 + 52]).toBeGreaterThan(0.1);
    expect(glow[10 * 112 + 80]).toBe(0);
    expect(glow[0]).toBeCloseTo(0.3, 5);
    expect(glow[21 * 112 + 111]).toBeCloseTo(0.3, 5);
    expect(fieldIntensity(scene, 50, 10, { time: 0, glow })).toBeGreaterThan(fieldIntensity(scene, 50, 10, { time: 0 }) + 0.3);
  });

  it("draws far trunks as faint strokes, until something bright stands in front", () => {
    const clear = createScene({ cols: 112, rows: 22, seed: 12, mood: "night" });
    let strokes = 0;
    let checked = 0;
    for (let y = 8; y < clear.ground; y++) {
      for (let x = 0; x < clear.cols; x++) {
        if (clear.farTrunks[y * clear.cols + x] === 0) continue;
        checked += 1;
        const glyph = fieldGlyph(clear, x, y, { time: 0 });
        if (["|", "/", "\\", ":"].includes(glyph)) strokes += 1;
        // Under the pointer's light the trunk gives way to the light.
        const lit = fieldGlyph(clear, x, y, { time: 0, pointer: { x, y } });
        expect("*#%@").toContain(lit);
      }
    }
    expect(checked).toBeGreaterThan(50);
    expect(strokes).toBe(checked);
    // The soil has no trunks in it.
    expect(" .:;+*#%@").toContain(fieldGlyph(clear, 5, 21, { time: 0 }));
  });

  it("renders a frame of the right size, the same each time for one moment", () => {
    const frame = renderField(scene, { time: 1 });
    const lines = frame.split("\n");
    expect(lines).toHaveLength(scene.rows);
    expect(lines.every((line) => line.length === scene.cols)).toBe(true);
    expect(frame).toMatch(/^[\x20-\x7e\n]*$/);
    expect(renderField(scene, { time: 1 })).toBe(frame);
    expect(renderField(scene, { time: 9 })).not.toBe(frame);
  });

  it("grows the tree in: more of it at every tick, all of it when no tick is given", () => {
    const calm = createScene({ cols: 112, rows: 22, seed: 12, mood: "fog" });
    const drawn = (tick?: number): number =>
      compose({ ...calm, mood: "night", moon: [] }, { time: 0, tick }).grid.filter(
        (cell) => cell && ["trunk", "branch", "leaf"].includes(cell.kind),
      ).length;
    expect(drawn(0)).toBeLessThan(drawn(calm.tree.duration / 2));
    expect(drawn(calm.tree.duration / 2)).toBeLessThan(drawn(calm.tree.duration));
    expect(drawn()).toBe(drawn(calm.tree.duration));
    expect(drawn()).toBe(calm.tree.cells.length);
  });

  it("covers what it draws, so the landscape stays out from under it", () => {
    for (const mood of MOODS) {
      const built = createScene({ cols: 112, rows: 22, seed: 12, mood });
      const { grid, cover } = compose(built, { time: 2.3 });
      let cells = 0;
      for (let index = 0; index < grid.length; index++) {
        const cell = grid[index];
        if (!cell) continue;
        cells += 1;
        expect(cell.y * built.cols + cell.x).toBe(index);
        expect(cover[index]).toBe(1);
      }
      expect(cells).toBeGreaterThan(300);
      const field = renderField(built, { time: 2.3, covered: cover }).split("\n");
      for (let index = 0; index < cover.length; index++) {
        if (cover[index]) expect(field[Math.floor(index / built.cols)][index % built.cols]).toBe(" ");
      }
    }
  });

  it("rains behind the trees: no drop ever replaces a trunk or a leaf", () => {
    for (let i = 0; i < 30; i++) {
      const { grid } = compose(scene, { time: i * 0.31 });
      const solid = [
        ...scene.scenery.map((cell) => cell.y * scene.cols + cell.x),
        ...scene.tree.cells.map((cell) => (cell.y + scene.treeY) * scene.cols + cell.x + scene.treeX),
      ];
      for (const index of solid) {
        expect(grid[index]).toBeDefined();
        expect(["drop", "splash"]).not.toContain(grid[index]?.kind);
      }
      expect(grid.some((cell) => cell?.kind === "drop")).toBe(true);
      expect(grid.some((cell) => cell?.kind === "frog")).toBe(true);
    }
  });

  it("shows a fairy whole or not at all", () => {
    const day = createScene({ cols: 112, rows: 22, seed: 12, mood: "day" });
    let seen = 0;
    let hiddenSometimes = false;
    for (let i = 0; i < 200; i++) {
      const { grid, lights } = compose(day, { time: i * 0.17 });
      const bodies = grid.filter((cell) => cell?.kind === "fairy" && cell.ch === "i");
      if (bodies.length < 5) hiddenSometimes = true;
      for (const body of bodies) {
        seen += 1;
        expect(grid[body!.y * day.cols + body!.x - 1]?.kind).toBe("fairy");
        expect(grid[body!.y * day.cols + body!.x + 1]?.kind).toBe("fairy");
      }
      expect(lights.length).toBeLessThanOrEqual(5);
    }
    expect(seen).toBeGreaterThan(400);
    // Some of the time one of them is behind the tree.
    expect(hiddenSometimes).toBe(true);
  });

  it("moves the leaves in the wind and leaves the wood where it is", () => {
    const windy = createScene({ cols: 112, rows: 22, seed: 12, mood: "wind" });
    const where = (time: number, kinds: string[]): string =>
      compose(windy, { time })
        .grid.filter((cell) => cell && kinds.includes(cell.kind))
        .map((cell) => `${cell!.x},${cell!.y}`)
        .join(" ");
    expect(where(1, ["leaf"])).not.toBe(where(1.8, ["leaf"]));
    expect(where(1, ["bush"])).not.toBe(where(1.8, ["bush"]));
    expect(where(1, ["trunk", "wood"])).toBe(where(1.8, ["trunk", "wood"]));
    // Grass leans where it stands.
    const blades = (time: number) => compose(windy, { time }).grid.filter((cell) => cell?.kind === "grass");
    expect(blades(1).map((cell) => cell!.x)).toEqual(blades(1.8).map((cell) => cell!.x));
    expect(blades(1).map((cell) => cell!.ch)).not.toEqual(blades(1.8).map((cell) => cell!.ch));

    // Without wind nothing in the forest moves: where no firefly is passing, two moments match.
    const still = { ...createScene({ cols: 112, rows: 22, seed: 12, mood: "fog" }), mood: "night" as const, moon: [] };
    const early = compose(still, { time: 1 }).grid;
    const late = compose(still, { time: 1.8 }).grid;
    const passing = (kind?: string): boolean => kind === "firefly" || kind === "glow";
    let compared = 0;
    for (let index = 0; index < early.length; index++) {
      if (passing(early[index]?.kind) || passing(late[index]?.kind)) continue;
      compared += 1;
      expect(late[index]).toEqual(early[index]);
    }
    expect(compared).toBeGreaterThan(2000);
  });

  it("lets the fog take trees away, the far ones first", () => {
    const foggy = createScene({ cols: 112, rows: 22, seed: 12, mood: "fog" });
    const clear = { ...foggy, mood: "night" as const, moon: [] };
    const count = (built: typeof foggy, kinds: string[]): number =>
      compose(built, { time: 4 }).grid.filter((cell) => cell && kinds.includes(cell.kind)).length;
    const forestKept = count(foggy, ["wood", "bush", "grass", "shroom"]) / count(clear, ["wood", "bush", "grass", "shroom"]);
    const treeKept = count(foggy, ["trunk", "branch", "leaf"]) / count(clear, ["trunk", "branch", "leaf"]);
    expect(forestKept).toBeLessThan(0.9);
    expect(treeKept).toBeLessThan(1);
    expect(treeKept).toBeGreaterThan(forestKept);
    // The fog drifts, so what it hides changes.
    const shape = (time: number) => compose(foggy, { time }).grid.map((cell) => (cell ? 1 : 0)).join("");
    expect(shape(4)).not.toBe(shape(30));
  });

  it("puts the moon behind everything", () => {
    const night = createScene({ cols: 112, rows: 22, seed: 12, mood: "night" });
    const { grid } = compose(night, { time: 0 });
    expect(grid.filter((cell) => cell?.kind === "moon").length).toBeGreaterThan(night.moon.length / 2);
    for (const cell of night.scenery) expect(grid[cell.y * night.cols + cell.x]?.kind).not.toBe("moon");
  });

  it("renders both layers of a frame, the same each time", () => {
    for (const mood of MOODS) {
      const built = createScene({ cols: 49, rows: 18, seed: 5, mood });
      const frame = renderFrame(built, { time: 3, pointer: { x: 10, y: 4 }, ripples: [{ x: 20, y: 8, age: 0.3 }] });
      expect(frame.field.split("\n")).toHaveLength(18);
      expect(frame.actors.split("\n")).toHaveLength(18);
      expect(frame.actors).toContain('class="k-trunk"');
      expect(frame.actors).toContain('class="k-leaf"');
      expect(frame.actors).toContain('class="k-wood"');
      expect(renderFrame(built, { time: 3, pointer: { x: 10, y: 4 }, ripples: [{ x: 20, y: 8, age: 0.3 }] })).toEqual(frame);
    }
    const kinds = (mood: Mood): string => renderFrame(createScene({ cols: 112, rows: 22, seed: 5, mood }), { time: 3 }).actors;
    expect(kinds("day")).toContain('class="k-fairy"');
    expect(kinds("night")).toContain('class="k-moon"');
    expect(kinds("rain")).toContain('class="k-frog"');
    expect(kinds("wind")).toContain('class="k-gust"');
  });
});
