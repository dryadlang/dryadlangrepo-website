import { describe, expect, it } from "vitest";
import {
  CLICK_MEMORY,
  COLUMN,
  fright,
  RING_ROWS_PER_SECOND,
  RIPPLE_LIFE,
  rowsApart,
  sinceReached,
  smoothstep,
  type Click,
} from "../src/lib/ascii/clicks";
import { DOTS_X, DOTS_Y } from "../src/lib/ascii/dots";
import { Flow } from "../src/lib/ascii/flow";
import { compose, createScene, fogLevels, lightLevels, renderFrame, type Scene } from "../src/lib/ascii/scene";
import {
  FROG_SCARE_REACH,
  REGROW_SECONDS,
  STARTLE_REACH,
  TEAR_REACH,
  tornLeaf,
  weatherAt,
  type Mood,
  type WeatherContext,
} from "../src/lib/ascii/weather";

const FRAME = 1 / 13;

function context(mood: Mood, cols = 112, rows = 22): WeatherContext {
  return { cols, rows, ground: rows - 2, seed: 9, mood, canopy: { x: cols / 2, y: 7, rx: 20, ry: 4 }, trunkX: Math.round(cols / 2) };
}

/** The pointer crossing the scene from left to right along one row, at a walking pace. */
function sweep(flow: Flow, row: number, from = 20, to = 60, perFrame = 4): void {
  for (let x = from + perFrame; x <= to; x += perFrame) flow.step(FRAME, { x, y: row, vx: perFrame / FRAME, vy: 0 });
}

function range(field: Float32Array): { low: number; high: number } {
  let low = Infinity;
  let high = -Infinity;
  for (const value of field) {
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  return { low, high };
}

describe("clicks", () => {
  it("measures distance as it looks on screen: a column is narrower than a row is tall", () => {
    expect(COLUMN).toBeLessThan(1);
    expect(rowsApart(0, 0, 10, 0)).toBeCloseTo(10 * COLUMN, 6);
    expect(rowsApart(0, 0, 0, 5)).toBe(5);
    expect(rowsApart(3, 4, 13, 12)).toBeCloseTo(rowsApart(13, 12, 3, 4), 6);
    expect(rowsApart(7, 7, 7, 7)).toBe(0);
  });

  it("knows when the ring of a click gets to a cell", () => {
    expect(RING_ROWS_PER_SECOND).toBe(9);
    const click: Click = { x: 20, y: 10, age: 1 };
    // Where it was clicked, the ring passed the moment it started.
    expect(sinceReached(click, 20, 10)).toBe(1);
    // Nine rows off, a second later.
    expect(sinceReached(click, 20, 19)).toBeCloseTo(0, 6);
    expect(sinceReached(click, 20, 1)).toBeCloseTo(0, 6);
    expect(sinceReached(click, 20 + 9 / COLUMN, 10)).toBeCloseTo(0, 6);
    // Further than that it is still on its way.
    expect(sinceReached(click, 60, 10)).toBeLessThan(0);
  });

  it("forgets a click only after its ring is long gone", () => {
    expect(CLICK_MEMORY).toBeGreaterThan(RIPPLE_LIFE * 3);
  });

  it("eases between 0 and 1", () => {
    expect(smoothstep(-2)).toBe(0);
    expect(smoothstep(0)).toBe(0);
    expect(smoothstep(0.5)).toBe(0.5);
    expect(smoothstep(1)).toBe(1);
    expect(smoothstep(7)).toBe(1);
    expect(smoothstep(0.25)).toBeLessThan(0.25);
    expect(smoothstep(0.75)).toBeGreaterThan(0.75);
  });

  it("shapes a fright: a bolt that gathers speed, a while away, a slow return", () => {
    // Out in one second, away until three, back by five.
    const at = (since: number): number => fright(since, 1, 3, 2);
    expect(at(-1)).toBe(0);
    expect(at(0)).toBe(0);
    // It sets off slowly: a tenth of the time covers a hundredth of the way.
    expect(at(0.1)).toBeCloseTo(0.01, 6);
    expect(at(0.5)).toBeCloseTo(0.25, 6);
    expect(at(1)).toBe(1);
    expect(at(2)).toBe(1);
    expect(at(3)).toBe(1);
    expect(at(4)).toBeCloseTo(0.5, 6);
    expect(at(5)).toBe(0);
    expect(at(60)).toBe(0);
    // Always between nothing and all the way, and never jumping.
    let before = 0;
    for (let since = 0; since <= 6; since += 0.02) {
      const now = at(since);
      expect(now).toBeGreaterThanOrEqual(0);
      expect(now).toBeLessThanOrEqual(1);
      expect(Math.abs(now - before)).toBeLessThan(0.05);
      before = now;
    }
    // A slower bolt covers less ground in the same time.
    expect(fright(0.4, 2, 3, 2)).toBeLessThan(fright(0.4, 1, 3, 2));
  });
});

describe("flow", () => {
  it("starts still, and stays still until something stirs it", () => {
    const flow = new Flow(40, 12);
    expect(flow.moving).toBe(false);
    for (let i = 0; i < 5; i++) flow.step(FRAME, null);
    expect(flow.moving).toBe(false);
    for (const field of [flow.ux, flow.uy, flow.shiftX, flow.shiftY, flow.gap]) {
      expect(field).toHaveLength(40 * 12);
      expect(range(field)).toEqual({ low: 0, high: 0 });
    }
    // No time passing is no change, pointer or not.
    flow.step(0, { x: 20, y: 6, vx: 30, vy: 0 });
    flow.step(-1, { x: 20, y: 6, vx: 30, vy: 0 });
    expect(flow.moving).toBe(false);
  });

  it("clears the fog round a pointer that is holding still, and moves no air", () => {
    const flow = new Flow(112, 22);
    for (let i = 0; i < 20; i++) flow.step(FRAME, { x: 56, y: 10, vx: 0, vy: 0 });
    expect(flow.moving).toBe(true);
    expect(flow.gap[10 * 112 + 56]).toBeGreaterThan(0.8);
    expect(flow.gap[10 * 112 + 58]).toBeGreaterThan(0.3);
    // A few rows off, nothing.
    expect(flow.gap[10 * 112 + 68]).toBe(0);
    expect(flow.gap[3 * 112 + 56]).toBe(0);
    // It pushes nothing ahead of it, because it is not going anywhere.
    expect(range(flow.gap).low).toBe(0);
    expect(range(flow.ux)).toEqual({ low: 0, high: 0 });
    expect(range(flow.shiftX)).toEqual({ low: 0, high: 0 });
  });

  it("leaves a clear wake behind a moving pointer and heaps the fog ahead of it and to its sides", () => {
    const flow = new Flow(112, 22);
    sweep(flow, 10);
    const gap = (x: number, y: number): number => flow.gap[y * 112 + x];
    // Clear where it has been, clearest where it is.
    expect(gap(40, 10)).toBeGreaterThan(0.4);
    expect(gap(60, 10)).toBeGreaterThan(gap(40, 10));
    // Heaped up in front of it.
    expect(gap(67, 10)).toBeLessThan(-0.2);
    // And in a bank along either side of the wake, much the same on both.
    expect(gap(44, 6)).toBeLessThan(-0.1);
    expect(gap(44, 14)).toBeLessThan(-0.1);
    expect(gap(44, 6)).toBeCloseTo(gap(44, 14), 1);
    // Nothing is pushed out behind where it started, and nothing far away is touched.
    expect(Math.abs(gap(12, 10))).toBeLessThan(0.02);
    expect(gap(100, 3)).toBe(0);
    expect(range(flow.gap).low).toBeGreaterThanOrEqual(-1);
    expect(range(flow.gap).high).toBeLessThanOrEqual(1);
  });

  it("drags the air along, and the air curls back round like a fluid", () => {
    const flow = new Flow(112, 22);
    sweep(flow, 10);
    const ux = (x: number, y: number): number => flow.ux[y * 112 + x];
    const uy = (x: number, y: number): number => flow.uy[y * 112 + x];
    // With the pointer along its path.
    expect(ux(50, 10)).toBeGreaterThan(5);
    // And back the other way well above and below it: air does not pile up.
    expect(ux(50, 4)).toBeLessThan(-0.1);
    expect(ux(50, 16)).toBeLessThan(-0.1);
    // Ahead of the pointer it parts, up above the path and down below it.
    expect(uy(64, 7)).toBeLessThan(-0.5);
    expect(uy(64, 13)).toBeGreaterThan(0.5);
    // Behind, it closes in again.
    expect(uy(30, 7)).toBeGreaterThan(0.2);
    expect(uy(30, 13)).toBeLessThan(-0.2);
    // The fog rides the air: along the path it has been carried forward.
    expect(flow.shiftX[10 * 112 + 50]).toBeGreaterThan(2);
    // Near enough mirror images above and below, since the push was level.
    expect(Math.abs(uy(64, 7) + uy(64, 13))).toBeLessThan(0.3);
  });

  it("works the same way whichever way the pointer goes", () => {
    const down = new Flow(60, 30);
    for (let y = 6; y <= 20; y += 2) down.step(FRAME, { x: 30, y, vx: 0, vy: 2 / FRAME });
    expect(down.uy[14 * 60 + 30]).toBeGreaterThan(3);
    expect(down.gap[14 * 60 + 30]).toBeGreaterThan(0.4);
    expect(down.gap[24 * 60 + 30]).toBeLessThan(-0.2);
    expect(down.shiftY[14 * 60 + 30]).toBeGreaterThan(1);

    const left = new Flow(112, 22);
    for (let x = 80; x >= 40; x -= 4) left.step(FRAME, { x, y: 10, vx: -4 / FRAME, vy: 0 });
    expect(left.ux[10 * 112 + 50]).toBeLessThan(-5);
    expect(left.gap[10 * 112 + 34]).toBeLessThan(-0.2);
    expect(left.shiftX[10 * 112 + 50]).toBeLessThan(-2);
  });

  it("is the same every time for the same pointer", () => {
    const one = new Flow(112, 22);
    const other = new Flow(112, 22);
    sweep(one, 10);
    sweep(other, 10);
    expect(other.gap).toEqual(one.gap);
    expect(other.ux).toEqual(one.ux);
    expect(other.shiftY).toEqual(one.shiftY);
  });

  it("keeps a wild pointer within bounds, even in a corner", () => {
    const flow = new Flow(112, 22);
    flow.step(FRAME, { x: 0, y: 0, vx: 99999, vy: -99999 });
    flow.step(FRAME, { x: 111, y: 21, vx: -99999, vy: 99999 });
    flow.step(FRAME, { x: -40, y: 300, vx: 50, vy: 50 });
    for (let i = 0; i < 30; i++) flow.step(FRAME, { x: 56 + Math.sin(i) * 50, y: 10 + Math.cos(i * 1.7) * 9, vx: Math.cos(i) * 900, vy: Math.sin(i * 3) * 400 });
    for (const field of [flow.ux, flow.uy, flow.shiftX, flow.shiftY, flow.gap]) {
      for (const value of field) expect(Number.isFinite(value)).toBe(true);
    }
    // No faster than half the fastest a pointer is taken to go, give or take what pressure adds.
    expect(Math.max(-range(flow.ux).low, range(flow.ux).high)).toBeLessThan(90);
    expect(Math.max(-range(flow.uy).low, range(flow.uy).high)).toBeLessThan(40);
    expect(Math.max(-range(flow.shiftX).low, range(flow.shiftX).high)).toBeLessThanOrEqual(14);
    expect(Math.max(-range(flow.shiftY).low, range(flow.shiftY).high)).toBeLessThanOrEqual(6);
    expect(range(flow.gap).low).toBeGreaterThanOrEqual(-1);
    expect(range(flow.gap).high).toBeLessThanOrEqual(1);
  });

  it("dies down once the pointer has gone, and comes to rest exactly", () => {
    const flow = new Flow(112, 22);
    sweep(flow, 10);
    const wake = flow.gap[10 * 112 + 40];
    let frames = 0;
    while (flow.moving && frames < 400) {
      flow.step(FRAME, null);
      frames += 1;
      if (frames === 13) {
        // A second on, the fog is closing in but has not closed.
        expect(flow.gap[10 * 112 + 40]).toBeLessThan(wake);
        expect(flow.gap[10 * 112 + 40]).toBeGreaterThan(0.1);
      }
    }
    const seconds = frames * FRAME;
    expect(seconds).toBeGreaterThan(3);
    expect(seconds).toBeLessThan(15);
    for (const field of [flow.ux, flow.uy, flow.shiftX, flow.shiftY, flow.gap]) expect(range(field)).toEqual({ low: 0, high: 0 });
    // After that a step costs nothing and changes nothing.
    flow.step(FRAME, null);
    expect(flow.moving).toBe(false);
  });

  it("can be put back to untouched fog at once", () => {
    const flow = new Flow(112, 22);
    sweep(flow, 10);
    flow.still();
    expect(flow.moving).toBe(false);
    expect(range(flow.gap)).toEqual({ low: 0, high: 0 });
    expect(range(flow.ux)).toEqual({ low: 0, high: 0 });
  });
});

describe("fog and the pointer", () => {
  const scene = createScene({ cols: 112, rows: 22, seed: 12, mood: "fog" });
  // The row where the fog is thickest along the stretch the pointer will cross.
  const plain = fogLevels(scene, 4);
  let row = 2;
  const thickness = (y: number): number => {
    let sum = 0;
    for (let x = 24; x <= 56; x++) sum += plain[y * 112 + x];
    return sum;
  };
  for (let y = 3; y < scene.ground - 3; y++) if (thickness(y) > thickness(row)) row = y;
  const stirred = new Flow(112, 22);
  sweep(stirred, row);

  it("leaves the fog alone until it is stirred", () => {
    expect(thickness(row)).toBeGreaterThan(8);
    expect(fogLevels(scene, 4, new Flow(112, 22))).toEqual(plain);
    expect(fogLevels(scene, 4, null)).toEqual(plain);
    // A flow that belongs to a scene of another size is not this scene's.
    const other = new Flow(49, 18);
    sweep(other, 8, 10, 30);
    expect(fogLevels(scene, 4, other)).toEqual(plain);
  });

  it("thins the fog in the wake and thickens it where it was pushed", () => {
    const fog = fogLevels(scene, 4, stirred);
    let wake = 0;
    let before = 0;
    for (let x = 28; x <= 56; x++) {
      wake += fog[row * 112 + x];
      before += plain[row * 112 + x];
    }
    expect(wake).toBeLessThan(before * 0.6);
    // Ahead of the pointer there is more fog than the weather put there.
    let heaped = 0;
    let was = 0;
    for (let x = 64; x <= 68; x++) {
      heaped += fog[row * 112 + x];
      was += plain[row * 112 + x];
    }
    expect(heaped).toBeGreaterThan(was + 0.5);
    for (const value of fog) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
    // Far from the pointer it is the fog it always was.
    expect(fog[2 * 112 + 100]).toBe(plain[2 * 112 + 100]);
  });

  it("lets the trees show through where the pointer has parted the fog", () => {
    const hidden = compose(scene, { time: 4 });
    const parted = compose(scene, { time: 4, flow: stirred });
    // What stands in the wake: glyphs and dots of wood in the cells the pointer crossed.
    const standing = (made: typeof hidden): number => {
      let total = 0;
      for (let y = row - 1; y <= row + 1; y++) {
        for (let x = 28; x <= 58; x++) {
          const index = y * 112 + x;
          if (made.grid[index]) total += 4;
          for (const layer of [made.forest, made.wood]) {
            let bits = layer.cells[index];
            while (bits) {
              bits &= bits - 1;
              total += 1;
            }
          }
        }
      }
      return total;
    };
    expect(standing(parted)).toBeGreaterThan(standing(hidden));
    // And the air there is clearer: fewer dots in the landscape, even though the
    // hairline trunks at the back, which thick fog hides, are showing again.
    const dots = (text: string): number => {
      let total = 0;
      text.split("\n").forEach((line, y) => {
        if (y < row - 1 || y > row + 1) return;
        for (let x = 28; x <= Math.min(58, line.length - 1); x++) {
          let bits = line.charCodeAt(x) - 0x2800;
          while (bits > 0) {
            bits &= bits - 1;
            total += 1;
          }
        }
      });
      return total;
    };
    const clear = renderFrame(scene, { time: 4, flow: stirred }).field;
    const thick = renderFrame(scene, { time: 4 }).field;
    expect(dots(clear)).toBeLessThan(dots(thick) * 0.8);
  });

  it("is only fog that flows: the same stirring does nothing to a clear day", () => {
    const day: Scene = { ...scene, mood: "day" };
    expect(renderFrame(day, { time: 4, flow: stirred })).toEqual(renderFrame(day, { time: 4 }));
  });
});

describe("clicks and fairies", () => {
  const ctx = context("day");
  const near: Click = { x: 56, y: 8, age: 0 };
  const bodies = (time: number, clicks: readonly Click[]) => weatherAt(ctx, time, clicks).cells.filter((cell) => cell.ch === "i");

  it("changes nothing when there are no clicks", () => {
    for (const time of [0.3, 4, 17.2]) {
      const plain = weatherAt(ctx, time);
      const none = weatherAt(ctx, time, []);
      expect(none.cells).toEqual(plain.cells);
      expect(none.sparks.toText()).toBe(plain.sparks.toText());
    }
  });

  it("sends every fairy near the click out of the frame, then lets them drift back", () => {
    for (const start of [3, 11.7, 40.1]) {
      expect(bodies(start, [])).toHaveLength(5);
      // The moment of the click nothing has moved yet.
      expect(weatherAt(ctx, start, [near]).cells).toEqual(weatherAt(ctx, start).cells);
      // Two seconds on they have all gone.
      for (const age of [2, 2.5, 3]) expect(bodies(start + age, [{ ...near, age }])).toHaveLength(0);
      // And by the time the click is forgotten they are back where they would have been.
      const late = start + CLICK_MEMORY;
      expect(weatherAt(ctx, late, [{ ...near, age: CLICK_MEMORY }]).cells).toEqual(weatherAt(ctx, late).cells);
    }
  });

  it("bolts out to the side and up, never into the ground, the nearest first", () => {
    const start = 3;
    const calmAt = (age: number) => bodies(start + age, []);
    const fledAt = (age: number) => bodies(start + age, [{ ...near, age }]);
    // The moment after the click only the nearest have started.
    const first = fledAt(0.05);
    const still = calmAt(0.05);
    expect(first).toHaveLength(still.length);
    const moved = first.filter((cell, i) => cell.x !== still[i].x || cell.y !== still[i].y).length;
    expect(moved).toBeLessThan(5);

    let displaced = 0;
    for (let age = 0.1; age <= 0.9; age += 0.05) {
      const calm = new Map(calmAt(age).map((cell) => [cell.group, cell]));
      for (const cell of fledAt(age)) {
        const home = calm.get(cell.group)!;
        if (cell.x === home.x && cell.y === home.y) continue;
        displaced += 1;
        // Up, or level for the first instant; never lower than it would have been.
        expect(cell.y).toBeLessThanOrEqual(home.y);
        // And, once it is properly on its way, in plain sight, whichever side of the tree it was on.
        if (rowsApart(cell.x, cell.y, home.x, home.y) > 2) expect(cell.front).toBe(true);
      }
    }
    expect(displaced).toBeGreaterThan(5);
    // Some of them were behind the tree before.
    let behind = 0;
    for (let age = 0; age < 6; age += 0.3) behind += calmAt(age).filter((cell) => !cell.front).length;
    expect(behind).toBeGreaterThan(0);
  });

  it("leaves alone the fairies of a click that is right across a wide scene", () => {
    const wide = context("day", 260, 22);
    const far: Click = { x: 0, y: 21, age: 0.8 };
    expect(rowsApart(far.x, far.y, wide.canopy.x - 30, wide.canopy.y)).toBeGreaterThan(STARTLE_REACH);
    // Fairies circle the middle; the click is in a corner.
    expect(weatherAt(wide, 5, [far]).cells).toEqual(weatherAt(wide, 5).cells);
    // On a scene of ordinary width, a click in the corner still sends off the ones on that side.
    const corner: Click = { x: 0, y: 19, age: 2.5 };
    expect(bodies(13, [corner]).length).toBeLessThan(bodies(13, []).length);
  });

  it("takes their dust with them, out past where they ever fly", () => {
    const start = 3;
    // The widest any orbit gets, in dots either side of the middle, and the highest.
    const widest = (Math.min(ctx.canopy.rx * 1.15 + 4, ctx.cols / 2 - 2) + 2) * DOTS_X;
    const middle = ctx.canopy.x * DOTS_X;
    const highest = (ctx.canopy.y - 0.4 * ctx.canopy.ry * 1.6 - 2) * DOTS_Y - 2;
    const beyond = (clicks: readonly Click[], age: number): number => {
      const weather = weatherAt(ctx, start + age, clicks);
      let total = 0;
      for (const canvas of [weather.sparks, weather.sky]) {
        canvas.each((x, y) => {
          if (Math.abs(x - middle) > widest || y < highest) total += 1;
        });
      }
      return total;
    };
    let streaked = 0;
    for (let age = 0.3; age <= 0.9; age += 0.1) {
      expect(beyond([], age)).toBe(0);
      streaked += beyond([{ ...near, age }], age);
    }
    expect(streaked).toBeGreaterThan(5);
  });

  it("adds up two frights and still brings them home", () => {
    const start = 8;
    const two: Click[] = [
      { x: 50, y: 9, age: 1.5 },
      { x: 62, y: 6, age: 0.4 },
    ];
    expect(bodies(start, two).length).toBeLessThan(5);
    for (const cell of weatherAt(ctx, start, two).cells) {
      expect(Number.isFinite(cell.x) && Number.isFinite(cell.y)).toBe(true);
    }
    const late = start + CLICK_MEMORY;
    const old = two.map((click) => ({ ...click, age: click.age + CLICK_MEMORY }));
    expect(weatherAt(ctx, late, old).cells).toEqual(weatherAt(ctx, late).cells);
  });
});

describe("clicks and frogs", () => {
  const ctx = context("rain");
  const frogsAt = (time: number, clicks: readonly Click[]) => weatherAt(ctx, time, clicks).cells;
  /** Left column and feet row of each frog, from the first cell of its body. */
  const spots = (time: number, clicks: readonly Click[]): { x: number; y: number }[] => {
    const cells = frogsAt(time, clicks);
    const out: { x: number; y: number }[] = [];
    for (let i = 1; i < cells.length; i += 8) out.push({ x: cells[i].x, y: cells[i].y });
    return out;
  };

  it("makes the frogs the ring reaches leap, wide-eyed, and never toward the click", () => {
    const start = 20;
    const click: Click = { x: 40, y: 19, age: 0 };
    const calm = spots(start, []);
    const scared = calm.map((spot) => rowsApart(click.x, click.y, spot.x + 2, spot.y) < FROG_SCARE_REACH - 2);
    expect(scared.filter(Boolean).length).toBeGreaterThan(1);
    expect(scared.filter((yes) => !yes).length).toBeGreaterThan(1);

    const highest = calm.map(() => 0);
    const stared = calm.map(() => false);
    for (let age = 0; age <= 2.4; age += 0.05) {
      const time = start + age;
      const cells = frogsAt(time, [{ ...click, age }]);
      const now = spots(time, [{ ...click, age }]);
      const routine = spots(time, []);
      now.forEach((spot, i) => {
        highest[i] = Math.max(highest[i], ctx.ground - 1 - spot.y);
        if (cells[i * 8 + 2].ch === "O") stared[i] = true;
        // Whatever it does, it does not come closer than its routine would have brought it.
        const side = routine[i].x + 2 >= click.x ? 1 : -1;
        if (scared[i]) expect((spot.x - routine[i].x) * side).toBeGreaterThanOrEqual(-1);
        // A frog out of reach goes on as before.
        else if (rowsApart(click.x, click.y, calm[i].x + 2, calm[i].y) > FROG_SCARE_REACH + 3) expect(spot).toEqual(routine[i]);
      });
    }
    scared.forEach((yes, i) => {
      if (!yes) return;
      // Higher than it ever hops on its own.
      expect(highest[i]).toBeGreaterThanOrEqual(3);
      expect(stared[i]).toBe(true);
    });
    // Before the ring gets to it, a frog has not noticed.
    const early = frogsAt(start + 0.02, [{ ...click, age: 0.02 }]);
    expect(early.filter((cell) => cell.ch === "O")).toHaveLength(0);
  });

  it("keeps every frog whole, on the ground, in the frame and off its neighbours and the roots", () => {
    const problems: string[] = [];
    const clicksAt = [
      { x: 10, y: 19 },
      { x: 34, y: 18 },
      { x: 56, y: 19 },
      { x: 57, y: 12 },
      { x: 80, y: 19 },
      { x: 111, y: 19 },
    ];
    for (const seed of [9, 31, 77]) {
      for (const [cols, rows] of [
        [112, 22],
        [49, 18],
      ]) {
        const scene = { ...context("rain", cols, rows), seed, trunkX: Math.round(cols / 2) + (seed % 5) - 2 };
        for (const place of clicksAt) {
          if (place.x >= cols) continue;
          for (let age = 0; age < 6; age += 0.11) {
            const time = 50 + age;
            const clicks: Click[] = [
              { ...place, y: rows - 3, age },
              { x: place.x + 9, y: rows - 4, age: age + 0.7 },
            ];
            const cells = weatherAt(scene, time, clicks).cells;
            const where = `seed ${seed} ${cols}x${rows} click ${place.x} age ${age.toFixed(2)}`;
            const count = Math.max(2, Math.round(cols / 14));
            if (cells.length !== count * 8) problems.push(`${where}: ${cells.length} cells`);
            const seen = new Set<string>();
            for (const cell of cells) {
              if (cell.kind !== "frog" || !cell.front) problems.push(`${where}: not a frog in front`);
              if (cell.x < 0 || cell.x >= cols) problems.push(`${where}: off the frame at ${cell.x}`);
              if (cell.y >= scene.ground || cell.y < scene.ground - 6) problems.push(`${where}: at row ${cell.y}`);
              const key = `${cell.x},${cell.y}`;
              if (seen.has(key)) problems.push(`${where}: two frogs at ${key}`);
              seen.add(key);
              if (cell.y === scene.ground - 1 && Math.abs(cell.x - scene.trunkX) <= 1) problems.push(`${where}: on the roots`);
            }
          }
        }
      }
    }
    expect(problems.slice(0, 5)).toEqual([]);
  });

  it("has them hop back, and forget", () => {
    const click: Click = { x: 40, y: 19, age: 0 };
    for (const start of [20, 33.3]) {
      // Somewhere in the middle of it they are not where they would have been.
      let displaced = false;
      for (let age = 0.5; age < 3; age += 0.25) {
        if (JSON.stringify(spots(start + age, [{ ...click, age }])) !== JSON.stringify(spots(start + age, []))) displaced = true;
      }
      expect(displaced).toBe(true);
      // The furthest frog it frightens hears of it late, so it is the last one home.
      for (const age of [6, 7.5, CLICK_MEMORY]) {
        expect(frogsAt(start + age, [{ ...click, age }])).toEqual(frogsAt(start + age, []));
      }
    }
  });

  it("does not bother the rain", () => {
    const click: Click = { x: 40, y: 19, age: 0.6 };
    expect(weatherAt(ctx, 20, [click]).sky.toText()).toBe(weatherAt(ctx, 20).sky.toText());
  });
});

describe("clicks and leaves in the wind", () => {
  const ctx = context("wind");
  const leaf = { x: 50, y: 6, ch: "@" };
  const on = (x: number, y: number, age: number): Click => ({ x, y, age });

  it("leaves a leaf where it grew when nobody has clicked near it", () => {
    expect(tornLeaf(ctx, leaf, [])).toBeNull();
    // Too far off, at any age.
    expect(rowsApart(80, 6, leaf.x, leaf.y)).toBeGreaterThan(TEAR_REACH);
    for (let age = 0; age < 8; age += 0.4) expect(tornLeaf(ctx, leaf, [on(80, 6, age)])).toBeNull();
    for (let age = 0; age < 8; age += 0.4) expect(tornLeaf(ctx, leaf, [on(50, 14, age)])).toBeNull();
  });

  it("takes a leaf under the click: thrown up, carried off downwind, gone, and grown back", () => {
    const click = (age: number): Click => on(50, 6, age);
    expect(tornLeaf(ctx, leaf, [click(0)])).toBeNull();

    let before = { x: leaf.x, y: leaf.y };
    let highest = leaf.y;
    let goneAt = -1;
    let backAt = -1;
    for (let age = 0.05; age < 9; age += 0.05) {
      const state = tornLeaf(ctx, leaf, [click(age)]);
      if (state === "gone") {
        if (goneAt < 0) goneAt = age;
        continue;
      }
      if (state === null) {
        backAt = age;
        break;
      }
      // Once it has left the frame it does not come back into it.
      expect(goneAt).toBe(-1);
      // Downwind, a step at a time: never back toward the tree, and no great leaps.
      expect(state.x).toBeGreaterThanOrEqual(before.x);
      expect(state.x - before.x).toBeLessThan(4);
      expect(state.y).toBeLessThan(ctx.ground);
      expect(state.y).toBeGreaterThanOrEqual(0);
      highest = Math.min(highest, state.y);
      before = state;
    }
    // It went up before it came down, and it travelled.
    expect(highest).toBeLessThan(leaf.y);
    expect(before.x).toBeGreaterThan(leaf.x + 20);
    expect(goneAt).toBeGreaterThan(1);
    expect(backAt).toBeGreaterThanOrEqual(REGROW_SECONDS);
    expect(backAt).toBeLessThanOrEqual(REGROW_SECONDS * 1.5 + 0.1);
    // And stays back.
    expect(tornLeaf(ctx, leaf, [click(CLICK_MEMORY)])).toBeNull();
  });

  it("is itself for an instant, then just something tumbling", () => {
    const first = tornLeaf(ctx, leaf, [on(50, 6, 0.1)]);
    const later = tornLeaf(ctx, leaf, [on(50, 6, 0.8)]);
    expect(first).toMatchObject({ ch: "@" });
    expect(later).not.toBeNull();
    expect(later).not.toBe("gone");
    expect([",", "'", "`", "~", "-"]).toContain((later as { ch: string }).ch);
  });

  it("takes most of the leaves round a click and fewer further out, the same ones each time", () => {
    const click = on(50, 8, 1);
    let nearTaken = 0;
    let nearAll = 0;
    let farTaken = 0;
    let farAll = 0;
    for (let y = 2; y <= 14; y++) {
      for (let x = 38; x <= 62; x++) {
        const apart = rowsApart(click.x, click.y, x, y);
        if (apart > TEAR_REACH) {
          expect(tornLeaf(ctx, { x, y, ch: "%" }, [click])).toBeNull();
          continue;
        }
        const taken = tornLeaf(ctx, { x, y, ch: "%" }, [click]) !== null;
        expect(tornLeaf(ctx, { x, y, ch: "%" }, [click]) !== null).toBe(taken);
        if (apart < TEAR_REACH * 0.5) {
          nearAll += 1;
          if (taken) nearTaken += 1;
        } else {
          farAll += 1;
          if (taken) farTaken += 1;
        }
      }
    }
    expect(nearAll).toBeGreaterThan(10);
    expect(nearTaken / nearAll).toBeGreaterThan(0.6);
    expect(farTaken / farAll).toBeLessThan(nearTaken / nearAll);
    expect(farTaken).toBeGreaterThan(0);
  });

  it("cannot take a leaf that is already gone: a second click changes nothing for it", () => {
    for (let age = 0.4; age < 6; age += 0.3) {
      const once = tornLeaf(ctx, leaf, [on(50, 6, age + 1)]);
      const twice = tornLeaf(ctx, leaf, [on(50, 6, age + 1), on(51, 6, age)]);
      const reversed = tornLeaf(ctx, leaf, [on(51, 6, age), on(50, 6, age + 1)]);
      expect(twice).toEqual(once);
      expect(reversed).toEqual(once);
    }
  });

  it("can take it again once it has grown back", () => {
    const again = [on(50, 6, 9.5), on(50, 6, 0.5)];
    const state = tornLeaf(ctx, leaf, again);
    expect(state).not.toBeNull();
    expect(state).toEqual(tornLeaf(ctx, leaf, [on(50, 6, 0.5)]));
  });
});

describe("clicks in the scene", () => {
  it("shakes leaves off the middle tree on a windy day, and they grow back", () => {
    const scene = createScene({ cols: 112, rows: 22, seed: 12, mood: "wind" });
    const middle = scene.tree.leaves[Math.floor(scene.tree.leaves.length / 2)];
    const count = (made: ReturnType<typeof compose>, kind: string): number => made.grid.filter((cell) => cell?.kind === kind).length;
    const start = 30;
    const calm = compose(scene, { time: start + 0.6 });
    const shaken = compose(scene, { time: start + 0.6, clicks: [{ x: middle.x, y: middle.y, age: 0.6 }] });
    expect(count(calm, "torn")).toBe(0);
    expect(count(shaken, "torn")).toBeGreaterThan(4);
    expect(count(shaken, "leaf")).toBeLessThan(count(calm, "leaf") - 4);
    // No leaf is in two places: what is in the air is no longer on the tree.
    expect(count(shaken, "leaf") + count(shaken, "torn")).toBeLessThanOrEqual(scene.tree.leaves.length);
    // No dot is drawn under a leaf in the air, either.
    shaken.grid.forEach((cell, index) => {
      if (cell?.kind !== "torn") return;
      expect(shaken.cover[index]).toBe(1);
      expect(shaken.wood.cells[index] | shaken.forest.cells[index] | shaken.sky.cells[index]).toBe(0);
    });
    // A second and a half on they are well downwind of where they grew.
    const later = compose(scene, { time: start + 1.5, clicks: [{ x: middle.x, y: middle.y, age: 1.5 }] });
    const flying = later.grid.filter((cell) => cell?.kind === "torn");
    expect(flying.length).toBeGreaterThan(0);
    expect(flying.every((cell) => cell!.x > middle.x)).toBe(true);
    // Forgotten, the tree is whole again.
    const end = start + CLICK_MEMORY;
    expect(compose(scene, { time: end, clicks: [{ x: middle.x, y: middle.y, age: CLICK_MEMORY }] }).grid).toEqual(
      compose(scene, { time: end }).grid,
    );
    expect(renderFrame(scene, { time: start + 0.6, clicks: [{ x: middle.x, y: middle.y, age: 0.6 }] }).glyphs).toContain('class="k-torn"');
  });

  it("tears no leaves in any other weather, and none from a click away from the tree", () => {
    for (const mood of ["day", "night", "rain", "fog"] as const) {
      const scene = createScene({ cols: 112, rows: 22, seed: 12, mood });
      const middle = scene.tree.leaves[Math.floor(scene.tree.leaves.length / 2)];
      const made = compose(scene, { time: 30, clicks: [{ x: middle.x, y: middle.y, age: 0.6 }] });
      expect(made.grid.some((cell) => cell?.kind === "torn")).toBe(false);
    }
    const windy = createScene({ cols: 112, rows: 22, seed: 12, mood: "wind" });
    const corner = compose(windy, { time: 30, clicks: [{ x: 2, y: 18, age: 0.6 }] });
    expect(corner.grid.some((cell) => cell?.kind === "torn")).toBe(false);
    expect(corner.grid).toEqual(compose(windy, { time: 30 }).grid);
  });

  it("startles the fairies and the frogs of a whole scene", () => {
    const day = createScene({ cols: 112, rows: 22, seed: 12, mood: "day" });
    const click = { x: day.canopy.x, y: day.canopy.y };
    const fairies = (clicks: readonly Click[], time: number): number =>
      compose(day, { time, clicks }).grid.filter((cell) => cell?.kind === "fairy" && cell.ch === "i").length;
    let seenCalm = 0;
    for (const start of [10, 21.3, 47]) {
      seenCalm += fairies([], start + 2.5);
      expect(fairies([{ ...click, age: 2.5 }], start + 2.5)).toBe(0);
    }
    expect(seenCalm).toBeGreaterThan(6);

    const rain = createScene({ cols: 112, rows: 22, seed: 12, mood: "rain" });
    const frogEyes = (clicks: readonly Click[]): string =>
      compose(rain, { time: 30, clicks })
        .grid.filter((cell) => cell?.kind === "frog")
        .map((cell) => cell!.ch)
        .join("");
    expect(frogEyes([])).not.toContain("O");
    expect(frogEyes([{ x: 30, y: 18, age: 0.9 }])).toContain("OO");
  });

  it("draws a ring only while the click is fresh, though the forest remembers it longer", () => {
    const scene = createScene({ cols: 112, rows: 22, seed: 12, mood: "day" });
    expect(lightLevels(scene, { clicks: [{ x: 56, y: 10, age: RIPPLE_LIFE / 2 }] })).not.toBeNull();
    expect(lightLevels(scene, { clicks: [{ x: 56, y: 10, age: RIPPLE_LIFE + 0.5 }] })).toBeNull();
    // The fairies are still away.
    const late = compose(scene, { time: 12, clicks: [{ x: scene.canopy.x, y: scene.canopy.y, age: RIPPLE_LIFE + 0.5 }] });
    expect(late.grid.some((cell) => cell?.kind === "fairy")).toBe(false);
  });

  it("goes back to exactly what it was once every click is forgotten", () => {
    for (const mood of ["day", "night", "rain", "fog", "wind"] as const) {
      const scene = createScene({ cols: 112, rows: 22, seed: 12, mood });
      const old: Click[] = [
        { x: scene.canopy.x, y: scene.canopy.y, age: CLICK_MEMORY },
        { x: 30, y: 18, age: CLICK_MEMORY + 1 },
      ];
      expect(renderFrame(scene, { time: 40, clicks: old })).toEqual(renderFrame(scene, { time: 40 }));
    }
  });
});
