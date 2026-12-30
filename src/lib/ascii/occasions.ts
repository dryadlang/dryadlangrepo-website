// The days the forest keeps.
//
// On a few dates of the year the header scene dresses up: snow and lights at
// Christmas, fireworks at New Year, lanterns and bats on Halloween, eggs and
// a hare at Easter. The date is the visitor's own, read once when the page
// loads; `?event=halloween` asks for an occasion on any day, and
// `?event=none` turns the day's one off.
//
// An occasion adds to a scene and takes nothing away: the tree, the forest
// and the weather stay what the seed made them. Like the weather, everything
// here is a function of the seed and the clock, so any moment of any occasion
// can be drawn and tested.

import { COLUMN, smoothstep, type Click } from "./clicks";
import { DOTS_X, DOTS_Y, DotCanvas } from "./dots";
import { hash2, mulberry32, pick, randInt, type Rng } from "./prng";
import type { Canopy, Light, Mood, SpriteCell, WeatherContext } from "./weather";

export type Occasion = "newyear" | "easter" | "halloween" | "christmas";

export const OCCASIONS: readonly Occasion[] = ["newyear", "easter", "halloween", "christmas"];

/** How the caption goes on after the weather: "tree #123456, at night, ...". */
export const OCCASION_PHRASE: Record<Occasion, string> = {
  newyear: "at New Year",
  easter: "at Easter",
  halloween: "on Halloween",
  christmas: "at Christmas",
};

/** The weather that suits each occasion. The seed picks among them. */
export const OCCASION_MOODS: Record<Occasion, readonly Mood[]> = {
  newyear: ["night"],
  easter: ["day", "wind"],
  halloween: ["night", "fog"],
  christmas: ["night", "fog"],
};

/** The weather a seed gets on an occasion, unless the link or the visitor says otherwise. */
export function moodForOccasion(occasion: Occasion, seed: number): Mood {
  const moods = OCCASION_MOODS[occasion];
  return moods[Math.floor(hash2(seed, 78, 1) * moods.length)];
}

// ── Dates ───────────────────────────────────────────────────────────────

/**
 * Easter Sunday in the Gregorian calendar, by the anonymous algorithm
 * (Meeus, "Astronomical Algorithms"). `month` is 3 for March or 4 for April.
 */
export function easterSunday(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return { month: Math.floor(n / 31), day: (n % 31) + 1 };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The occasion a date falls on, if any, by the date's own calendar day:
 *
 * - New Year: 31 December and 1 January.
 * - Easter: Good Friday to Easter Monday.
 * - Halloween: 29 to 31 October.
 * - Christmas: 20 to 26 December.
 */
export function occasionOn(date: Date): Occasion | null {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  if ((month === 12 && day === 31) || (month === 1 && day === 1)) return "newyear";
  if (month === 12 && day >= 20 && day <= 26) return "christmas";
  if (month === 10 && day >= 29) return "halloween";
  if (month === 3 || month === 4) {
    const easter = easterSunday(year);
    const sunday = new Date(year, easter.month - 1, easter.day).getTime();
    // Whole days from Easter Sunday. Rounded, because a day is not always 24 hours long.
    const since = Math.round((new Date(year, month - 1, day).getTime() - sunday) / DAY_MS);
    if (since >= -2 && since <= 1) return "easter";
  }
  return null;
}

/**
 * Reads `?event=halloween`. `?event=none` is null: no occasion, whatever the
 * day. Undefined when the link does not say, or names something unknown.
 */
export function occasionFromQuery(search: string): Occasion | null | undefined {
  const match = /[?&]event=([a-z]+)(?:&|$)/.exec(search);
  if (!match) return undefined;
  if (match[1] === "none") return null;
  return OCCASIONS.find((occasion) => occasion === match[1]);
}

// ── What is put out once ────────────────────────────────────────────────

export interface Lantern {
  /** Its left column. A lantern is five cells wide and sits on the ground. */
  x: number;
  /** The three characters carved into it. */
  face: string;
}

export interface Egg {
  x: number;
  ch: string;
  /** Which of the three paints it has. */
  hue: number;
}

/** The decorations that stay where they are put. */
export interface Decor {
  lanterns: Lantern[];
  eggs: Egg[];
  /** Index of the middle tree's topmost leaf, which carries the star. */
  star: number | null;
}

export interface DecorOptions {
  cols: number;
  ground: number;
  seed: number;
  occasion: Occasion | null;
  /** 1 for every cell where a tree stands or something is already planted. */
  busy: Uint8Array;
  /** The middle tree's leaves. */
  leaves: readonly { x: number; y: number }[];
  canopy: Canopy;
}

export const LANTERN_WIDTH = 5;
/** The column of a lantern its stalk stands on. */
const STALK_AT = 2;
const LANTERN_FACES = ["^w^", "ovo", ">w<", "^v^", "o_o"];

/**
 * Places to stand things on the ground: up to `count` of them, `width` cells
 * wide, as near as the ground allows to an even spread along the frame. A
 * spot is only taken where no tree stands and nothing is planted: a character
 * hides the dots of its cell, so anything stood on a trunk would cut a hole
 * in it. A clear cell on either side is wanted too, and given up only where
 * the forest leaves no such room. `crown` is the column, counted from the
 * left of the spot, of one more cell needed on the row above, for things with
 * something on top.
 */
function openGround(
  options: DecorOptions,
  used: Set<number>,
  width: number,
  count: number,
  rng: Rng,
  crown?: number,
): number[] {
  const { cols, ground, busy } = options;
  const row = (ground - 1) * cols;
  const taken = (cell: number): boolean => busy[cell] === 1 || used.has(cell);
  const clear = (x: number, margin: number): boolean => {
    if (crown !== undefined && taken(row - cols + x + crown)) return false;
    for (let dx = -margin; dx < width + margin; dx++) if (taken(row + x + dx)) return false;
    return true;
  };
  const spots: number[] = [];
  const last = cols - width - 1;
  for (let i = 0; i < count; i++) {
    // Somewhere in its own stretch of the frame, and from there the nearest spot that is free.
    const wanted = 1 + ((i + rng()) / count) * (last - 1);
    let best = -1;
    for (const margin of [1, 0]) {
      for (let x = 1; x <= last; x++) {
        if (clear(x, margin) && (best < 0 || Math.abs(x - wanted) < Math.abs(best - wanted))) best = x;
      }
      if (best >= 0) break;
    }
    if (best < 0) break;
    for (let dx = 0; dx < width; dx++) used.add(row + best + dx);
    if (crown !== undefined) used.add(row - cols + best + crown);
    spots.push(best);
  }
  return spots;
}

/** Sets out an occasion's decorations for one scene. With no occasion there are none. */
export function decorate(options: DecorOptions): Decor {
  const { cols, seed, occasion, leaves, canopy } = options;
  const decor: Decor = { lanterns: [], eggs: [], star: null };
  const rng = mulberry32(seed ^ 0x5bd1e995);
  const used = new Set<number>();

  if (occasion === "halloween") {
    for (const x of openGround(options, used, LANTERN_WIDTH, cols >= 80 ? 4 : 2, rng, STALK_AT)) {
      decor.lanterns.push({ x, face: pick(rng, LANTERN_FACES) });
    }
  }

  if (occasion === "easter") {
    for (const x of openGround(options, used, 1, cols >= 80 ? 9 : 5, rng)) {
      decor.eggs.push({ x, ch: rng() < 0.3 ? "o" : "0", hue: randInt(rng, 0, 2) });
    }
  }

  if (occasion === "christmas") {
    // The star goes on the highest leaf; of several, the one nearest the middle.
    leaves.forEach((leaf, index) => {
      const best = decor.star === null ? null : leaves[decor.star];
      const higher = best === null || leaf.y < best.y;
      const nearer = best !== null && leaf.y === best.y && Math.abs(leaf.x - canopy.x) < Math.abs(best.x - canopy.x);
      if (higher || nearer) decor.star = index;
    });
  }

  return decor;
}

// ── Christmas ───────────────────────────────────────────────────────────

export interface Bulb {
  ch: string;
  kind: string;
  /** How much it lights the air around it. */
  power: number;
}

/** The share of the middle tree's leaves that carry a light. */
const BULB_SHARE = 0.13;
const BULB_KINDS = ["bulb-a", "bulb-b", "bulb-c"];

/**
 * The light strung on one leaf of the middle tree at Christmas, if it has
 * one and it is lit. Each colour blinks on its own beat; a bulb that is out
 * shows the leaf it hangs on. Null on any other occasion.
 */
export function bulbOn(ctx: FestiveContext, leaf: { x: number; y: number }, time: number): Bulb | null {
  if (ctx.occasion !== "christmas") return null;
  const chosen = hash2(leaf.x, leaf.y, ctx.seed + 131);
  if (chosen >= BULB_SHARE) return null;
  const hue = Math.floor((chosen / BULB_SHARE) * BULB_KINDS.length);
  const beat = Math.floor(time * 1.6 + hue * 0.37 + hash2(leaf.y, leaf.x, ctx.seed + 132) * 4);
  if (beat % 4 === 0) return null;
  return { ch: "o", kind: BULB_KINDS[hue], power: 0.16 };
}

/** The star on top of the tree: it twinkles between two shapes. */
export function starGlyph(time: number): string {
  return Math.floor(time * 2.4) % 3 === 0 ? "+" : "*";
}

function snow(ctx: FestiveContext, time: number, out: Festivity): void {
  const { cols, ground, seed, surface } = ctx;
  const width = cols * DOTS_X;
  const soil = ground * DOTS_Y;
  const flakes = Math.round(cols * 1.6);
  for (let i = 0; i < flakes; i++) {
    const a = hash2(i, 1, seed + 151);
    const b = hash2(i, 2, seed + 151);
    const c = hash2(i, 3, seed + 151);
    // Slow: a flake takes most of ten seconds to come down.
    const fall = 5 + a * 7;
    const y = Math.floor(fract(b + (time * fall) / soil) * soil);
    // It wanders from side to side on the way.
    const x = Math.round(c * width + Math.sin(time * (0.5 + b) + i) * 2.5);
    out.dots.set(x, y);
    // The nearer flakes are bigger.
    if (a > 0.7) out.dots.set(x + 1, y);
  }

  // And it has settled: a broken line of white along the ground, deeper in places.
  for (let px = 0; px < width; px++) {
    const lying = hash2(px >> 1, 9, seed + 152);
    if (lying < 0.2) continue;
    out.dots.set(px, surface[px] - 1);
    if (lying > 0.72) out.dots.set(px, surface[px] - 2);
  }
}

// ── New Year ────────────────────────────────────────────────────────────

/** Seconds between the rockets of the show, seconds one climbs, and seconds its sparks last. */
const ROCKET_EVERY = 1.3;
export const ROCKET_RISE = 0.6;
export const ROCKET_BURST = 2;
/** How many dots long the tail of a spark is while it is still flying fast. */
const SPARK_TAIL = 6;
/** A dot is a little wider than it is tall, so a round burst is narrower in dots than it is high. */
const DOT_ASPECT = (COLUMN * DOTS_Y) / DOTS_X;

/**
 * One rocket at one moment of its life. It climbs from the ground to its
 * apex with a short tail, then bursts: sparks fly out fast, slow down, sink,
 * and go out one by one. `x` and `apex` are in dots; `id` only has to tell
 * one rocket's sparks from another's.
 */
function rocket(ctx: FestiveContext, id: number, x: number, apex: number, age: number, out: Festivity): void {
  if (age < 0 || age >= ROCKET_RISE + ROCKET_BURST) return;
  const { seed } = ctx;
  const soil = ctx.ground * DOTS_Y;

  if (age < ROCKET_RISE) {
    const up = age / ROCKET_RISE;
    const y = soil - (soil - apex) * (1 - (1 - up) ** 2);
    for (let tail = 0; tail < 5; tail++) {
      const py = Math.round(y + tail * 1.6);
      if (py < soil) out.dots.set(Math.round(x + Math.sin(py * 0.4 + id) * 0.6), py);
    }
    return;
  }

  const since = age - ROCKET_RISE;
  const sparks = 40 + Math.floor(hash2(id, 1, seed + 140) * 24);
  const reach = soil * (0.22 + 0.14 * hash2(id, 2, seed + 140));
  const fading = smoothstep((since - ROCKET_BURST * 0.4) / (ROCKET_BURST * 0.6));
  for (let i = 0; i < sparks; i++) {
    const angle = ((i + hash2(id * 64 + i, 4, seed + 140) * 0.6) / sparks) * Math.PI * 2;
    // Some fly further than others, so the burst is a full head and not a ring.
    const far = reach * (0.3 + 0.7 * hash2(id * 64 + i, 3, seed + 140));
    // Each spark draws a tail: where it was a moment ago, and the moments before that.
    for (let tail = 0; tail < SPARK_TAIL; tail++) {
      const then = since - tail * 0.035;
      if (then < 0) continue;
      // Toward the end they flicker and go out, the tails first.
      const lit = hash2(id * 64 + i, tail + Math.floor(since * 12) * 7, seed + 141);
      if (lit < fading * (1 + tail * 0.25)) continue;
      const flown = far * (1 - Math.exp(-then * 3.2));
      const px = Math.round(x + (Math.cos(angle) * flown) / DOT_ASPECT);
      const py = Math.round(apex + Math.sin(angle) * flown + 6 * then * then);
      if (py < soil) out.dots.set(px, py);
    }
  }
  // The flash lights the air where it went off.
  if (since < 0.5) out.lights.push({ x: x / DOTS_X, y: apex / DOTS_Y, power: 0.5 * (1 - since / 0.5) });
}

function fireworks(ctx: FestiveContext, time: number, clicks: readonly Click[], out: Festivity): void {
  const { seed } = ctx;
  const width = ctx.cols * DOTS_X;
  const soil = ctx.ground * DOTS_Y;

  // The show: a rocket every beat or so, from somewhere along the frame.
  const beat = Math.floor(time / ROCKET_EVERY);
  for (let k = beat - 2; k <= beat; k++) {
    // Now and then the sky is left dark for a beat.
    if (hash2(k, 1, seed + 139) < 0.22) continue;
    const launched = (k + hash2(k, 2, seed + 139) * 0.6) * ROCKET_EVERY;
    const x = (0.1 + 0.8 * hash2(k, 3, seed + 139)) * width;
    const apex = soil * (0.14 + 0.3 * hash2(k, 4, seed + 139));
    rocket(ctx, k, x, apex, time - launched, out);
  }

  // And one for every click, which bursts where the visitor pointed.
  for (const click of clicks) {
    const id = Math.round(click.x * 7) * 131 + Math.round(click.y * 7);
    const apex = Math.min(soil - 10, Math.max(3, click.y * DOTS_Y));
    rocket(ctx, id, click.x * DOTS_X, apex, click.age, out);
  }
}

// ── Halloween ───────────────────────────────────────────────────────────

function lanterns(ctx: FestiveContext, time: number, out: Festivity): void {
  const row = ctx.ground - 1;
  ctx.decor.lanterns.forEach((lantern, index) => {
    // A candle does not burn evenly.
    const flame = hash2(index, Math.floor(time * 9), ctx.seed + 161);
    const face = flame < 0.18 ? "flame-low" : "flame";
    put(out, ctx, lantern.x, row, "(", "lantern", true);
    for (let k = 0; k < lantern.face.length; k++) put(out, ctx, lantern.x + 1 + k, row, lantern.face[k], face, true);
    put(out, ctx, lantern.x + LANTERN_WIDTH - 1, row, ")", "lantern", true);
    put(out, ctx, lantern.x + STALK_AT, row - 1, ",", "stalk", true);
    out.lights.push({ x: lantern.x + STALK_AT, y: row, power: 0.2 + 0.22 * flame });
  });
}

/** Groups keep a creature whole. The weather's creatures use the low numbers. */
const BAT_GROUP = 100;
const HARE_GROUP = 200;

function bats(ctx: FestiveContext, time: number, out: Festivity): void {
  const { cols, ground, seed } = ctx;
  const count = cols >= 80 ? 4 : 2;
  // Each crosses the frame and a little more, so it leaves before it comes back.
  const span = cols + 8;
  for (let i = 0; i < count; i++) {
    const a = hash2(i, 1, seed + 171);
    const b = hash2(i, 2, seed + 171);
    const c = hash2(i, 3, seed + 171);
    const along = fract(b + (time * (7 + a * 6)) / span) * span - 4;
    const x = i % 2 === 0 ? along : cols - 1 - along;
    // High up, and never on a level course for long.
    const y = 1.5 + c * ground * 0.4 + Math.sin(time * (1.1 + a) + i * 2) * 1.6 + Math.sin(time * 4.3 + i) * 0.4;
    const wings = Math.floor(time * 7 + i * 1.7) % 2 === 0 ? "^v^" : "-v-";
    for (let k = 0; k < 3; k++) put(out, ctx, Math.round(x) - 1 + k, y, wings[k], "bat", false, "forest", BAT_GROUP + i);
  }
}

// ── Easter ──────────────────────────────────────────────────────────────

const EGG_KINDS = ["egg-a", "egg-b", "egg-c"];

function eggs(ctx: FestiveContext, out: Festivity): void {
  for (const egg of ctx.decor.eggs) put(out, ctx, egg.x, ctx.ground - 1, egg.ch, EGG_KINDS[egg.hue], true);
}

/** Seconds from one hop to the next, seconds of it spent in the air, and columns covered. */
const HARE_HOP = 0.8;
const HARE_AIR = 0.45;
const HARE_STEP = 4;
/** Seconds it stays away between one crossing and the next. */
const HARE_AWAY = 5;
const HARE_EARS = "(\\_/)";

function hare(ctx: FestiveContext, time: number, out: Festivity): void {
  const { cols, ground, seed } = ctx;
  // It comes in from one side, crosses in hops, leaves by the other, and after a while comes again.
  const hops = Math.ceil((cols + 12) / HARE_STEP);
  const crossing = hops * HARE_HOP;
  const into = fract(time / (crossing + HARE_AWAY) + hash2(1, 1, seed + 181)) * (crossing + HARE_AWAY);
  if (into >= crossing) return;
  const hop = Math.floor(into / HARE_HOP);
  const air = Math.min(1, (into - hop * HARE_HOP) / HARE_AIR);
  const along = -6 + (hop + smoothstep(air)) * HARE_STEP;
  const left = Math.round(hash2(2, 1, seed + 181) < 0.5 ? along : cols - 5 - along);
  const feet = ground - 1 - Math.round(Math.sin(air * Math.PI) * 1.8);
  const face = fract(time * 0.37) < 0.08 ? "(-.-)" : "(o.o)";
  for (let k = 0; k < HARE_EARS.length; k++) {
    // It passes behind the middle tree, and in front of everything else.
    put(out, ctx, left + k, feet - 1, HARE_EARS[k], "hare", false, "tree", HARE_GROUP);
    put(out, ctx, left + k, feet, face[k], "hare", false, "tree", HARE_GROUP);
  }
}

// ── A moment of an occasion ─────────────────────────────────────────────

/** What a scene has to say for an occasion to be drawn into it. */
export interface FestiveContext extends WeatherContext {
  occasion: Occasion | null;
  decor: Decor;
  /** Row of dots the soil starts at, for every column of dots. */
  surface: Int16Array;
}

export interface Festivity {
  /** Decorations and creatures drawn as characters. */
  cells: SpriteCell[];
  lights: Light[];
  /** Dots behind the trees, in an ink of the occasion's own: snow, fireworks. */
  dots: DotCanvas;
}

function fract(value: number): number {
  return value - Math.floor(value);
}

function put(
  out: Festivity,
  ctx: FestiveContext,
  x: number,
  y: number,
  ch: string,
  kind: string,
  front: boolean,
  behind?: "tree" | "forest",
  group?: number,
): void {
  const cx = Math.round(x);
  const cy = Math.round(y);
  if (cx < 0 || cx >= ctx.cols || cy < 0 || cy >= ctx.rows) return;
  out.cells.push({ x: cx, y: cy, ch, kind, front, behind, group });
}

/**
 * Everything an occasion adds at one moment, apart from the lights on the
 * middle tree, which are part of its leaves (see `bulbOn`). `clicks` are the
 * recent ones: at New Year each sends up a rocket. With no occasion, nothing.
 */
export function celebrate(ctx: FestiveContext, time: number, clicks: readonly Click[] = []): Festivity {
  const out: Festivity = { cells: [], lights: [], dots: new DotCanvas(ctx.cols, ctx.rows) };
  if (ctx.occasion === "christmas") snow(ctx, time, out);
  if (ctx.occasion === "newyear") fireworks(ctx, time, clicks, out);
  if (ctx.occasion === "halloween") {
    lanterns(ctx, time, out);
    bats(ctx, time, out);
  }
  if (ctx.occasion === "easter") {
    eggs(ctx, out);
    hare(ctx, time, out);
  }
  return out;
}
