// The home page's header scene: one tree, grown from the seed, standing in a
// clearing of a forest, under weather that the seed also picks.
//
// Two layers of text make a frame. The landscape (haze, light, soil) is a
// brightness per cell, dithered into characters like a small shader whose
// pixels are letters. Over it go the trees, the undergrowth and whatever is
// moving. Both are pure functions of the scene and the clock.

import { growBonsai, revealTick, type Bonsai } from "./bonsai";
import { bayer, clamp01, ditherChar } from "./dither";
import { FAR_STROKES, farTrunks, growForest, type SceneryCell } from "./forest";
import { fbm, valueNoise } from "./noise";
import { hash2 } from "./prng";
import { gridToHtml, type DrawCell } from "./render";
import {
  fogDensity,
  gustStrength,
  leanGrass,
  moodFromSeed,
  swayOffset,
  weatherAt,
  type Canopy,
  type Light,
  type Mood,
  type WeatherContext,
} from "./weather";

export interface SceneOptions {
  cols: number;
  rows: number;
  seed: number;
  /** Defaults to the weather the seed picks. */
  mood?: Mood;
}

export interface Pointer {
  /** Position in cells. */
  x: number;
  y: number;
}

export interface Ripple {
  x: number;
  y: number;
  /** Seconds since it started. */
  age: number;
}

export interface Scene extends WeatherContext {
  /** The tree in the middle. */
  tree: Bonsai;
  /** Where the tree's own grid sits inside the scene. */
  treeX: number;
  treeY: number;
  /** The forest around it, already cut back from where the tree will stand. */
  scenery: SceneryCell[];
  /** One stroke code per cell above the soil, for the trunks furthest off. */
  farTrunks: Uint8Array;
  /** The moon, as cells. Only the night has one. */
  moon: DrawCell[];
}

export interface FieldInput {
  time: number;
  pointer?: Pointer | null;
  ripples?: readonly Ripple[];
  /** Extra brightness per cell, from `glowOf`: fairies and fireflies light the air. */
  glow?: Float32Array | null;
  /** Cells something is drawn on; the landscape leaves them empty. */
  covered?: Uint8Array | null;
}

export interface FrameInput {
  time: number;
  /** Growth clock of the middle tree. Leave out for a fully grown one. */
  tick?: number;
  pointer?: Pointer | null;
  ripples?: readonly Ripple[];
}

export interface Composition {
  /** One slot per cell: what is drawn there, if anything. */
  grid: (DrawCell | undefined)[];
  /** 1 where the landscape must stay empty. */
  cover: Uint8Array;
  lights: Light[];
}

export interface Frame {
  /** The landscape, as plain text rows. */
  field: string;
  /** Trees and creatures, as HTML rows for a <pre>. */
  actors: string;
}

const GROUND_ROWS = 2;
/** Seconds a ripple lasts. */
export const RIPPLE_LIFE = 1.6;

const WOOD = new Set(["trunk", "branch", "wood"]);

/** How much of a tree the fog can swallow: the far ones nearly whole. */
const FOG_VEIL = { scenery: 1.15, leaf: 0.7, wood: 0.4 };

export function createScene(options: SceneOptions): Scene {
  const { cols, rows, seed } = options;
  const mood = options.mood ?? moodFromSeed(seed);
  const ground = rows - GROUND_ROWS;

  const treeHeight = Math.max(6, ground - 1);
  const treeWidth = Math.max(16, Math.min(cols - 2, Math.round(treeHeight * 3)));
  const tree = growBonsai({ width: treeWidth, height: treeHeight, seed, pot: false, roots: true });
  const treeX = Math.round((cols - treeWidth) / 2);
  const treeY = ground - treeHeight;

  // Measure the grown tree: where its foot is and where its leaves are.
  let footSum = 0;
  let footCount = 0;
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  const taken = new Uint8Array(cols * rows);
  for (const cell of tree.cells) {
    const x = cell.x + treeX;
    const y = cell.y + treeY;
    if (cell.kind === "trunk" && cell.y === treeHeight - 1) {
      footSum += x;
      footCount += 1;
    }
    if (cell.kind === "leaf") {
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    // The forest keeps one column back from the tree on either side.
    for (let dx = -1; dx <= 1; dx++) {
      if (x + dx >= 0 && x + dx < cols && y >= 0 && y < rows) taken[y * cols + x + dx] = 1;
    }
  }
  const trunkX = footCount > 0 ? Math.round(footSum / footCount) : Math.round(cols / 2);
  const canopy: Canopy = {
    x: (left + right) / 2,
    y: (top + bottom) / 2,
    rx: Math.max(4, (right - left) / 2),
    ry: Math.max(2, (bottom - top) / 2),
  };

  const clearing = { left: treeX + Math.round(treeWidth * 0.22), right: treeX + Math.round(treeWidth * 0.78) };
  const scenery = growForest({ cols, rows, ground, seed, clearing }).filter((cell) => !taken[cell.y * cols + cell.x]);

  const moon = mood === "night" ? placeMoon(cols, rows, seed, taken, scenery) : [];

  return {
    cols,
    rows,
    seed,
    mood,
    ground,
    canopy,
    trunkX,
    tree,
    treeX,
    treeY,
    scenery,
    farTrunks: farTrunks(cols, ground, seed),
    moon,
  };
}

/**
 * A dithered disc, put where the least of it is hidden: it tries every spot
 * along the top of the frame and keeps the one with the fewest leaves and
 * trunks in front.
 */
function placeMoon(cols: number, rows: number, seed: number, taken: Uint8Array, scenery: readonly SceneryCell[]): DrawCell[] {
  const radius = Math.max(2, Math.min(3, rows * 0.14));
  // Rows are about twice as tall as columns are wide, so the disc spans twice as many columns.
  const halfWidth = Math.ceil(radius * 2);
  const busy = Uint8Array.from(taken);
  for (const cell of scenery) busy[cell.y * cols + cell.x] = 1;

  const cy = Math.round(radius + 1);
  let best = Math.min(cols - 1, halfWidth);
  let fewest = Infinity;
  for (let cx = halfWidth + 1; cx < cols - halfWidth - 1; cx++) {
    let hidden = 0;
    for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(rows - 1, Math.ceil(cy + radius)); y++) {
      for (let x = cx - halfWidth; x <= cx + halfWidth; x++) hidden += busy[y * cols + x];
    }
    if (hidden < fewest) {
      fewest = hidden;
      best = cx;
    }
  }

  const cells: DrawCell[] = [];
  for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++) {
    for (let x = best - halfWidth; x <= best + halfWidth; x++) {
      if (x < 0 || x >= cols || y < 0 || y >= rows) continue;
      const distance = Math.hypot((x - best) * 0.5, y - cy) / radius;
      if (distance >= 1) continue;
      // A soft rim, and darker seas inside.
      if (distance > 0.78 && (1 - distance) / 0.22 <= bayer(x, y)) continue;
      const sea = fbm(x * 0.28, y * 0.55, seed + 7, 2) > 0.58 ? 0.4 : 0;
      cells.push({ x, y, ch: ditherChar(0.95 - sea, x, y, ".:*%#@"), kind: "moon" });
    }
  }
  return cells;
}

// ── The landscape ───────────────────────────────────────────────────────

interface Air {
  scene: Scene;
  x: number;
  y: number;
  time: number;
  /** 0 at the soil, 1 at the top of the frame. */
  height: number;
  /** Haze gathers at mid height, between the undergrowth and the canopy. */
  band: number;
}

/** Nearly clear air, and slanted shafts of sun coming through the canopy. */
function dayAir(air: Air): number {
  const { scene, x, y, time } = air;
  const across = x - y * 1.4;
  const shaft = Math.max(0, Math.sin(across * 0.13 + scene.seed * 0.7 + time * 0.04));
  const broken = 0.4 + 0.6 * valueNoise(across * 0.05, 2.5, scene.seed + 19);
  return 0.015 + 0.03 * air.band + shaft ** 4 * broken * 0.34;
}

/** Dark, with a few stars in the gaps overhead. */
function nightAir(air: Air): number {
  const { scene, x, y, time } = air;
  const star = hash2(x, y, scene.seed + 11);
  if (star < 0.03 && air.height > 0.6) {
    const twinkle = 0.5 + 0.5 * Math.sin(time * (1 + star * 60) + star * 900);
    return 0.14 + twinkle * 0.45;
  }
  return 0.02 * air.band;
}

/** Grey, with a texture that runs downward. */
function rainAir(air: Air): number {
  const { scene, x, y, time } = air;
  const streak = valueNoise(x * 1.3, y * 0.3 - time * 6, scene.seed + 17) > 0.74 ? 0.09 : 0;
  return 0.01 + streak;
}

/** Banks of fog. */
function fogAir(air: Air): number {
  const { scene, x, y, time } = air;
  return 0.05 + fogDensity(scene.seed, x, y, time, scene.rows) * 0.55;
}

/** Daylight, with streaks of air moving through it. */
function windAir(air: Air): number {
  const { scene, x, y, time } = air;
  const flow = fbm(x * 0.03 - time * 0.55, y * 0.8 + Math.sin(x * 0.05 - time) * 0.4, scene.seed + 9, 2);
  return 0.01 + 0.02 * air.band + clamp01((flow - 0.55) / 0.2) * 0.24;
}

const AIR: Record<Mood, (air: Air) => number> = {
  day: dayAir,
  night: nightAir,
  rain: rainAir,
  fog: fogAir,
  wind: windAir,
};

/** How light the soil is in each mood. */
const SOIL: Record<Mood, number> = { day: 1, night: 0.6, rain: 0.85, fog: 0.9, wind: 1 };

/** Brightness of one cell of the landscape, 0 (nothing) to 1 (solid). */
export function fieldIntensity(scene: Scene, x: number, y: number, input: FieldInput): number {
  const { seed, ground, mood } = scene;
  let value: number;

  if (y >= ground) {
    const depth = (y - ground) / GROUND_ROWS;
    value = (0.34 + depth * 0.3 + fbm(x * 0.18, y * 0.6, seed + 5, 2) * 0.28) * SOIL[mood];
  } else {
    const height = (ground - y) / ground;
    const offset = (height - 0.45) / 0.35;
    value = AIR[mood]({ scene, x, y, time: input.time, height, band: Math.exp(-offset * offset) });
  }

  if (input.pointer) {
    const dx = (x - input.pointer.x) * 0.5;
    const dy = y - input.pointer.y;
    value += 0.75 * Math.exp(-(dx * dx + dy * dy) / 9);
  }

  if (input.ripples) {
    for (const ripple of input.ripples) {
      if (ripple.age < 0 || ripple.age > RIPPLE_LIFE) continue;
      const distance = Math.hypot((x - ripple.x) * 0.5, y - ripple.y);
      const ring = distance - ripple.age * 9;
      value += 0.6 * Math.exp(-ring * ring) * (1 - ripple.age / RIPPLE_LIFE);
    }
  }

  if (input.glow) value += input.glow[y * scene.cols + x];

  return clamp01(value);
}

/**
 * The light of every fairy and firefly, added up per cell. Each one only
 * reaches a few cells, so it is splatted once here instead of being asked
 * about at every cell of the landscape.
 */
export function glowOf(scene: Scene, lights: readonly Light[]): Float32Array {
  const { cols, rows } = scene;
  const glow = new Float32Array(cols * rows);
  for (const light of lights) {
    const top = Math.max(0, Math.ceil(light.y - 3));
    const bottom = Math.min(rows - 1, Math.floor(light.y + 3));
    const left = Math.max(0, Math.ceil(light.x - 6));
    const right = Math.min(cols - 1, Math.floor(light.x + 6));
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        // Rows are about twice as tall as columns are wide.
        const dx = (x - light.x) * 0.5;
        const dy = y - light.y;
        glow[y * cols + x] += light.power * Math.exp(-(dx * dx + dy * dy) / 2.2);
      }
    }
  }
  return glow;
}

/** Above this brightness, light or fog hides a far trunk. */
const FAR_TRUNK_FADES = 0.3;

/**
 * The character for one cell of the landscape. Mostly that is its brightness,
 * dithered. A far trunk draws a broken line instead, unless something bright
 * (a sunbeam, fog, the pointer's light) is in front of it.
 */
export function fieldGlyph(scene: Scene, x: number, y: number, input: FieldInput): string {
  const value = fieldIntensity(scene, x, y, input);
  const stroke = y < scene.ground ? scene.farTrunks[y * scene.cols + x] : 0;
  if (stroke > 0 && value < FAR_TRUNK_FADES) {
    // Bark is not a ruled line either: here and there a stroke breaks.
    return hash2(x, y, scene.seed + 23) < 0.12 ? ":" : FAR_STROKES[stroke];
  }
  return ditherChar(value, x, y);
}

/** One frame of the landscape as text rows joined by newlines. */
export function renderField(scene: Scene, input: FieldInput): string {
  const { cols, rows } = scene;
  const lines: string[] = [];
  for (let y = 0; y < rows; y++) {
    let line = "";
    for (let x = 0; x < cols; x++) {
      line += input.covered && input.covered[y * cols + x] ? " " : fieldGlyph(scene, x, y, input);
    }
    lines.push(line);
  }
  return lines.join("\n");
}

// ── Trees and creatures ─────────────────────────────────────────────────

/**
 * Everything drawn over the landscape at one moment: the forest, the middle
 * tree as far as it has grown, and the weather's creatures. The wind moves
 * leaves here, and the fog takes cells away.
 */
export function compose(scene: Scene, input: { time: number; tick?: number }): Composition {
  const { cols, rows, ground, seed, mood } = scene;
  const { time } = input;
  const tick = input.tick ?? Infinity;
  const grid: (DrawCell | undefined)[] = new Array<DrawCell | undefined>(cols * rows);
  const cover = new Uint8Array(cols * rows);
  const windy = mood === "wind";
  const foggy = mood === "fog";

  // Where a tree stands. Creatures behind the trees are hidden by these cells only.
  const solid = new Uint8Array(cols * rows);
  // Trees keep a clear column on either side; small things only their own cell.
  const place = (x: number, y: number, ch: string, kind: string, margin: number): void => {
    if (x < 0 || x >= cols || y < 0 || y >= rows) return;
    grid[y * cols + x] = { x, y, ch, kind };
    if (margin > 0) solid[y * cols + x] = 1;
    for (let dx = -margin; dx <= margin; dx++) {
      if (x + dx >= 0 && x + dx < cols) cover[y * cols + x + dx] = 1;
    }
  };
  const veiled = (x: number, y: number, veil: number): boolean =>
    foggy && fogDensity(seed, x, y, time, rows) * veil > bayer(x, y);
  // A leaf the wind has moved never lands on top of wood.
  const onWood = (x: number, y: number): boolean => WOOD.has(grid[y * cols + x]?.kind ?? "");

  // Furthest first: whatever is placed later is drawn over it.
  for (const cell of scene.moon) place(cell.x, cell.y, cell.ch, cell.kind, 0);

  for (const cell of scene.scenery) {
    if (veiled(cell.x, cell.y, FOG_VEIL.scenery)) continue;
    let { x, ch } = cell;
    if (windy && cell.sways) {
      if (cell.kind === "grass") ch = leanGrass(ch, gustStrength(x, time));
      else x += swayOffset(cell.x, cell.y, time, ground);
      if (x !== cell.x && onWood(x, cell.y)) continue;
    }
    place(x, cell.y, ch, cell.kind, 1);
  }

  for (const cell of scene.tree.cells) {
    if (revealTick(cell) > tick) continue;
    const y = cell.y + scene.treeY;
    const home = cell.x + scene.treeX;
    const leaf = cell.kind === "leaf";
    if (veiled(home, y, leaf ? FOG_VEIL.leaf : FOG_VEIL.wood)) continue;
    const x = windy && leaf ? home + swayOffset(home, y, time, ground) : home;
    if (x !== home && onWood(x, y)) continue;
    place(x, y, cell.ch, cell.kind, 1);
  }

  const weather = weatherAt(scene, time);
  // A creature behind the trees is hidden as soon as any part of it is.
  const hidden = new Set<number>();
  for (const sprite of weather.cells) {
    if (!sprite.front && sprite.group !== undefined && solid[sprite.y * cols + sprite.x]) hidden.add(sprite.group);
  }
  for (const sprite of weather.cells) {
    if (!sprite.front && (solid[sprite.y * cols + sprite.x] || hidden.has(sprite.group ?? -1))) continue;
    place(sprite.x, sprite.y, sprite.ch, sprite.kind, 0);
  }

  return { grid, cover, lights: weather.lights };
}

/** Both layers of one frame. */
export function renderFrame(scene: Scene, input: FrameInput): Frame {
  const { grid, cover, lights } = compose(scene, input);
  return {
    field: renderField(scene, {
      time: input.time,
      pointer: input.pointer,
      ripples: input.ripples,
      glow: lights.length > 0 ? glowOf(scene, lights) : null,
      covered: cover,
    }),
    actors: gridToHtml(scene.cols, scene.rows, grid),
  };
}
