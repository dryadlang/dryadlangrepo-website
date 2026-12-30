// The forest's five moods and everything that moves in them: fairies by day,
// fireflies at night, rain and frogs, fog, and wind in the leaves.
//
// Creatures with a shape (a fairy, a frog, a leaf in the air) are characters.
// Anything finer (a raindrop, a firefly, a fairy's dust, a streak of wind) is
// drawn in dots, which can move a fraction of a character at a time.
//
// Nothing here keeps state. Every creature and every drop is a function of
// the seed and the clock, so a frame can be drawn (and tested) for any moment
// without having played the ones before it. Clicks do not change that: what a
// click startles is worked out from where the click was and how long ago.

import {
  COLUMN,
  fright,
  RING_ROWS_PER_SECOND,
  rowsApart,
  sinceReached,
  smoothstep,
  type Click,
} from "./clicks";
import { clamp01 } from "./dither";
import { DOTS_X, DOTS_Y, DotCanvas } from "./dots";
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

/** Sizes and positions here are in character cells. */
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

/** A glyph that is not part of a tree. */
export interface SpriteCell extends DrawCell {
  /** Drawn over everything. A sprite that is not in front can be hidden: see `behind`. */
  front: boolean;
  /**
   * What hides a sprite that is not in front. Something that circles the
   * middle tree is hidden by that tree alone; anything else passes behind
   * the whole forest, which is what is assumed when this is left out.
   */
  behind?: "tree" | "forest";
  /**
   * Cells of one creature share a group. A creature behind the trees shows
   * whole or not at all, never as a wing sticking out of a leaf.
   */
  group?: number;
}

/** A point of light that brightens the landscape around it. Position in cells. */
export interface Light {
  x: number;
  y: number;
  power: number;
}

export interface Weather {
  /** Creatures drawn as characters. */
  cells: SpriteCell[];
  lights: Light[];
  /** Dots that pass behind the trees: rain, streaks of wind, the dust of a fairy that is behind them. */
  sky: DotCanvas;
  /** Dots that pass in front of them: fireflies, the dust of a fairy that is in front. */
  sparks: DotCanvas;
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
  // Only whole creatures have a group, and the only ones there are circle the middle tree.
  const cell: SpriteCell = { x: cx, y: cy, ch, kind, front, group };
  if (group !== undefined) cell.behind = "tree";
  out.push(cell);
}

// ── Wind ────────────────────────────────────────────────────────────────

/** A gust front travelling left to right: 0 in a lull, 1 at its peak. `x` in cells. */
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

/** Fog thickness in [0, 1] at a cell: drifting banks, heavier toward the ground. */
export function fogDensity(seed: number, x: number, y: number, time: number, rows: number): number {
  const low = 0.55 + 0.45 * clamp01(y / rows);
  const bank = fbm(x * 0.035 + time * 0.05, y * 0.22 - time * 0.012, seed + 3, 3);
  return clamp01((bank - 0.3) / 0.4) * low;
}

// ── Day: fairies ────────────────────────────────────────────────────────

/** How many dots of dust a fairy leaves behind it, and how far back in time they reach. */
const DUST_DOTS = 24;
const DUST_SECONDS = 0.85;

/**
 * How near a click has to be to startle a fairy, in row heights. Fairies are
 * skittish: a click almost anywhere among the trees sends them off, and only
 * one right across a wide scene leaves them be.
 */
export const STARTLE_REACH = 40;
/** Fright spreads through fairies faster than the ring does: this many row heights a second. */
const FRIGHT_SPREADS = 2 * RING_ROWS_PER_SECOND;
/** The longest a fairy takes to notice, in seconds. */
const NOTICES_WITHIN = 0.5;
/** Seconds a startled fairy takes to fly off, seconds before it turns back, and seconds it takes to drift home. */
const FAIRY_BOLTS = 1;
const FAIRY_AWAY = 3.4;
const FAIRY_BACK = 2.8;

function fairies(ctx: WeatherContext, time: number, weather: Weather, clicks: readonly Click[]): void {
  const { canopy, seed } = ctx;
  const count = ctx.cols >= 80 ? 5 : 3;
  // Far enough to be out of the frame whichever way it goes, in row heights.
  const flight = Math.max(ctx.rows * 1.2, ctx.cols * COLUMN * 0.75);
  for (let i = 0; i < count; i++) {
    const a = hash2(i, 1, seed + 61);
    const b = hash2(i, 2, seed + 61);
    const c = hash2(i, 3, seed + 61);
    // Alternate directions so they do not all chase each other.
    const speed = (0.5 + a * 0.45) * (i % 2 === 0 ? 1 : -1);
    const rx = Math.min(canopy.rx * (0.6 + c * 0.55) + 4, ctx.cols / 2 - 2);
    const level = canopy.y + (b - 0.4) * canopy.ry * 1.6;
    // A tilted orbit: the near half of the circle sits a little lower.
    const orbit = (moment: number): { x: number; y: number; depth: number } => {
      const angle = moment * speed + b * TAU;
      const depth = Math.sin(angle);
      const bob = Math.sin(moment * 2.1 + i * 2.4) * 0.7;
      const y = Math.min(ctx.ground - 2, Math.max(1, level + depth * 1.3 + bob));
      return { x: canopy.x + Math.cos(angle) * rx, y, depth };
    };
    // Where it is once clicks are counted in. A click sends it off, out to the
    // side of the click it was on and up through the canopy, never down into
    // the ground. After a while it drifts back.
    const frights = clicks.map((click) => {
      const then = orbit(time - click.age);
      const apart = rowsApart(click.x, click.y, then.x, then.y);
      const across = (then.x - click.x) * COLUMN;
      // More sideways the further to the side it was; each fairy climbs at its own slope.
      const out = Math.max(0.35, Math.abs(across) / Math.max(apart, 0.001));
      const up = 0.45 + 0.5 * a;
      const length = Math.hypot(out, up);
      return {
        click,
        nearness: 1 - smoothstep((apart - STARTLE_REACH * 0.75) / (STARTLE_REACH * 0.25)),
        // The nearest go first, and none takes long to notice.
        delay: Math.min(NOTICES_WITHIN, apart / FRIGHT_SPREADS),
        wayX: ((across >= 0 ? 1 : -1) * out) / length / COLUMN,
        wayY: -up / length,
      };
    });
    const at = (moment: number): { x: number; y: number; depth: number; fled: number } => {
      const home = orbit(moment);
      let fx = 0;
      let fy = 0;
      for (const { click, nearness, delay, wayX, wayY } of frights) {
        if (nearness <= 0) continue;
        // The click as it was at that moment.
        const scare = fright(click.age - (time - moment) - delay, FAIRY_BOLTS, FAIRY_AWAY, FAIRY_BACK) * nearness;
        fx += wayX * flight * scare;
        fy += wayY * flight * scare;
      }
      return { x: home.x + fx, y: home.y + fy, depth: home.depth, fled: Math.hypot(fx * COLUMN, fy) };
    };

    const here = at(time);
    const fleeing = here.fled > 1;
    // One that is fleeing is in plain sight, whichever side of the tree it was on.
    const front = here.depth >= 0 || fleeing;
    const x = Math.round(here.x);
    const y = Math.round(here.y);

    // Dust: a trail of dots along where it has just been, thinning and settling as it ages.
    // It is on the same side of the tree as the fairy that shed it.
    const dust = front ? weather.sparks : weather.sky;
    for (let k = 1; k <= DUST_DOTS; k++) {
      const age = k / DUST_DOTS;
      // Each mote flickers on its own; older ones are out more often.
      if (hash2(i * 31 + k, Math.floor(time * 9 + k * 0.37), seed + 63) < age * 0.75) continue;
      const past = at(time - age * DUST_SECONDS);
      const scatter = (hash2(i * 31 + k, 7, seed + 63) - 0.5) * 3 * age;
      const dx = Math.round(past.x * DOTS_X + scatter);
      const dy = Math.round(past.y * DOTS_Y + DOTS_Y / 2 + scatter + age * 2.5);
      // Not on top of the fairy that shed it.
      if (Math.abs(dx - (x * DOTS_X + 1)) <= DOTS_X + 1 && dy >= y * DOTS_Y && dy < (y + 1) * DOTS_Y) continue;
      dust.set(dx, dy);
    }

    // Wings beat twice as fast in a fright.
    const open = Math.floor(time * (fleeing ? 15 : 7) + i * 1.3) % 2 === 0;
    put(weather.cells, ctx, x - 1, y, open ? "}" : ">", "fairy", front, i);
    put(weather.cells, ctx, x, y, "i", "fairy", front, i);
    put(weather.cells, ctx, x + 1, y, open ? "{" : "<", "fairy", front, i);
    if (front) weather.lights.push({ x: here.x, y: here.y, power: 0.5 });
  }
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
    if (glow <= 0.2) continue;
    const dx = Math.round(x * DOTS_X);
    const dy = Math.round(y * DOTS_Y);
    // A dot when it is dim, a small cross at full glow.
    weather.sparks.set(dx, dy);
    if (glow > 0.55) {
      weather.sparks.set(dx - 1, dy);
      weather.sparks.set(dx + 1, dy);
      weather.sparks.set(dx, dy - 1);
      weather.sparks.set(dx, dy + 1);
    }
    weather.lights.push({ x, y, power: glow * 0.45 });
  }
}

// ── Rain: drops and frogs ───────────────────────────────────────────────

/** Dots a drop moves sideways for every dot it falls. */
const RAIN_SLANT = 0.16;

function rain(ctx: WeatherContext, time: number, weather: Weather): void {
  const { seed } = ctx;
  const soil = ctx.ground * DOTS_Y;
  const width = ctx.cols * DOTS_X;
  const span = soil + 28;
  const streams = Math.round(ctx.cols * 1.5);
  for (let i = 0; i < streams; i++) {
    const a = hash2(i, 1, seed + 71);
    const b = hash2(i, 2, seed + 71);
    const speed = 62 + b * 38;
    const fall = time * speed + a * span * 7;
    // Every pass of a stream comes down a different column.
    const pass = Math.floor(fall / span);
    const head = (fall % span) - 14;
    const entry = hash2(i, pass, seed + 72) * (width + soil * RAIN_SLANT) - soil * RAIN_SLANT;
    const length = 6 + Math.round(b * 8);
    if (head < soil) {
      // A streak: the faster the drop, the longer its tail.
      for (let k = 0; k < length; k++) {
        const y = Math.floor(head) - k;
        if (y < 0) break;
        if (y < soil) weather.sky.set(Math.round(entry + y * RAIN_SLANT), y);
      }
    } else if (head < soil + 9) {
      // The moment it lands: a crown of droplets that opens and drops.
      const landed = Math.round(entry + soil * RAIN_SLANT);
      const open = 1 + Math.floor((head - soil) / 3);
      weather.sky.set(landed - open, soil - 1 - (open < 3 ? open : 1));
      weather.sky.set(landed + open, soil - 1 - (open < 3 ? open : 1));
      if (open === 1) weather.sky.set(landed, soil - 1);
    }
  }
}

const FROG_WIDTH = 4;
const HOP_SECONDS = 0.55;
/** Where a frog is after hop k: out two steps and back, over and over. */
const HOP_PATTERN = [0, 1, 2, 1];

/** How near a click has to be to frighten a frog, in row heights: about as far as its ring is seen to go. */
export const FROG_SCARE_REACH = 15;
/** Columns a frightened frog puts between itself and the click, if its stretch of ground allows. */
const FROG_BOLT = 6;
/** Seconds its leap takes, and seconds it then keeps its distance before hopping back. */
const FROG_LEAP = 0.45;
const FROG_AWAY = 2.8;
/** Seconds its eyes stay wide. */
const FROG_STARES = 1.5;

function frogs(ctx: WeatherContext, time: number, weather: Weather, clicks: readonly Click[]): void {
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
    const spot = (k: number): number => home + step * HOP_PATTERN[((k % 4) + 4) % 4];
    // What it does left to itself: where it is at a moment, and how far off the ground.
    const routine = (moment: number): { x: number; lift: number } => {
      const cycle = moment / period + c;
      const hop = Math.floor(cycle);
      const into = fract(cycle) * period;
      if (into >= HOP_SECONDS) return { x: spot(hop), lift: 0 };
      const u = into / HOP_SECONDS;
      return { x: spot(hop - 1) + (spot(hop) - spot(hop - 1)) * u, lift: Math.round(Math.sin(u * Math.PI) * 2.2) };
    };
    const now = routine(time);
    let lift = now.lift;
    let left = Math.min(ctx.cols - FROG_WIDTH, Math.max(0, Math.round(now.x - FROG_WIDTH / 2)));

    // A click nearby: when its ring gets here the frog leaps away from it, high,
    // sits where it landed with its eyes wide, and after a while hops back.
    let bolt = 0;
    let leap = 0;
    let staring = false;
    for (const click of clicks) {
      if (rowsApart(click.x, click.y, middle, ctx.ground - 1) > FROG_SCARE_REACH) continue;
      const since = sinceReached(click, middle, ctx.ground - 1);
      if (since <= 0 || since >= FROG_LEAP + FROG_AWAY + HOP_SECONDS) continue;
      // Away from the click, judged from where the frog was when the ring got to it.
      const side = routine(time - since).x >= click.x ? 1 : -1;
      if (since < FROG_LEAP) {
        const u = since / FROG_LEAP;
        bolt += side * FROG_BOLT * smoothstep(u);
        leap = Math.max(leap, Math.sin(u * Math.PI) * 3.6);
      } else if (since < FROG_LEAP + FROG_AWAY) {
        bolt += side * FROG_BOLT;
      } else {
        const u = (since - FROG_LEAP - FROG_AWAY) / HOP_SECONDS;
        bolt += side * FROG_BOLT * (1 - smoothstep(u));
        leap = Math.max(leap, Math.sin(u * Math.PI) * 2.2);
      }
      if (since < FROG_STARES) staring = true;
    }
    if (bolt !== 0) {
      // It stays on its own stretch of ground, and on its own side of the middle tree.
      const leftOfTree = middle < ctx.trunkX;
      const lowest = Math.max(0, Math.ceil(i * lane), leftOfTree ? 0 : ctx.trunkX + 3);
      const highest = Math.min(
        ctx.cols - FROG_WIDTH,
        Math.floor((i + 1) * lane) - FROG_WIDTH,
        leftOfTree ? ctx.trunkX - 3 - FROG_WIDTH : ctx.cols,
      );
      left = Math.min(Math.max(highest, left), Math.max(Math.min(lowest, left), Math.round(left + bolt)));
    }
    lift = Math.max(lift, Math.round(leap));

    const feet = ctx.ground - 1 - lift;
    const blinking = fract(time * 0.31 + a) < 0.05;
    const croaking = lift === 0 && !staring && fract(time / (2.4 + a * 2) + b) < 0.14;
    const eyes = staring ? "@OO@" : blinking ? "@--@" : "@..@";
    const body = lift > 0 ? "/--\\" : croaking ? "(oo)" : "(--)";
    for (let k = 0; k < FROG_WIDTH; k++) {
      put(weather.cells, ctx, left + k, feet - 1, eyes[k], "frog", true);
      put(weather.cells, ctx, left + k, feet, body[k], "frog", true);
    }
  }
}

// ── Wind: streaks of air and loose leaves ───────────────────────────────

/** Long thin lines that ride the gusts: the way wind is drawn when it has nothing to move. */
function streaks(ctx: WeatherContext, time: number, weather: Weather): void {
  const { seed } = ctx;
  const soil = ctx.ground * DOTS_Y;
  const width = ctx.cols * DOTS_X;
  const count = Math.max(4, Math.round(ctx.ground * 0.7));
  for (let i = 0; i < count; i++) {
    const a = hash2(i, 1, seed + 83);
    const b = hash2(i, 2, seed + 83);
    const c = hash2(i, 3, seed + 83);
    const length = 30 + Math.round(a * 44);
    const span = width + length + 40;
    const travel = time * (58 + a * 46) + b * span * 5;
    const pass = Math.floor(travel / span);
    const head = (travel % span) - 20;
    // Each pass rides at a different height.
    const level = (0.08 + 0.8 * hash2(i, pass, seed + 84)) * soil;
    for (let k = 0; k < length; k++) {
      // Solid at the head, breaking up toward the tail.
      if (hash2(i * 53 + k, pass, seed + 85) < (k / length) ** 1.5) continue;
      const x = Math.round(head - k);
      const y = level + Math.sin(x * 0.06 + c * TAU) * 2.6 + Math.sin(x * 0.17 + b * TAU) * 0.9;
      if (y < soil - 1) weather.sky.set(x, Math.round(y));
    }
  }
}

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

/** How near a click has to be to a leaf to shake it loose, in row heights. */
export const TEAR_REACH = 4.2;
/** Seconds before a leaf that blew away has grown back: this long, and up to half as long again. */
export const REGROW_SECONDS = 4.5;

export interface TornLeaf {
  x: number;
  y: number;
  ch: string;
}

/**
 * What the clicks of a windy day have done to one leaf of the middle tree.
 * A click on the tree shakes loose most of the leaves around it; the wind
 * takes them, and they grow back a few seconds later, one by one.
 *
 * Returns null for a leaf that is where it grew, where it is now for one in
 * the air, and "gone" for one that has left the frame and not grown back yet.
 */
export function tornLeaf(
  ctx: WeatherContext,
  leaf: { x: number; y: number; ch: string },
  clicks: readonly Click[],
): TornLeaf | "gone" | null {
  if (clicks.length === 0) return null;
  const { seed } = ctx;
  const regrow = REGROW_SECONDS * (1 + 0.5 * hash2(leaf.x, leaf.y, seed + 90));

  // Oldest shake first. One only counts if the leaf was on the tree when it came.
  let torn: { click: Click; since: number } | null = null;
  const shakes = clicks
    .map((click) => ({ click, since: sinceReached(click, leaf.x, leaf.y) }))
    .filter((shake) => shake.since > 0)
    .sort((one, other) => other.since - one.since);
  for (const shake of shakes) {
    if (torn && torn.since - shake.since < regrow) continue;
    const apart = rowsApart(shake.click.x, shake.click.y, leaf.x, leaf.y);
    if (apart > TEAR_REACH) continue;
    // The nearer the click, the surer. The same click always takes the same leaves.
    const luck = hash2(leaf.x + Math.round(shake.click.x * 3) * 131, leaf.y + Math.round(shake.click.y * 3) * 57, seed + 87);
    if (luck < 0.9 * (1 - (apart / TEAR_REACH) ** 2)) torn = shake;
  }
  if (!torn || torn.since >= regrow) return null;

  const a = hash2(leaf.x, leaf.y, seed + 88);
  const b = hash2(leaf.x, leaf.y, seed + 89);
  const t = torn.since;
  // Thrown outward by the shake, lifted, then carried off downwind as it sinks.
  const thrown = (leaf.x - torn.click.x) * 0.5 * (1 - Math.exp(-t / 0.2));
  const carried = (10 + 16 * a) * t * (0.35 + 0.65 * clamp01(t / 0.6));
  const flutter = Math.sin(t * (6 + a * 4) + b * TAU) * 0.5 * clamp01(t / 0.3);
  const x = Math.round(leaf.x + thrown + carried);
  const y = Math.min(ctx.ground - 1, Math.round(leaf.y - (2.5 + 3.5 * b) * t + 2.6 * t * t + flutter));
  if (x < 0 || x >= ctx.cols || y < 0) return "gone";
  // It is still itself for a moment, then it is just something tumbling.
  const ch = t < 0.2 ? leaf.ch : TUMBLE[Math.floor(t * 9 + a * 5) % TUMBLE.length];
  return { x, y, ch };
}

/** Everything in the air and on the ground at one moment. `clicks` are the recent ones, if any. */
export function weatherAt(ctx: WeatherContext, time: number, clicks: readonly Click[] = []): Weather {
  const weather: Weather = {
    cells: [],
    lights: [],
    sky: new DotCanvas(ctx.cols, ctx.rows),
    sparks: new DotCanvas(ctx.cols, ctx.rows),
  };
  if (ctx.mood === "day") fairies(ctx, time, weather, clicks);
  else if (ctx.mood === "night") fireflies(ctx, time, weather);
  else if (ctx.mood === "rain") {
    rain(ctx, time, weather);
    frogs(ctx, time, weather, clicks);
  } else if (ctx.mood === "wind") {
    streaks(ctx, time, weather);
    looseLeaves(ctx, time, weather);
  }
  return weather;
}
