// Clicks. A click on the scene sends out a ring of light, and the forest
// reacts to it: fairies bolt, frogs leap out of the ring's way when it gets
// to them, and on a windy day it shakes leaves off the middle tree.
//
// The page keeps a short list of recent clicks and hands it to every frame.
// A reaction is therefore still a plain function: of the seed, the clock, and
// where and how long ago the clicks were. Nothing in the scene remembers one.

import { DOTS_Y } from "./dots";

export interface Click {
  /** Position in character cells. */
  x: number;
  y: number;
  /** Seconds since it happened. */
  age: number;
}

/** Seconds the ring of a click stays visible. */
export const RIPPLE_LIFE = 1.6;
/** Dot heights the ring travels per second. */
export const RIPPLE_SPEED = 36;
/** Rows the ring travels per second. */
export const RING_ROWS_PER_SECOND = RIPPLE_SPEED / DOTS_Y;
/** Seconds after which nothing in the scene is still reacting to a click. */
export const CLICK_MEMORY = 10;
/** A column is this much of a row's height on screen. */
export const COLUMN = 0.6;

/** How far apart two cells are on screen, in row heights. */
export function rowsApart(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot((ax - bx) * COLUMN, ay - by);
}

/** Seconds since the ring of a click passed over a cell. Negative while it is still on its way. */
export function sinceReached(click: Click, x: number, y: number): number {
  return click.age - rowsApart(click.x, click.y, x, y) / RING_ROWS_PER_SECOND;
}

/** 0 below 0, 1 above 1, and an eased curve between. */
export function smoothstep(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

/**
 * How far a fright has driven something off, 0 to 1. It sets off slowly and
 * gathers speed, and is all the way out after `bolt` seconds; it stays away
 * until `away` seconds have passed, and then takes `back` seconds to return.
 * `since` is the time since the fright reached it.
 */
export function fright(since: number, bolt: number, away: number, back: number): number {
  if (since <= 0) return 0;
  const out = since >= bolt ? 1 : (since / bolt) ** 2;
  return out * (1 - smoothstep((since - away) / back));
}
