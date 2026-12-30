import { describe, expect, it } from "vitest";
import { RIPPLE_LIFE } from "../src/lib/ascii/clicks";
import { DOTS_X, DOTS_Y, DotCanvas } from "../src/lib/ascii/dots";
import { boleAt, farTrunks, growForest } from "../src/lib/ascii/forest";
import {
  compose,
  createScene,
  drawField,
  drawLight,
  FieldSampler,
  fogLevels,
  glowOf,
  lightLevels,
  renderFrame,
  type Scene,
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

const BRAILLE_ROWS = /^[\u2800-\u28ff\n]*$/;

function context(mood: Mood, cols = 112, rows = 22): WeatherContext {
  return { cols, rows, ground: rows - 2, seed: 9, mood, canopy: { x: cols / 2, y: 7, rx: 20, ry: 4 }, trunkX: Math.round(cols / 2) };
}

/** Dots that are on in both canvases. */
function shared(a: DotCanvas, b: DotCanvas): number {
  let total = 0;
  a.each((x, y) => {
    if (b.has(x, y)) total += 1;
  });
  return total;
}

/** A canvas holding every dot of some wood, inked or not. */
function bodyOf(scene: Scene, wood: readonly { x: number; y: number }[]): DotCanvas {
  const canvas = new DotCanvas(scene.cols, scene.rows);
  for (const dot of wood) canvas.set(dot.x, dot.y);
  return canvas;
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
          const again = weatherAt(ctx, time);
          if (JSON.stringify(again.cells) !== JSON.stringify(weather.cells)) problems.push(`${where}: creatures not repeatable`);
          if (JSON.stringify(again.lights) !== JSON.stringify(weather.lights)) problems.push(`${where}: lights not repeatable`);
          if (again.sky.toText() !== weather.sky.toText()) problems.push(`${where}: sky not repeatable`);
          if (again.sparks.toText() !== weather.sparks.toText()) problems.push(`${where}: sparks not repeatable`);
          if (weather.sky.cols !== cols || weather.sparks.rows !== rows) problems.push(`${where}: canvas of the wrong size`);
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
    const bodies = wide.cells.filter((cell) => cell.ch === "i");
    expect(bodies).toHaveLength(5);
    expect(wide.cells).toHaveLength(15);
    expect(wide.cells.every((cell) => cell.kind === "fairy")).toBe(true);
    // Only the fairies on the near side of the tree light the air.
    expect(wide.lights).toHaveLength(bodies.filter((cell) => cell.front).length);

    const narrow = weatherAt(context("day", 49, 18), 4);
    expect(narrow.cells.filter((cell) => cell.ch === "i")).toHaveLength(3);
  });

  it("moves the fairies and flaps their wings", () => {
    const ctx = context("day");
    const at = (time: number) => weatherAt(ctx, time).cells;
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

  it("trails dust behind each fairy, in dots, on the same side of the tree as the fairy", () => {
    const ctx = context("day");
    let front = 0;
    let behind = 0;
    for (let i = 0; i < 80; i++) {
      const weather = weatherAt(ctx, i * 0.23);
      const near = weather.cells.filter((cell) => cell.ch === "i" && cell.front);
      const far = weather.cells.filter((cell) => cell.ch === "i" && !cell.front);
      const sparks = weather.sparks.count();
      const sky = weather.sky.count();
      front += sparks;
      behind += sky;
      // No dust in front of the trees unless a fairy is there to shed it, and the same behind.
      if (near.length === 0) expect(sparks).toBe(0);
      if (far.length === 0) expect(sky).toBe(0);
      // Never more than a trail's worth each.
      expect(sparks).toBeLessThanOrEqual(near.length * 24);
      expect(sky).toBeLessThanOrEqual(far.length * 24);
    }
    expect(front).toBeGreaterThan(400);
    expect(behind).toBeGreaterThan(400);

    // A fairy alone sheds none of it onto itself.
    const alone: WeatherContext = { ...ctx, cols: 49 };
    for (let i = 0; i < 80; i++) {
      const weather = weatherAt(alone, i * 0.23);
      const [body] = weather.cells.filter((cell) => cell.ch === "i" && cell.group === 0);
      if (!body) continue;
      const canvas = body.front ? weather.sparks : weather.sky;
      for (let dy = 0; dy < DOTS_Y; dy++) {
        // Its two neighbours' orbits are elsewhere at these moments, or the check is skipped.
        const others = weather.cells.filter((cell) => cell.ch === "i" && cell.group !== 0 && Math.abs(cell.x - body.x) < 14);
        if (others.length > 0) continue;
        expect(canvas.has(body.x * DOTS_X, body.y * DOTS_Y + dy)).toBe(false);
        expect(canvas.has(body.x * DOTS_X + 1, body.y * DOTS_Y + dy)).toBe(false);
      }
    }
  });

  it("scatters fireflies across the whole night as sparks, each on its own blink", () => {
    const ctx = context("night");
    const quarters = new Set<number>();
    const counts = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const weather = weatherAt(ctx, i * 0.6);
      // Fireflies are dots, not characters, and they are in front of the trees.
      expect(weather.cells).toHaveLength(0);
      expect(weather.sky.count()).toBe(0);
      const lit = weather.lights.length;
      expect(lit).toBeGreaterThan(0);
      // One dot each when dim, a cross of five at full glow.
      expect(weather.sparks.count()).toBeGreaterThanOrEqual(1);
      expect(weather.sparks.count()).toBeLessThanOrEqual(lit * 5);
      counts.add(lit);
      for (const light of weather.lights) quarters.add(Math.max(0, Math.min(3, Math.floor(light.x / 28))));
    }
    // Left to right, all four quarters of the scene get some.
    expect(quarters.size).toBe(4);
    // They do not blink in step.
    expect(counts.size).toBeGreaterThan(3);
  });

  it("draws a bright firefly as a cross and a dim one as a dot", () => {
    const ctx = context("night");
    let crosses = 0;
    let singles = 0;
    for (let i = 0; i < 60; i++) {
      const weather = weatherAt(ctx, i * 0.41);
      for (const light of weather.lights) {
        const x = Math.round(light.x * DOTS_X);
        const y = Math.round(light.y * DOTS_Y);
        if (!weather.sparks.inside(x, y) || !weather.sparks.inside(x - 1, y) || !weather.sparks.inside(x + 1, y)) continue;
        expect(weather.sparks.has(x, y)).toBe(true);
        if (light.power > 0.55 * 0.45) {
          expect(weather.sparks.has(x - 1, y) && weather.sparks.has(x + 1, y)).toBe(true);
          crosses += 1;
        } else singles += 1;
      }
    }
    expect(crosses).toBeGreaterThan(50);
    expect(singles).toBeGreaterThan(50);
  });

  it("rains in dots, down to the soil line and no further, and keeps moving", () => {
    for (const { cols, rows } of SIZES) {
      const ctx = context("rain", cols, rows);
      const soil = ctx.ground * DOTS_Y;
      let previous = "";
      for (let i = 0; i < 40; i++) {
        const weather = weatherAt(ctx, i * 0.19);
        expect(weather.sparks.count()).toBe(0);
        expect(weather.lights).toHaveLength(0);
        expect(weather.sky.count()).toBeGreaterThan(cols * 2);
        let low = 0;
        weather.sky.each((_x, y) => {
          if (y >= soil) low += 1;
        });
        expect(low).toBe(0);
        const text = weather.sky.toText();
        expect(text).not.toBe(previous);
        previous = text;
      }
    }
  });

  it("slants the rain: a streak is a run of dots that drifts one way as it falls", () => {
    const sky = weatherAt(context("rain"), 3.3).sky;
    let upright = 0;
    let slanted = 0;
    sky.each((x, y) => {
      if (!sky.has(x, y - 1) && !sky.has(x + 1, y - 1) && !sky.has(x - 1, y - 1)) return;
      if (sky.has(x, y - 1)) upright += 1;
      // The dot above sits to the left: the drop is moving right as it falls.
      else if (sky.has(x - 1, y - 1)) slanted += 1;
    });
    expect(upright).toBeGreaterThan(200);
    expect(slanted).toBeGreaterThan(20);
  });

  it("puts frogs on the ground in front of the trees", () => {
    const ctx = context("rain");
    const frogCount = Math.max(2, Math.round(ctx.cols / 14));
    const poses = new Set<string>();
    for (let i = 0; i < 120; i++) {
      const frogs = weatherAt(ctx, i * 0.19).cells;
      // Every frog is whole: four cells of eyes over four of body. Nothing else is a character.
      expect(frogs).toHaveLength(frogCount * 8);
      expect(frogs.every((cell) => cell.kind === "frog" && cell.front)).toBe(true);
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
  });

  it("keeps frogs off the roots of the middle tree", () => {
    for (const { cols, rows } of SIZES.slice(0, 2)) {
      const ctx = context("rain", cols, rows);
      for (let i = 0; i < 80; i++) {
        const sitting = weatherAt(ctx, i * 0.23).cells.filter((cell) => cell.y === ctx.ground - 1);
        for (const cell of sitting) expect(Math.abs(cell.x - ctx.trunkX)).toBeGreaterThan(1);
      }
    }
  });

  it("blows loose leaves across a windy day, behind the trees", () => {
    const ctx = context("wind");
    const now = weatherAt(ctx, 2);
    expect(now.cells.length).toBeGreaterThan(10);
    expect(now.cells.every((cell) => cell.kind === "gust" && !cell.front)).toBe(true);
    expect(now.lights).toHaveLength(0);
    expect(now.sparks.count()).toBe(0);
    // A moment later most of them are further right; a few have wrapped round.
    const later = weatherAt(ctx, 2.1);
    const mean = (cells: typeof now.cells) => cells.reduce((sum, cell) => sum + cell.x, 0) / cells.length;
    expect(mean(later.cells)).toBeGreaterThan(mean(now.cells) - 4);
    expect(later.cells).not.toEqual(now.cells);
  });

  it("draws the wind itself as long thin streaks that travel", () => {
    const ctx = context("wind");
    const soil = ctx.ground * DOTS_Y;
    let total = 0;
    let previous = "";
    for (let i = 0; i < 40; i++) {
      const sky = weatherAt(ctx, i * 0.23).sky;
      total += sky.count();
      // Above the ground, always.
      sky.each((_x, y) => expect(y).toBeLessThan(soil));
      expect(sky.toText()).not.toBe(previous);
      previous = sky.toText();
    }
    expect(total / 40).toBeGreaterThan(80);

    // Streaks run sideways: a dot nearly always has a neighbour beside it, rarely one above.
    const sky = weatherAt(ctx, 5).sky;
    let beside = 0;
    let above = 0;
    sky.each((x, y) => {
      if (sky.has(x + 1, y) || sky.has(x + 1, y - 1) || sky.has(x + 1, y + 1)) beside += 1;
      if (sky.has(x, y - 1)) above += 1;
    });
    expect(beside).toBeGreaterThan(above * 3);
  });

  it("puts nothing in the air when it is only foggy", () => {
    const fog = weatherAt(context("fog"), 3);
    expect(fog.cells).toEqual([]);
    expect(fog.lights).toEqual([]);
    expect(fog.sky.count()).toBe(0);
    expect(fog.sparks.count()).toBe(0);
  });
});

describe("forest", () => {
  const options = { cols: 112, rows: 22, ground: 20, seed: 12, clearing: { left: 40, right: 72 } };

  it("grows the same forest from the same seed, and another from another", () => {
    expect(growForest(options)).toEqual(growForest(options));
    expect(growForest({ ...options, seed: 13 }).cells).not.toEqual(growForest(options).cells);
    expect(growForest({ ...options, seed: 13 }).wood).not.toEqual(growForest(options).wood);
  });

  it("stays inside the frame, leaves above the soil, at every size", () => {
    const problems: string[] = [];
    for (const { cols, rows } of SIZES) {
      for (let seed = 1; seed <= 40; seed++) {
        const ground = rows - 2;
        const where = `seed ${seed} at ${cols}x${rows}`;
        const forest = growForest({ cols, rows, ground, seed, clearing: { left: Math.round(cols * 0.36), right: Math.round(cols * 0.64) } });
        if (forest.cells.length <= 20) problems.push(`${where}: only ${forest.cells.length} cells`);
        if (forest.wood.length <= 60) problems.push(`${where}: only ${forest.wood.length} dots of wood`);
        for (const cell of forest.cells) {
          if (cell.x < 0 || cell.x >= cols || cell.y < 0 || cell.y >= ground) problems.push(`${where}: ${cell.kind} off the plot`);
          if (!/^[\x21-\x7e]$/.test(cell.ch)) problems.push(`${where}: ${cell.kind} is not a printable glyph`);
          // Only leaves, needles and grass move in the wind.
          if (cell.sways && cell.kind !== "bush" && cell.kind !== "grass") problems.push(`${where}: ${cell.kind} sways`);
        }
        for (const dot of forest.wood) {
          if (dot.x < 0 || dot.x >= cols * DOTS_X || dot.y < 0 || dot.y >= rows * DOTS_Y) problems.push(`${where}: wood off the frame`);
          if (dot.order !== 0) problems.push(`${where}: forest wood that is not there from the start`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("has foliage, grass and toadstools in characters and its trunks in dots", () => {
    const forest = growForest(options);
    const kinds = new Set(forest.cells.map((cell) => cell.kind));
    expect([...kinds].sort()).toEqual(["bush", "grass", "shroom", "wood"]);
    // The only character that is wood is a toadstool's stem.
    expect(forest.cells.filter((cell) => cell.kind === "wood").every((cell) => cell.ch === "|" && cell.y === options.ground - 1)).toBe(true);
    expect(forest.wood.length).toBeGreaterThan(800);
    const inked = forest.wood.filter((dot) => dot.ink).length;
    // Shaded, not solid and not hollow.
    expect(inked).toBeGreaterThan(forest.wood.length * 0.3);
    expect(inked).toBeLessThan(forest.wood.length * 0.9);
  });

  it("runs its old trunks from under the soil line out of the top of the frame", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const forest = growForest({ ...options, seed });
      const soil = options.ground * DOTS_Y;
      expect(forest.wood.some((dot) => dot.y === 0)).toBe(true);
      expect(forest.wood.some((dot) => dot.y >= soil)).toBe(true);
    }
  });

  it("grows trunks that lean and bend instead of standing plumb", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const forest = growForest({ ...options, seed });
      // Where the trunks cross a row of dots: the middle of every run of wood in it.
      const crossings = (y: number): number[] => {
        const xs = forest.wood.filter((dot) => dot.y === y).map((dot) => dot.x).sort((a, b) => a - b);
        const middles: number[] = [];
        let start = 0;
        for (let i = 1; i <= xs.length; i++) {
          if (i < xs.length && xs[i] - xs[i - 1] <= 1) continue;
          middles.push((xs[start] + xs[i - 1]) / 2);
          start = i;
        }
        return middles;
      };
      // Above the pines' stems, and near the top. Plumb trunks would cross both rows at the same places.
      const low = crossings(options.ground * DOTS_Y - 30);
      const high = crossings(6);
      expect(low.length).toBeGreaterThan(1);
      const moved = low.filter((x) => !high.some((other) => Math.abs(other - x) <= 1.5));
      expect(moved.length).toBeGreaterThan(0);
    }
  });

  it("leaves the middle of the clearing free of trunks", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const forest = growForest({ ...options, seed });
      const soil = options.ground * DOTS_Y;
      const inTheWay = forest.wood.filter((dot) => dot.y > soil - 8 && dot.x > 52 * DOTS_X && dot.x < 60 * DOTS_X);
      expect(inTheWay).toHaveLength(0);
    }
  });

  it("keeps the canopy thin over the clearing and deep at the sides", () => {
    const cells = growForest(options).cells.filter((cell) => cell.kind === "bush" && cell.y < 4);
    const middle = cells.filter((cell) => cell.x > 48 && cell.x < 64).length;
    const side = cells.filter((cell) => cell.x < 16).length;
    expect(side).toBeGreaterThan(middle * 3);
  });

  it("starts a bole where it is planted and lets it wander from there", () => {
    const bole = { x: 40, lean: 0.1, bend: 4, pace: 0.08, phase: 1.3 };
    expect(boleAt(bole, 0)).toBe(40);
    expect(boleAt(bole, 60)).not.toBeCloseTo(40, 0);
    // Not a straight line either: the middle is off the chord between the ends.
    const chord = (boleAt(bole, 0) + boleAt(bole, 60)) / 2;
    expect(Math.abs(boleAt(bole, 30) - chord)).toBeGreaterThan(0.5);
  });

  it("draws far trunks as hairlines above the soil, and they wander too", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const far = farTrunks(112, 22, 20, seed);
      expect([far.cols, far.rows]).toEqual([112, 22]);
      expect(farTrunks(112, 22, 20, seed).toText()).toBe(far.toText());
      expect(far.count()).toBeGreaterThan(150);
      const soil = 20 * DOTS_Y;
      const columns = (y: number): number[] => {
        const out: number[] = [];
        for (let x = 0; x < far.width; x++) if (far.has(x, y)) out.push(x);
        return out;
      };
      far.each((_x, y) => expect(y).toBeLessThan(soil));
      // Hairlines: a row of dots is crossed by a few thin lines, not filled.
      expect(columns(40).length).toBeLessThan(40);
      // A trunk is not in the same column at the top as at the bottom.
      expect(columns(0).concat(columns(1))).not.toEqual(columns(soil - 1).concat(columns(soil - 2)));
    }
  });
});

describe("scene", () => {
  it("takes its weather from the seed unless told otherwise", () => {
    expect(createScene({ cols: 112, rows: 22, seed: 12 }).mood).toBe(moodFromSeed(12));
    expect(createScene({ cols: 112, rows: 22, seed: 12, mood: "fog" }).mood).toBe("fog");
  });

  it("stands the tree in the middle, with the forest cut back from it", () => {
    const problems: string[] = [];
    for (const { cols, rows } of SIZES) {
      for (let seed = 1; seed <= 25; seed++) {
        const scene = createScene({ cols, rows, seed, mood: "day" });
        const where = `seed ${seed} at ${cols}x${rows}`;
        if (scene.trunkX <= cols * 0.2 || scene.trunkX >= cols * 0.8) problems.push(`${where}: trunk at ${scene.trunkX}`);
        const { canopy } = scene;
        if (!(canopy.x > 0 && canopy.x < cols && canopy.y < scene.ground && canopy.rx >= 4 && canopy.ry >= 2)) {
          problems.push(`${where}: canopy ${JSON.stringify(canopy)}`);
        }

        // No leaf or blade of the forest touches the tree or the column beside it.
        const tree = new Set<number>();
        const keep = (x: number, y: number): void => {
          for (let dx = -1; dx <= 1; dx++) if (x + dx >= 0 && x + dx < cols) tree.add(y * cols + x + dx);
        };
        for (const leaf of scene.tree.leaves) keep(leaf.x, leaf.y);
        for (const dot of scene.tree.wood) keep(dot.x >> 1, dot.y >> 2);
        for (const cell of scene.scenery) {
          if (tree.has(cell.y * cols + cell.x)) problems.push(`${where}: ${cell.kind} against the tree at ${cell.x},${cell.y}`);
        }

        // Nor does any inked dot of a forest trunk: it stops a dot short of the tree's wood.
        const front = bodyOf(scene, scene.tree.wood).halo();
        const touching = shared(scene.still.forestInk, front);
        if (touching > 0) problems.push(`${where}: ${touching} dots of forest against the tree`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("plants toadstools, ferns and grass on open ground, never on a tree", () => {
    const problems: string[] = [];
    let toadstools = 0;
    let scenes = 0;
    for (const { cols, rows } of SIZES) {
      for (let seed = 1; seed <= 40; seed++) {
        const scene = createScene({ cols, rows, seed, mood: "night" });
        const where = `seed ${seed} at ${cols}x${rows}`;
        scenes += 1;
        // Every cell a tree is in: trunks of the forest, the middle tree's wood, and leaves and needles.
        const tree = new Set<number>();
        for (let index = 0; index < scene.woodCells.length; index++) if (scene.woodCells[index]) tree.add(index);
        for (const dot of scene.tree.wood) tree.add((dot.y >> 2) * cols + (dot.x >> 1));
        for (const leaf of scene.tree.leaves) tree.add(leaf.y * cols + leaf.x);
        for (const cell of scene.scenery) if (cell.kind === "bush") tree.add(cell.y * cols + cell.x);

        const at = new Map<number, (typeof scene.scenery)[number]>();
        for (const cell of scene.scenery) {
          if (cell.kind === "bush") continue;
          const index = cell.y * cols + cell.x;
          // A character hides the dots of its cell, so one of these on a trunk would cut a hole in it.
          if (tree.has(index)) problems.push(`${where}: ${cell.kind} "${cell.ch}" on a tree at ${cell.x},${cell.y}`);
          if (at.has(index)) problems.push(`${where}: two things planted at ${cell.x},${cell.y}`);
          at.set(index, cell);
        }

        // A toadstool is whole: a cap of three over a stem, with a clear cell on either side.
        for (const cell of scene.scenery) {
          if (cell.kind !== "shroom" || cell.ch !== "-") continue;
          toadstools += 1;
          const index = cell.y * cols + cell.x;
          const cap = [at.get(index - 1)?.ch, at.get(index + 1)?.ch, at.get(index + cols)?.ch].join("");
          if (cap !== "..|") problems.push(`${where}: a toadstool in pieces at ${cell.x},${cell.y}: "${cap}"`);
          if (cell.y !== scene.ground - 2) problems.push(`${where}: a toadstool off the ground at ${cell.x},${cell.y}`);
          for (const beside of [index - 2, index + 2, index + cols - 2, index + cols + 2]) {
            if (tree.has(beside)) problems.push(`${where}: a toadstool against a tree at ${cell.x},${cell.y}`);
          }
        }
      }
    }
    expect(problems.slice(0, 8)).toEqual([]);
    // There is not always room for all of them, but most scenes have some.
    expect(toadstools).toBeGreaterThan(scenes);
  });

  it("keeps the wood of a clear day ready, and knows which cells hold a trunk", () => {
    const scene = createScene({ cols: 112, rows: 22, seed: 12, mood: "day" });
    const inked = scene.tree.wood.filter((dot) => dot.ink);
    expect(scene.still.treeInk.count()).toBe(inked.length);
    expect(scene.still.forestInk.count()).toBeGreaterThan(500);
    // Everything that is wood, and a dot's margin round it.
    for (const dot of [...scene.tree.wood, ...scene.forestWood]) {
      if (!scene.still.solid.has(dot.x, dot.y)) throw new Error(`wood at ${dot.x},${dot.y} is not solid`);
    }
    expect(scene.still.solid.count()).toBeGreaterThan(scene.tree.wood.length + scene.forestWood.length * 0.9);
    for (const dot of scene.forestWood) expect(scene.woodCells[(dot.y >> 2) * 112 + (dot.x >> 1)]).toBe(1);
    for (let i = 0; i < scene.woodCells.length; i++) if (scene.tree.trunkCells[i]) expect(scene.woodCells[i]).toBe(1);
  });

  it("lays uneven ground: a line the forest stands on, textured soil under it, blades of grass on it", () => {
    const scene = createScene({ cols: 112, rows: 22, seed: 12, mood: "day" });
    const line = scene.ground * DOTS_Y;
    const width = scene.cols * DOTS_X;
    expect(scene.surface).toHaveLength(width);
    const heights = new Set<number>();
    for (let px = 0; px < width; px++) {
      heights.add(scene.surface[px]);
      expect(Math.abs(scene.surface[px] - line)).toBeLessThanOrEqual(2);
      expect(scene.soilTop).toBeLessThanOrEqual(scene.surface[px]);
      // The top row of dots is solid.
      expect(scene.soil[(scene.surface[px] - scene.soilTop) * width + px]).toBe(1);
    }
    expect(heights.size).toBeGreaterThan(1);
    for (const value of scene.soil) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
    // Blades stand on the surface, never in the soil.
    expect(scene.blades.count()).toBeGreaterThan(30);
    scene.blades.each((x, y) => expect(y).toBeLessThan(scene.surface[Math.min(width - 1, x)] + 1));
  });

  it("hangs a moon and stars only at night, the moon where the least of it is hidden", () => {
    for (const mood of MOODS) {
      const scene = createScene({ cols: 112, rows: 22, seed: 12, mood });
      if (mood !== "night") {
        expect(scene.moon).toBeNull();
        expect(scene.stars).toHaveLength(0);
        continue;
      }
      const moon = scene.moon!;
      expect(moon.disc.count()).toBeGreaterThan(250);
      // Lit, with seas: most of the disc is inked, not all of it.
      expect(moon.ink.count()).toBeGreaterThan(moon.disc.count() * 0.5);
      expect(moon.ink.count()).toBeLessThan(moon.disc.count());
      expect(shared(moon.ink, moon.disc)).toBe(moon.ink.count());

      // Round on screen: a dot is 1.2 times as wide as it is tall, so the disc is that much narrower in dots.
      let left = Infinity;
      let right = -Infinity;
      let top = Infinity;
      let bottom = -Infinity;
      moon.disc.each((x, y) => {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      });
      expect(((right - left + 1) * 1.2) / (bottom - top + 1)).toBeGreaterThan(0.9);
      expect(((right - left + 1) * 1.2) / (bottom - top + 1)).toBeLessThan(1.1);
      expect(bottom).toBeLessThan(scene.ground * DOTS_Y);

      const busy = new Set(scene.scenery.map((cell) => cell.y * 112 + cell.x));
      let cells = 0;
      let hidden = 0;
      for (let i = 0; i < moon.disc.cells.length; i++) {
        if (moon.disc.cells[i] === 0) continue;
        cells += 1;
        if (busy.has(i) || scene.woodCells[i]) hidden += 1;
      }
      expect(hidden).toBeLessThan(cells / 2);

      expect(scene.stars.length).toBeGreaterThan(40);
      for (const star of scene.stars) {
        expect(star.x).toBeGreaterThanOrEqual(0);
        expect(star.x).toBeLessThan(112 * DOTS_X);
        expect(star.y).toBeGreaterThanOrEqual(0);
        expect(star.y).toBeLessThan(scene.ground * DOTS_Y * 0.7);
      }
    }
    expect(createScene({ cols: 24, rows: 18, seed: 3, mood: "night" }).moon!.disc.count()).toBeGreaterThan(100);
  });

  it("keeps every brightness in [0, 1] in every weather, with lights on", () => {
    for (const mood of MOODS) {
      const scene = createScene({ cols: 112, rows: 22, seed: 12, mood });
      const sampler = new FieldSampler(scene, { time: 3.2, glow: glowOf(scene, [{ x: 30, y: 6, power: 0.5 }]) });
      let low = Infinity;
      let high = -Infinity;
      for (let py = 0; py < scene.rows * DOTS_Y; py++) {
        for (let px = 0; px < scene.cols * DOTS_X; px++) {
          const value = sampler.at(px, py);
          low = Math.min(low, value);
          high = Math.max(high, value);
        }
      }
      expect(low).toBeGreaterThanOrEqual(0);
      expect(high).toBeLessThanOrEqual(1);
      // The ground line is solid in daylight.
      if (mood === "day") expect(high).toBe(1);
    }
  });

  it("gives each weather its own air", () => {
    const total = (mood: Mood, time: number): number => {
      const scene = createScene({ cols: 112, rows: 22, seed: 12, mood });
      const sampler = new FieldSampler(scene, { time });
      let sum = 0;
      for (let py = 0; py < (scene.ground - 1) * DOTS_Y; py++) for (let px = 0; px < scene.cols * DOTS_X; px++) sum += sampler.at(px, py);
      return sum;
    };
    // Fog fills the air and night empties it.
    expect(total("fog", 1)).toBeGreaterThan(total("day", 1) * 2);
    expect(total("day", 1)).toBeGreaterThan(total("night", 1));
    // Sunbeams are what a clear day has that a windy one has not.
    expect(total("day", 1)).toBeGreaterThan(total("wind", 1));
    // Fog and sunbeams drift.
    expect(total("fog", 1)).not.toBe(total("fog", 9));
    expect(total("day", 1)).not.toBe(total("day", 40));

    // Rain raises a mist off the ground: the air is thicker low down.
    const rain = new FieldSampler(createScene({ cols: 112, rows: 22, seed: 12, mood: "rain" }), { time: 0 });
    expect(rain.level(10, 18)).toBeGreaterThan(rain.level(10, 4) * 3);
    // Asking twice gives the kept value.
    expect(rain.level(10, 18)).toBe(rain.level(10, 18));

    // The soil is darker at night.
    const day = createScene({ cols: 112, rows: 22, seed: 12, mood: "day" });
    const night = createScene({ cols: 112, rows: 22, seed: 12, mood: "night" });
    const deep = day.rows * DOTS_Y - 2;
    expect(new FieldSampler(night, { time: 0 }).at(20, deep)).toBeLessThan(new FieldSampler(day, { time: 0 }).at(20, deep));
  });

  it("slants sunbeams down through a clear day, brightest overhead", () => {
    const scene = createScene({ cols: 112, rows: 22, seed: 12, mood: "day" });
    const sampler = new FieldSampler(scene, { time: 0 });
    // Find the brightest dot of a high row: that is a beam.
    let best = 0;
    for (let px = 0; px < scene.cols * DOTS_X; px++) if (sampler.at(px, 8) > sampler.at(best, 8)) best = px;
    const bright = sampler.at(best, 8);
    expect(bright).toBeGreaterThan(0.15);
    // Forty dots lower the same beam is 28 dots further right, and fainter.
    const lower = sampler.at(best + 28, 48);
    expect(lower).toBeGreaterThan(sampler.level((best + 28) >> 1, 12) + 0.05);
    expect(lower).toBeLessThan(bright);
    // Straight down from it there is no beam.
    expect(sampler.at(best, 48)).toBeLessThan(lower);
  });

  it("uses fog that was already worked out for the frame", () => {
    const scene = createScene({ cols: 49, rows: 18, seed: 5, mood: "fog" });
    const fog = fogLevels(scene, 2);
    expect(fog).toHaveLength(49 * 18);
    const kept = new FieldSampler(scene, { time: 2, fog });
    const fresh = new FieldSampler(scene, { time: 2 });
    for (let y = 0; y < scene.ground; y++) for (let x = 0; x < 49; x += 3) expect(kept.level(x, y)).toBeCloseTo(fresh.level(x, y), 6);
  });

  const scene = createScene({ cols: 112, rows: 22, seed: 12, mood: "rain" });

  it("splats each glow over the few cells it reaches, and clips at the edges", () => {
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
    const lit = new FieldSampler(scene, { time: 0, glow });
    const dark = new FieldSampler(scene, { time: 0 });
    expect(lit.level(50, 10)).toBeGreaterThan(dark.level(50, 10) + 0.3);
    expect(lit.at(100, 40)).toBeGreaterThan(dark.at(100, 40) + 0.3);
  });

  it("pools light under the pointer and nowhere else", () => {
    expect(lightLevels(scene, {})).toBeNull();
    expect(lightLevels(scene, { pointer: null, clicks: [] })).toBeNull();
    const width = scene.cols * DOTS_X;
    const light = lightLevels(scene, { pointer: { x: 70, y: 6 } })!;
    expect(light).toHaveLength(width * scene.rows * DOTS_Y);
    const at = (px: number, py: number): number => light[py * width + px];
    expect(at(140, 24)).toBeGreaterThan(0.8);
    // It falls off with distance, evenly on screen: 10 dots across is as far as 12 dots down.
    expect(at(150, 24)).toBeLessThan(at(140, 24));
    expect(at(150, 24)).toBeCloseTo(at(140, 36), 5);
    expect(at(140, 60)).toBe(0);
    expect(at(10, 80)).toBe(0);
    // A pointer at the very edge lights what there is of the scene.
    expect(lightLevels(scene, { pointer: { x: 0, y: 0 } })![0]).toBeGreaterThan(0.8);
  });

  it("spreads a ring from a click, then lets it go", () => {
    const width = scene.cols * DOTS_X;
    // Half a second in, the ring is 18 dot heights out: 15 dots across.
    const light = lightLevels(scene, { clicks: [{ x: 70, y: 10, age: 0.5 }] })!;
    const at = (px: number, py: number): number => light[py * width + px];
    expect(at(140 + 15, 40)).toBeGreaterThan(0.5);
    expect(at(140, 40 + 18)).toBeGreaterThan(0.5);
    expect(at(140, 40 - 18)).toBeGreaterThan(0.5);
    // Dark inside the ring and beyond it.
    expect(at(140, 40)).toBe(0);
    expect(at(140 + 40, 40)).toBe(0);
    // It fades as it grows.
    const later = lightLevels(scene, { clicks: [{ x: 70, y: 10, age: 1 }] })!;
    expect(later[40 * width + 140 + 30]).toBeGreaterThan(0.2);
    expect(later[40 * width + 140 + 30]).toBeLessThan(at(140 + 15, 40));
    // Spent ripples, and ones not yet started, light nothing.
    expect(lightLevels(scene, { clicks: [{ x: 70, y: 10, age: RIPPLE_LIFE + 0.1 }] })).toBeNull();
    expect(lightLevels(scene, { clicks: [{ x: 70, y: 10, age: -1 }] })).toBeNull();
    // Two lights add up.
    const both = lightLevels(scene, { pointer: { x: 77.5, y: 10 }, clicks: [{ x: 70, y: 10, age: 0.5 }] })!;
    expect(both[40 * width + 155]).toBeGreaterThan(at(155, 40) + 0.5);
  });

  it("draws the visitor's light in dots, around covered cells", () => {
    expect(drawLight(scene, {}).count()).toBe(0);
    const open = drawLight(scene, { pointer: { x: 70, y: 6 } });
    expect(open.count()).toBeGreaterThan(200);
    expect(open.has(140, 24)).toBe(true);
    let far = 0;
    open.each((x, y) => {
      if (Math.hypot((x - 140) * 1.2, y - 24) > 30) far += 1;
    });
    expect(far).toBe(0);

    const covered = new Uint8Array(scene.cols * scene.rows);
    covered[6 * scene.cols + 70] = 1;
    const around = drawLight(scene, { pointer: { x: 70, y: 6 } }, covered);
    expect(around.cells[6 * scene.cols + 70]).toBe(0);
    const lost = new DotCanvas(1, 1);
    lost.cells[0] = open.cells[6 * scene.cols + 70];
    expect(lost.count()).toBeGreaterThan(4);
    expect(around.count()).toBe(open.count() - lost.count());
    // A ring is thin: far fewer dots than the disc it encloses.
    const ring = drawLight(scene, { clicks: [{ x: 56, y: 10, age: 0.8 }] });
    expect(ring.count()).toBeGreaterThan(100);
    expect(ring.has(112, 40)).toBe(false);
  });

  it("dithers the landscape dot by dot, the same each time for one moment", () => {
    const field = drawField(scene, { time: 1 });
    expect([field.cols, field.rows]).toEqual([112, 22]);
    expect(field.toText()).toMatch(BRAILLE_ROWS);
    expect(field.toText().split("\n")).toHaveLength(22);
    expect(drawField(scene, { time: 1 }).toText()).toBe(field.toText());

    // The ground line is drawn, and the soil under it is neither empty nor solid.
    const width = scene.cols * DOTS_X;
    for (let px = 0; px < width; px++) expect(field.has(px, scene.surface[px])).toBe(true);
    let soil = 0;
    field.each((_x, y) => {
      if (y > scene.ground * DOTS_Y + 2) soil += 1;
    });
    const room = width * (scene.rows * DOTS_Y - scene.ground * DOTS_Y - 3);
    expect(soil).toBeGreaterThan(room * 0.25);
    expect(soil).toBeLessThan(room * 0.9);

    // Grass is always there.
    expect(shared(scene.blades, field)).toBe(scene.blades.count());
  });

  it("leaves covered cells of the landscape empty", () => {
    const covered = new Uint8Array(scene.cols * scene.rows);
    for (let i = 0; i < covered.length; i += 3) covered[i] = 1;
    const field = drawField(scene, { time: 1 }, covered);
    const open = drawField(scene, { time: 1 });
    for (let i = 0; i < covered.length; i++) {
      if (covered[i]) expect(field.cells[i]).toBe(0);
      else expect(field.cells[i]).toBe(open.cells[i]);
    }
  });

  it("shows far trunks through thin air, and loses them in fog", () => {
    const night = createScene({ cols: 112, rows: 22, seed: 12, mood: "night" });
    const far = night.farTrunks.count();
    expect(shared(night.farTrunks, drawField(night, { time: 0 }))).toBe(far);

    // A light in front of a far trunk hides it: the air there is no longer thin.
    let x = 0;
    let y = 0;
    night.farTrunks.each((dx, dy) => {
      if (dy > 20 && dy < 40) [x, y] = [dx, dy];
    });
    const glow = glowOf(night, [{ x: x / DOTS_X, y: y / DOTS_Y, power: 0.5 }]);
    const sampler = new FieldSampler(night, { time: 0, glow });
    expect(sampler.level(x >> 1, y >> 2)).toBeGreaterThan(0.3);

    const foggy = createScene({ cols: 112, rows: 22, seed: 12, mood: "fog" });
    const kept = shared(foggy.farTrunks, drawField(foggy, { time: 0 }));
    expect(kept).toBeLessThan(foggy.farTrunks.count() * 0.8);
  });

  it("grows the tree in: more of it at every tick, all of it when no tick is given", () => {
    const calm = createScene({ cols: 112, rows: 22, seed: 12, mood: "wind" });
    const still: Scene = { ...calm, mood: "night" };
    const leaves = (tick?: number): number => compose(still, { time: 0, tick }).grid.filter((cell) => cell?.kind === "leaf").length;
    expect(leaves(0)).toBe(0);
    expect(leaves(calm.tree.duration / 2)).toBeGreaterThan(0);
    expect(leaves(calm.tree.duration / 2)).toBeLessThan(leaves());
    expect(leaves(calm.tree.duration)).toBe(leaves());
    expect(leaves()).toBe(calm.tree.leaves.length);

    // Leaves hide the wood behind them, so the wood is counted on a bare tree.
    const bare: Scene = { ...still, tree: { ...calm.tree, leaves: [] } };
    const wood = (tick?: number): number => compose(bare, { time: 0, tick }).wood.count();
    expect(wood(0)).toBeLessThan(wood(calm.tree.duration / 4));
    expect(wood(calm.tree.duration / 4)).toBeLessThan(wood(calm.tree.duration / 2));
    expect(wood(calm.tree.duration / 2)).toBeLessThanOrEqual(wood());
    expect(wood(calm.tree.duration)).toBe(wood());
    expect(wood()).toBe(calm.tree.wood.filter((dot) => dot.ink).length);
    // The forest is there from the first frame.
    expect(compose(still, { time: 0, tick: 0 }).forest.count()).toBeGreaterThan(500);
  });

  it("draws the same wood whether it is kept from before or worked out afresh", () => {
    let compared = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const built = createScene({ cols: 112, rows: 22, seed, mood: "wind" });
      const still: Scene = { ...built, mood: "night" };
      const last = Math.max(...built.tree.wood.map((dot) => dot.order));
      // Just short of fully grown: every dot of wood is out, but the kept drawing is not used yet.
      if (last >= built.tree.duration) continue;
      const leaves = { ...still, tree: { ...built.tree, leaves: [] } };
      const fresh = compose(leaves, { time: 0, tick: (last + built.tree.duration) / 2 });
      const kept = compose(leaves, { time: 0 });
      expect(fresh.wood.toText()).toBe(kept.wood.toText());
      expect(fresh.forest.toText()).toBe(kept.forest.toText());
      expect(fresh.solid.toText()).toBe(kept.solid.toText());
      compared += 1;
    }
    expect(compared).toBeGreaterThan(6);
  });

  it("keeps every layer out of the cells that hold a character", () => {
    for (const mood of MOODS) {
      const built = createScene({ cols: 112, rows: 22, seed: 12, mood });
      for (const time of [0.4, 2.3, 7.9]) {
        const made = compose(built, { time });
        let glyphs = 0;
        const problems: string[] = [];
        for (let index = 0; index < made.grid.length; index++) {
          const cell = made.grid[index];
          if (Boolean(cell) !== (made.cover[index] === 1)) problems.push(`cover and grid disagree at ${index}`);
          if (!cell) continue;
          glyphs += 1;
          if (cell.y * built.cols + cell.x !== index) problems.push(`glyph in the wrong slot at ${index}`);
          for (const layer of ["forest", "wood", "sky", "sparks"] as const) {
            if (made[layer].cells[index] !== 0) problems.push(`${layer} draws under the ${cell.kind} at ${cell.x},${cell.y}`);
          }
        }
        expect(problems).toEqual([]);
        // Fog takes a good many of them away; there are always some.
        expect(glyphs).toBeGreaterThan(150);
      }
    }
  });

  it("puts the sky behind the trees and sparks in a pocket of dark in front of them", () => {
    for (const mood of ["night", "rain", "wind", "day"] as const) {
      const built = createScene({ cols: 112, rows: 22, seed: 12, mood });
      let sky = 0;
      let sparks = 0;
      for (let i = 0; i < 20; i++) {
        const made = compose(built, { time: i * 0.37 });
        sky += made.sky.count();
        sparks += made.sparks.count();
        // Nothing in the sky shows through a trunk, or within a dot of one.
        expect(shared(made.sky, made.solid)).toBe(0);
        // No other dot touches a spark.
        const pocket = made.sparks.halo();
        expect(shared(made.wood, pocket)).toBe(0);
        expect(shared(made.forest, pocket)).toBe(0);
        expect(shared(made.sky, pocket)).toBe(0);
      }
      if (mood !== "day") expect(sky).toBeGreaterThan(1000);
      if (mood === "night" || mood === "day") expect(sparks).toBeGreaterThan(100);
      else expect(sparks).toBe(0);
    }
  });

  it("shows most of the moon, and stars that twinkle", () => {
    const night = createScene({ cols: 112, rows: 22, seed: 12, mood: "night" });
    const made = compose(night, { time: 0 });
    expect(shared(made.sky, night.moon!.ink)).toBeGreaterThan(night.moon!.ink.count() / 2);
    const starlight = (time: number): number => compose({ ...night, moon: null }, { time }).sky.count();
    const counts = new Set([0, 0.7, 1.4, 2.1, 2.8, 3.5].map(starlight));
    expect(counts.size).toBeGreaterThan(2);
    expect(Math.min(...counts)).toBeGreaterThan(night.stars.length / 3);
    // At its brightest a star is a cross of five, so there can be more dots than stars.
    const most = Math.max(...Array.from({ length: 40 }, (_, i) => starlight(i * 0.31)));
    expect(most).toBeGreaterThan(night.stars.length * 0.7);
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

  it("hides a fairy behind the middle tree only, never behind the forest", () => {
    const day = createScene({ cols: 112, rows: 22, seed: 12, mood: "day" });
    let shownOverForest = 0;
    let hiddenByTree = 0;
    for (let i = 0; i < 200; i++) {
      const time = i * 0.17;
      const { grid } = compose(day, { time });
      const leaves = new Set(day.tree.leaves.map((leaf) => leaf.y * day.cols + leaf.x));
      const flock = weatherAt(day, time).cells;
      for (const body of flock.filter((cell) => cell.ch === "i")) {
        expect(body.behind).toBe("tree");
        const cells = flock.filter((cell) => cell.group === body.group).map((cell) => cell.y * day.cols + cell.x);
        // Two fairies crossing share cells for a moment; which one is seen there says nothing here.
        if (flock.some((cell) => cell.group !== body.group && cells.includes(cell.y * day.cols + cell.x))) continue;
        const treeInFront = !body.front && cells.some((index) => leaves.has(index) || day.tree.trunkCells[index] === 1);
        const shown = grid[body.y * day.cols + body.x]?.kind === "fairy";
        expect(shown).toBe(!treeInFront);
        if (treeInFront) hiddenByTree += 1;
        // On the far side of its orbit, over a forest trunk, it is still there.
        else if (!body.front && cells.some((index) => day.woodCells[index] === 1)) shownOverForest += 1;
      }
    }
    expect(hiddenByTree).toBeGreaterThan(20);
    expect(shownOverForest).toBeGreaterThan(5);
  });

  it("hides a creature behind the trees when a trunk or a leaf is in the way", () => {
    const windy = createScene({ cols: 112, rows: 22, seed: 12, mood: "wind" });
    const leafy = new Set<number>();
    let loose = 0;
    for (let i = 0; i < 40; i++) {
      const { grid } = compose(windy, { time: i * 0.29 });
      for (const cell of grid) {
        if (!cell) continue;
        const index = cell.y * windy.cols + cell.x;
        if (cell.kind !== "gust") leafy.add(index);
        else {
          loose += 1;
          // A leaf in the air is never drawn over a trunk.
          expect(windy.woodCells[index]).toBe(0);
        }
      }
    }
    expect(loose).toBeGreaterThan(300);
    expect(leafy.size).toBeGreaterThan(300);
  });

  it("moves the leaves in the wind and leaves the wood where it is", () => {
    const windy = createScene({ cols: 112, rows: 22, seed: 12, mood: "wind" });
    const where = (time: number, kind: string): string =>
      compose(windy, { time })
        .grid.filter((cell) => cell?.kind === kind)
        .map((cell) => `${cell!.x},${cell!.y}`)
        .join(" ");
    expect(where(1, "leaf")).not.toBe(where(1.8, "leaf"));
    expect(where(1, "bush")).not.toBe(where(1.8, "bush"));
    // Grass leans where it stands.
    const blades = (time: number) => compose(windy, { time }).grid.filter((cell) => cell?.kind === "grass");
    expect(blades(1).map((cell) => cell!.x)).toEqual(blades(1.8).map((cell) => cell!.x));
    expect(blades(1).map((cell) => cell!.ch)).not.toEqual(blades(1.8).map((cell) => cell!.ch));

    // A cell of wood is drawn whole or is hidden by a leaf: where two moments both show it, it is the same.
    const early = compose(windy, { time: 1 });
    const late = compose(windy, { time: 1.8 });
    let steady = 0;
    for (const layer of ["wood", "forest"] as const) {
      for (let i = 0; i < early[layer].cells.length; i++) {
        const a = early[layer].cells[i];
        const b = late[layer].cells[i];
        if (a === 0 || b === 0) continue;
        expect(b).toBe(a);
        steady += 1;
      }
    }
    expect(steady).toBeGreaterThan(400);

    // A leaf the wind has moved never lands on a trunk.
    const home = new Set<string>();
    for (const cell of windy.scenery) home.add(`${cell.x},${cell.y}`);
    for (const leaf of windy.tree.leaves) home.add(`${leaf.x},${leaf.y}`);
    for (const moment of [early, late]) {
      for (const cell of moment.grid) {
        if (!cell || (cell.kind !== "leaf" && cell.kind !== "bush")) continue;
        if (windy.woodCells[cell.y * windy.cols + cell.x]) expect(home.has(`${cell.x},${cell.y}`)).toBe(true);
      }
    }
  });

  it("moves nothing in the forest when there is no wind", () => {
    const built = createScene({ cols: 112, rows: 22, seed: 12, mood: "wind" });
    const still: Scene = { ...built, mood: "night" };
    const early = compose(still, { time: 1 });
    const late = compose(still, { time: 1.8 });
    expect(late.grid).toEqual(early.grid);
    // Fireflies pass in front of the wood; away from them it does not change.
    let steady = 0;
    for (let i = 0; i < early.forest.cells.length; i++) {
      if (early.sparks.cells[i] || late.sparks.cells[i]) continue;
      if (early.forest.cells[i] === late.forest.cells[i] && early.forest.cells[i] !== 0) steady += 1;
    }
    expect(steady).toBeGreaterThan(300);
  });

  it("lets the fog take trees away, the far ones first", () => {
    const foggy = createScene({ cols: 112, rows: 22, seed: 12, mood: "fog" });
    const clear: Scene = { ...foggy, mood: "wind" };
    const inFog = compose(foggy, { time: 4 });
    const inClear = compose(clear, { time: 4 });
    expect(inFog.fog).not.toBeNull();
    expect(inClear.fog).toBeNull();

    const forestKept = inFog.forest.count() / inClear.forest.count();
    const treeKept = inFog.wood.count() / inClear.wood.count();
    expect(forestKept).toBeLessThan(0.9);
    expect(treeKept).toBeLessThan(1);
    expect(treeKept).toBeGreaterThan(forestKept);

    const count = (made: typeof inFog, kinds: string[]): number => made.grid.filter((cell) => cell && kinds.includes(cell.kind)).length;
    expect(count(inFog, ["leaf"])).toBeLessThan(clear.tree.leaves.length);
    expect(count(inFog, ["leaf"]) / clear.tree.leaves.length).toBeGreaterThan(count(inFog, ["bush"]) / clear.scenery.filter((cell) => cell.kind === "bush").length);

    // Where the fog has taken a trunk, the landscape is let back in.
    expect(inFog.solid.count()).toBeLessThan(inClear.solid.count());
    // The fog drifts, so what it hides changes.
    expect(compose(foggy, { time: 30 }).forest.toText()).not.toBe(inFog.forest.toText());
  });

  it("renders every layer of a frame, the same each time", () => {
    const input = { time: 3, pointer: { x: 10, y: 4 }, clicks: [{ x: 20, y: 8, age: 0.3 }] };
    for (const mood of MOODS) {
      const built = createScene({ cols: 49, rows: 18, seed: 5, mood });
      const frame = renderFrame(built, input);
      expect(Object.keys(frame).sort()).toEqual(["festive", "field", "forest", "glyphs", "light", "sky", "sparks", "wood"]);
      // An ordinary day: the layer an occasion draws in has nothing in it.
      expect(frame.festive).toBe("\n".repeat(17));
      for (const layer of ["field", "light", "sky", "forest", "wood", "sparks"] as const) {
        expect(frame[layer]).toMatch(BRAILLE_ROWS);
        const lines = frame[layer].split("\n");
        expect(lines).toHaveLength(18);
        expect(lines.every((line) => line.length <= 49)).toBe(true);
      }
      expect(frame.glyphs.split("\n")).toHaveLength(18);
      expect(frame.glyphs).toContain('class="k-leaf"');
      expect(frame.glyphs).toContain('class="k-bush"');
      // Wood is dots now: no character of the tree is a trunk.
      expect(frame.glyphs).not.toContain('class="k-trunk"');
      expect(frame.field.length).toBeGreaterThan(200);
      expect(frame.forest.replace(/[\u2800\n]/g, "").length).toBeGreaterThan(20);
      expect(frame.wood.replace(/[\u2800\n]/g, "").length).toBeGreaterThan(10);
      expect(frame.light.replace(/[\u2800\n]/g, "").length).toBeGreaterThan(5);
      expect(renderFrame(built, input)).toEqual(frame);
      // Without a pointer or a click there is no light layer at all.
      expect(renderFrame(built, { time: 3 }).light).toBe("\n".repeat(17));
    }
    const frame = (mood: Mood) => renderFrame(createScene({ cols: 112, rows: 22, seed: 5, mood }), { time: 3 });
    const dots = (text: string): number => text.replace(/[\u2800\n]/g, "").length;
    expect(frame("day").glyphs).toContain('class="k-fairy"');
    expect(frame("rain").glyphs).toContain('class="k-frog"');
    expect(frame("wind").glyphs).toContain('class="k-gust"');
    expect(dots(frame("night").sky)).toBeGreaterThan(40);
    expect(dots(frame("night").sparks)).toBeGreaterThan(3);
    expect(dots(frame("rain").sky)).toBeGreaterThan(100);
    expect(dots(frame("wind").sky)).toBeGreaterThan(20);
    expect(dots(frame("fog").sky) + dots(frame("fog").sparks)).toBe(0);
  });

  it("keeps the landscape and the visitor's light out of the wood, the moon and the sparks", () => {
    const night = createScene({ cols: 112, rows: 22, seed: 12, mood: "night" });
    const input = { time: 2, pointer: { x: 30, y: 6 }, clicks: [{ x: 60, y: 10, age: 0.5 }] };
    const made = compose(night, input);
    const frame = renderFrame(night, input);
    const read = (text: string): DotCanvas => {
      const canvas = new DotCanvas(night.cols, night.rows);
      text.split("\n").forEach((line, row) => {
        for (let col = 0; col < line.length; col++) canvas.cells[row * night.cols + col] = line.charCodeAt(col) - 0x2800;
      });
      return canvas;
    };
    for (const layer of [read(frame.field), read(frame.light)]) {
      expect(layer.count()).toBeGreaterThan(100);
      expect(shared(layer, made.solid)).toBe(0);
      expect(shared(layer, night.moon!.disc)).toBe(0);
      expect(shared(layer, made.sparks.halo())).toBe(0);
      for (let i = 0; i < made.cover.length; i++) if (made.cover[i]) expect(layer.cells[i]).toBe(0);
    }
  });
});
