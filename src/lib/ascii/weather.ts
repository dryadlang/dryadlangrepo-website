// The forest's five moods and everything that moves in them: fairies by day,
// fireflies at night, rain and frogs, fog, and wind in the leaves.
//
// Nothing here keeps state. Every creature and every drop is a function of
// the seed and the clock, so a frame can be drawn (and tested) for any moment
// without having played the ones before it.

import { clamp01 } from "./dither";
import { fbm } from "./noise";
import { hash2 } from "./prng";
import type { DrawCell } from "./render";

export type Mood = "day" | "night" | "rain" | "fog" | "wind";

export const MOODS: readonly Mood[] = ["day", "night", "rain", "fog", "wind"];

/** How the caption finishes "tree #123456, ...". */
export const MOOD_PHRASE: Record<Mood, string> = {
  day: "on a clear day",
  night: "at night",
  rain: "in the rain",
  fog: "in the fog",
  wind: "on a windy day",
};

/** The seed picks the weather too, so a seed link brings back the whole scene. */
export function moodFromSeed(seed: number): Mood {
  return MOODS[Math.floor(hash2(seed, 77, 1) * MOODS.length)];
}

/** Reads `?mood=rain`; anything that is not a mood is ignored. */
export function moodFromQuery(search: string): Mood | null {
  const match = /[?&]mood=([a-z]+)(?:&|$)/.exec(search);
  if (!match) return null;
  return MOODS.find((mood) => mood === match[1]) ?? null;
}

export function nextMood(mood: Mood): Mood {
  return MOODS[(MOODS.indexOf(mood) + 1) % MOODS.length];
}

/** Where the middle tree's foliage is, so the fairies know what to circle. */
export interface Canopy {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

export interface WeatherContext {
  cols: number;
  rows: number;
  /** First row of soil. */
  ground: number;
  seed: number;
  mood: Mood;
  canopy: Canopy;
  /** Column of the middle tree's trunk; the frogs keep off it. */
  trunkX: number;
}

/** A glyph that is not part of a tree. `front` ones are drawn over the trees, the rest pass behind them. */
export interface SpriteCell extends DrawCell {
  front: boolean;
  /**
   * Cells of one creature share a group. A creature behind the trees shows
   * whole or not at all, never as a wing sticking out of a leaf.
   */
  group?: number;
}

/** A point of light that brightens the landscape around it. */
export interface Light {
  x: number;
  y: number;
  power: number;
}

export interface Weather {
  cells: SpriteCell[];
  lights: Light[];
}

const TAU = Math.PI * 2;

function fract(value: number): number {
  return value - Math.floor(value);
}

function put(
  out: SpriteCell[],
  ctx: WeatherContext,
  x: number,
  y: number,
  ch: string,
  kind: string,
  front: boolean,
  group?: number,
): void {
  const cx = Math.round(x);
  const cy = Math.round(y);
  if (cx < 0 || cx >= ctx.cols || cy < 0 || cy >= ctx.rows) return;
  out.push({ x: cx, y: cy, ch, kind, front, group });
}

// ── Wind ────────────────────────────────────────────────────────────────

/** A gust front travelling left to right: 0 in a lull, 1 at its peak. */
export function gustStrength(x: number, time: number): number {
  const wave = Math.sin(time * 2.2 - x * 0.09);
  const swell = 0.75 + 0.25 * Math.sin(time * 0.7 - x * 0.02);
  return clamp01(0.5 + 0.5 * wave * swell);
}

/**
 * How many columns a leaf at (x, y) is pushed downwind right now. Leaves high
 * up move further than leaves near the ground, and everything flutters a bit.
 */
export function swayOffset(x: number, y: number, time: number, ground: number): number {
  const height = clamp01((ground - y) / ground);
  const push = gustStrength(x, time) * (0.5 + 1.6 * height);
  const flutter = Math.sin(time * 8 + y * 1.7 + x * 0.6) * 0.35;
  return Math.round(push + flutter);
}

/** Grass does not travel, it leans. */
export function leanGrass(ch: string, strength: number): string {
  if (strength > 0.62) return "/";
  if (strength > 0.34) return ",";
  return ch;
}

// ── Fog ─────────────────────────────────────────────────────────────────

/** Fog thickness in [0, 1]: drifting banks, heavier toward the ground. */
export function fogDensity(seed: number, x: number, y: number, time: number, rows: number): number {
  const low = 0.55 + 0.45 * clamp01(y / rows);
  const bank = fbm(x * 0.035 + time * 0.05, y * 0.22 - time * 0.012, seed + 3, 3);
  return clamp01((bank - 0.3) / 0.4) * low;
}

// ── Day: fairies ────────────────────────────────────────────────────────

const DUST = ["*", "'", ".", "."];

function fairies(ctx: WeatherContext, time: number, weather: Weather): void {
  const { canopy, seed } = ctx;
  const count = ctx.cols >= 80 ? 5 : 3;
  const bodies: SpriteCell[] = [];
  for (let i = 0; i < count; i++) {
    const a = hash2(i, 1, seed + 61);
    const b = hash2(i, 2, seed + 61);
    const c = hash2(i, 3, seed + 61);
    // Alternate directions so they do not all chase each other.
    const speed = (0.5 + a * 0.45) * (i % 2 === 0 ? 1 : -1);
    const rx = Math.min(canopy.rx * (0.6 + c * 0.55) + 4, ctx.cols / 2 - 2);
    const level = canopy.y + (b - 0.4) * canopy.ry * 1.6;
    // A tilted orbit: the near half of the circle sits a little lower.
    const at = (moment: number): { x: number; y: number; depth: number } => {
      const angle = moment * speed + b * TAU;
      const depth = Math.sin(angle);
      const bob = Math.sin(moment * 2.1 + i * 2.4) * 0.7;
      const y = Math.min(ctx.ground - 2, Math.max(1, level + depth * 1.3 + bob));
      return { x: canopy.x + Math.cos(angle) * rx, y, depth };
    };

    const here = at(time);
    const front = here.depth >= 0;
    const x = Math.round(here.x);
    const y = Math.round(here.y);
    for (let k = 0; k < DUST.length; k++) {
      const past = at(time - (k + 1) * 0.13);
      const px = Math.round(past.x);
      const py = Math.round(past.y);
      if (py === y && Math.abs(px - x) <= 1) continue;
      put(weather.cells, ctx, px, py, DUST[k], "dust", front);
    }
    const open = Math.floor(time * 7 + i * 1.3) % 2 === 0;
    put(bodies, ctx, x - 1, y, open ? "}" : ">", "fairy", front, i);
    put(bodies, ctx, x, y, "i", "fairy", front, i);
    put(bodies, ctx, x + 1, y, open ? "{" : "<", "fairy", front, i);
    if (front) weather.lights.push({ x: here.x, y: here.y, power: 0.5 });
  }
  // All the dust goes down before any fairy, so no trail ever crosses a wing.
  weather.cells.push(...bodies);
}

// ── Night: fireflies ────────────────────────────────────────────────────

function fireflies(ctx: WeatherContext, time: number, weather: Weather): void {
  const { seed } = ctx;
  const count = Math.max(8, Math.round((ctx.cols * ctx.ground) / 60));
  for (let i = 0; i < count; i++) {
    const a = hash2(i, 1, seed + 67);
    const b = hash2(i, 2, seed + 67);
    const c = hash2(i, 3, seed + 67);
    const d = hash2(i, 4, seed + 67);
    const x = a * ctx.cols + Math.sin(time * 0.35 + c * TAU) * 3 + Math.sin(time * 0.13 + d * TAU) * 2;
    const y = 1 + b * (ctx.ground - 2) + Math.sin(time * 0.28 + d * TAU) * 1.4;
    // Each one blinks on its own clock, and is dark for most of it.
    const pulse = Math.sin(time * (0.5 + c * 0.9) + d * TAU);
    const glow = pulse > 0 ? pulse * pulse : 0;
    if (glow > 0.55) put(weather.cells, ctx, x, y, "*", "firefly", true);
    else if (glow > 0.2) put(weather.cells, ctx, x, y, ".", "glow", true);
    if (glow > 0.2) weather.lights.push({ x, y, power: glow * 0.45 });
  }
}

// ── Rain: drops and frogs ───────────────────────────────────────────────

const STREAMS_PER_COLUMN = 2;

function rain(ctx: WeatherContext, time: number, weather: Weather): void {
  const { seed } = ctx;
  const span = ctx.rows + 6;
  const floor = ctx.ground - 1;
  for (let col = 0; col < ctx.cols; col++) {
    for (let i = 0; i < STREAMS_PER_COLUMN; i++) {
      const a = hash2(col, i, seed + 71);
      if (a > 0.6) continue;
      const b = hash2(col, i + 9, seed + 71);
      const speed = 15 + b * 9;
      const y = Math.floor(((time * speed + a * span * 7) % span) - 3);
      if (y < 0) continue;
      if (y < floor) {
        // A streak, not a dot: the faster the drop, the longer its tail.
        const length = b > 0.5 ? 3 : 2;
        for (let k = 0; k < length && y - k >= 0; k++) {
          put(weather.cells, ctx, col, y - k, k === length - 1 ? "'" : "|", "drop", false);
        }
      } else if (y <= floor + 1) {
        // The moment it lands.
        put(weather.cells, ctx, col, floor, y === floor ? "." : "_", "splash", false);
      }
    }
  }
}

const FROG_WIDTH = 4;
const HOP_SECONDS = 0.55;
/** Where a frog is after hop k: out two steps and back, over and over. */
const HOP_PATTERN = [0, 1, 2, 1];

function frogs(ctx: WeatherContext, time: number, weather: Weather): void {
  const { seed } = ctx;
  const count = Math.max(2, Math.round(ctx.cols / 14));
  const lane = ctx.cols / count;
  for (let i = 0; i < count; i++) {
    const a = hash2(i, 1, seed + 73);
    const b = hash2(i, 2, seed + 73);
    const c = hash2(i, 3, seed + 73);
    // Each frog keeps to its own stretch of ground, so two never share a spot.
    let reach = Math.max(1, Math.min(3 + Math.round(b * 3), Math.floor((lane - FROG_WIDTH - 2) / 2)));
    let middle = (i + 0.5) * lane + (a - 0.5) * 2;
    // And none of them sits on the roots of the middle tree.
    const room = Math.abs(middle - ctx.trunkX) - FROG_WIDTH / 2 - 3;
    if (room < 1) {
      middle = ctx.trunkX + (middle < ctx.trunkX ? -1 : 1) * (FROG_WIDTH / 2 + 4);
      reach = 1;
    } else {
      reach = Math.min(reach, Math.floor(room));
    }
    const step = reach * (c < 0.5 ? -1 : 1);
    const home = middle - step;
    const period = 3.5 + b * 4;
    const cycle = time / period + c;
    const hop = Math.floor(cycle);
    const into = fract(cycle) * period;
    const spot = (k: number): number => home + step * HOP_PATTERN[((k % 4) + 4) % 4];

    let x = spot(hop);
    let lift = 0;
    if (into < HOP_SECONDS) {
      const u = into / HOP_SECONDS;
      x = spot(hop - 1) + (spot(hop) - spot(hop - 1)) * u;
      lift = Math.round(Math.sin(u * Math.PI) * 2.2);
    }
    const left = Math.min(ctx.cols - FROG_WIDTH, Math.max(0, Math.round(x - FROG_WIDTH / 2)));
    const feet = ctx.ground - 1 - lift;
    const blinking = fract(time * 0.31 + a) < 0.05;
    const croaking = lift === 0 && fract(time / (2.4 + a * 2) + b) < 0.14;
    const eyes = blinking ? "@--@" : "@..@";
    const body = lift > 0 ? "/--\\" : croaking ? "(oo)" : "(--)";
    for (let k = 0; k < FROG_WIDTH; k++) {
      put(weather.cells, ctx, left + k, feet - 1, eyes[k], "frog", true);
      put(weather.cells, ctx, left + k, feet, body[k], "frog", true);
    }
  }
}

// ── Wind: loose leaves ──────────────────────────────────────────────────

const TUMBLE = [",", "'", "`", "~", "-"];

function looseLeaves(ctx: WeatherContext, time: number, weather: Weather): void {
  const { seed } = ctx;
  const count = Math.max(5, Math.round(ctx.cols / 3.5));
  const span = ctx.cols + 12;
  for (let i = 0; i < count; i++) {
    const a = hash2(i, 1, seed + 79);
    const b = hash2(i, 2, seed + 79);
    const c = hash2(i, 3, seed + 79);
    const x = ((time * (14 + a * 16) + b * span * 5) % span) - 6;
    const sink = (x / ctx.cols) * 1.5;
    const y = 1 + c * (ctx.ground - 4) + Math.sin(time * (1.5 + a) + b * TAU) * 1.6 + sink;
    const ch = TUMBLE[Math.floor(time * 6 + i) % TUMBLE.length];
    // They pass behind the trees: a leaf in the air never hides a trunk.
    put(weather.cells, ctx, x, Math.min(ctx.ground - 1, Math.max(0, y)), ch, "gust", false);
  }
}

/** Everything in the air and on the ground at one moment. */
export function weatherAt(ctx: WeatherContext, time: number): Weather {
  const weather: Weather = { cells: [], lights: [] };
  if (ctx.mood === "day") fairies(ctx, time, weather);
  else if (ctx.mood === "night") fireflies(ctx, time, weather);
  else if (ctx.mood === "rain") {
    rain(ctx, time, weather);
    frogs(ctx, time, weather);
  } else if (ctx.mood === "wind") looseLeaves(ctx, time, weather);
  return weather;
}
