// The home page's header scene: one tree, grown from the seed, standing in a
// clearing of a forest, under weather that the seed also picks.
//
// A frame is a stack of text layers on one character grid. Some are set in
// ordinary characters: leaves, grass, fairies, frogs. The rest are set in
// Braille patterns, where every character is a 2x4 block of dots, so light,
// soil, rain and wood are drawn at eight times the resolution of the letters
// around them. Every layer is a function of the scene, the clock and what the
// visitor is doing: where the pointer is, where the recent clicks were, and
// how the fog has been stirred.
//
// On a few days of the year the scene is given an occasion, which adds
// decorations to all this without changing any of it (see occasions.ts).

import { COLUMN, RIPPLE_LIFE, RIPPLE_SPEED, type Click } from "./clicks";
import { bayer, clamp01 } from "./dither";
import { DOTS_X, DOTS_Y, DotCanvas } from "./dots";
import type { Flow } from "./flow";
import { farTrunks, growForest, type SceneryCell } from "./forest";
import { fbm, valueNoise } from "./noise";
import { bulbOn, celebrate, decorate, starGlyph, type Decor, type Occasion } from "./occasions";
import { hash2, mulberry32, randInt, randRange } from "./prng";
import { gridToHtml, type DrawCell } from "./render";
import type { WoodDot } from "./timber";
import { growTree, leafReveal, type Tree } from "./tree";
import {
  fogDensity,
  gustStrength,
  leanGrass,
  moodFromSeed,
  swayOffset,
  tornLeaf,
  weatherAt,
  type Canopy,
  type Light,
  type Mood,
  type SpriteCell,
  type WeatherContext,
} from "./weather";

export interface SceneOptions {
  cols: number;
  rows: number;
  seed: number;
  /** Defaults to the weather the seed picks. */
  mood?: Mood;
  /** A day the forest keeps. Leave out for an ordinary day. */
  occasion?: Occasion | null;
}

export interface Pointer {
  /** Position in character cells. */
  x: number;
  y: number;
}

export interface Star {
  /** Position in dots. */
  x: number;
  y: number;
  rate: number;
  phase: number;
}

export interface Moon {
  /** The lit dots. */
  ink: DotCanvas;
  /** The whole disc, seas included: nothing behind it shows through. */
  disc: DotCanvas;
}

/** The wood of a scene on a clear day with the tree fully grown, drawn once. */
interface Still {
  treeInk: DotCanvas;
  forestInk: DotCanvas;
  solid: DotCanvas;
}

export interface Scene extends WeatherContext {
  /** The tree in the middle. */
  tree: Tree;
  /** The leafy part of the forest, already cut back from where the tree stands. */
  scenery: SceneryCell[];
  /** The forest's trunks, in dots. */
  forestWood: WoodDot[];
  /** Hairline trunks furthest off, and blades of grass along the soil line. */
  farTrunks: DotCanvas;
  blades: DotCanvas;
  /** Row of dots the soil starts at, for every column of dots. It is not level. */
  surface: Int16Array;
  /** Brightness of every dot of soil, from row `soilTop` of dots down. */
  soil: Float32Array;
  soilTop: number;
  /** Only the night has a moon and stars. */
  moon: Moon | null;
  stars: Star[];
  /** 1 for every character cell that holds a trunk. Loose leaves stay off these. */
  woodCells: Uint8Array;
  still: Still;
  /** The occasion the scene is dressed for, if any, and the decorations that stay put. */
  occasion: Occasion | null;
  decor: Decor;
}

export interface FieldInput {
  time: number;
  /** Extra brightness per cell, from `glowOf`: fairies and fireflies light the air. */
  glow?: Float32Array | null;
  /** Fog thickness per cell, if it has already been worked out for this frame. */
  fog?: Float32Array | null;
  /** The share of its air each cell has lost to the pointer, where the fog has been stirred. */
  thin?: Float32Array | null;
}

export interface FrameInput {
  time: number;
  /** Growth clock of the middle tree. Leave out for a fully grown one. */
  tick?: number;
  pointer?: Pointer | null;
  /** Recent clicks. Each sends out a ring, and the ring startles what it reaches. */
  clicks?: readonly Click[];
  /** How the pointer has stirred the fog. Only a foggy scene looks at it. */
  flow?: Flow | null;
}

export interface Composition {
  /** One slot per character cell: the glyph drawn there, if any. */
  grid: (DrawCell | undefined)[];
  /** 1 for every cell that holds a glyph. No dot layer draws in those. */
  cover: Uint8Array;
  /** The forest's trunks and the middle tree's wood, as inked dots. */
  forest: DotCanvas;
  wood: DotCanvas;
  /** Dots behind the trees (moon, stars, rain, wind) and in front of them (fireflies, dust). */
  sky: DotCanvas;
  sparks: DotCanvas;
  /** What an occasion puts in the air behind the trees: snow, fireworks. Empty on an ordinary day. */
  festive: DotCanvas;
  /** Dots the landscape stays out of: all the wood, and a dot's margin round it. */
  solid: DotCanvas;
  lights: Light[];
  fog: Float32Array | null;
}

export interface Frame {
  /** Dot layers, back to front, as rows of Braille text. */
  field: string;
  /** The pointer's light and the rings of clicks. Empty when there are none. */
  light: string;
  sky: string;
  /** An occasion's snow or fireworks, in an ink of its own. Empty on an ordinary day. */
  festive: string;
  forest: string;
  wood: string;
  /** Leaves and creatures, as HTML rows for a <pre>. */
  glyphs: string;
  sparks: string;
}

const GROUND_ROWS = 2;
/** A dot is a little wider than it is tall. Distances are measured in dot heights. */
const DOT_ASPECT = (COLUMN * DOTS_Y) / DOTS_X;

/** How much of a tree the fog can swallow: the far ones nearly whole. */
const FOG_VEIL = { scenery: 1.15, forest: 0.95, leaf: 0.7, wood: 0.4 };
/** Above this brightness, light or fog hides a far trunk. */
const FAR_TRUNK_FADES = 0.3;
/** How far above or below the soil line the ground can sit, in dots. */
const SURFACE_BUMP = 2;

export function createScene(options: SceneOptions): Scene {
  const { cols, rows, seed } = options;
  const mood = options.mood ?? moodFromSeed(seed);
  const ground = rows - GROUND_ROWS;
  const width = cols * DOTS_X;
  const height = rows * DOTS_Y;

  const tree = growTree({ cols, rows, ground, seed });

  // Measure the grown tree: where its leaves are, and which cells it needs to itself.
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  const taken = new Uint8Array(cols * rows);
  const keep = (x: number, y: number): void => {
    // The forest keeps one column back from the tree on either side.
    for (let dx = -1; dx <= 1; dx++) {
      if (x + dx >= 0 && x + dx < cols) taken[y * cols + x + dx] = 1;
    }
  };
  for (const leaf of tree.leaves) {
    left = Math.min(left, leaf.x);
    right = Math.max(right, leaf.x);
    top = Math.min(top, leaf.y);
    bottom = Math.max(bottom, leaf.y);
    keep(leaf.x, leaf.y);
  }
  const treeBody = new DotCanvas(cols, rows);
  const treeInk = new DotCanvas(cols, rows);
  for (const dot of tree.wood) {
    treeBody.set(dot.x, dot.y);
    if (dot.ink) treeInk.set(dot.x, dot.y);
    keep(dot.x >> 1, dot.y >> 2);
  }
  const canopy: Canopy = {
    x: (left + right) / 2,
    y: (top + bottom) / 2,
    rx: Math.max(4, (right - left) / 2),
    ry: Math.max(2, (bottom - top) / 2),
  };

  const reach = Math.max(6, Math.round(Math.min(cols * 0.3, (right - left) * 0.32)));
  const clearing = { left: tree.trunkX - reach, right: tree.trunkX + reach };
  const forest = growForest({ cols, rows, ground, seed, clearing, reserved: taken });
  const scenery = forest.cells.filter((cell) => !taken[cell.y * cols + cell.x]);

  const forestBody = new DotCanvas(cols, rows);
  const forestInk = new DotCanvas(cols, rows);
  const woodCells = Uint8Array.from(tree.trunkCells);
  for (const dot of forest.wood) {
    forestBody.set(dot.x, dot.y);
    if (dot.ink) forestInk.set(dot.x, dot.y);
    woodCells[(dot.y >> 2) * cols + (dot.x >> 1)] = 1;
  }
  // The middle tree stands in front: the forest stops a dot short of it.
  forestInk.cut(treeBody.halo());
  const solid = treeBody.copy();
  solid.add(forestBody);

  // The ground: an uneven line, textured soil under it, blades of grass on it.
  const surface = new Int16Array(width);
  const soilLine = ground * DOTS_Y;
  const soilTop = soilLine - SURFACE_BUMP;
  const soil = new Float32Array(width * (height - soilTop));
  const blades = new DotCanvas(cols, rows);
  for (let px = 0; px < width; px++) {
    surface[px] = soilLine + Math.round((valueNoise(px * 0.07, 0.5, seed + 5) - 0.5) * 2 * SURFACE_BUMP);
    for (let py = surface[px]; py < height; py++) {
      const depth = (py - surface[px]) / (GROUND_ROWS * DOTS_Y);
      // The top row of dots is solid: the line the forest stands on.
      soil[(py - soilTop) * width + px] =
        py === surface[px] ? 1 : 0.26 + depth * 0.42 + fbm(px * 0.09, py * 0.3, seed + 5, 2) * 0.3;
    }
    const blade = hash2(px, 3, seed + 49);
    if (blade < 0.2) {
      const tall = 1 + Math.floor((blade / 0.2) * 3);
      for (let k = 1; k <= tall; k++) blades.set(px + (k === 3 ? 1 : 0), surface[px] - k);
    }
  }

  const sky = mood === "night" ? nightSky(cols, rows, ground, seed, taken, scenery, woodCells) : null;

  // Where a decoration may not stand: on a tree, or on anything planted other than grass.
  const occasion = options.occasion ?? null;
  const busy = Uint8Array.from(taken);
  for (let i = 0; i < busy.length; i++) if (woodCells[i]) busy[i] = 1;
  for (const cell of scenery) if (cell.kind !== "grass") busy[cell.y * cols + cell.x] = 1;
  const decor = decorate({ cols, ground, seed, occasion, busy, leaves: tree.leaves, canopy });

  return {
    cols,
    rows,
    seed,
    mood,
    ground,
    canopy,
    trunkX: tree.trunkX,
    tree,
    scenery,
    forestWood: forest.wood,
    farTrunks: farTrunks(cols, rows, ground, seed),
    blades,
    surface,
    soil,
    soilTop,
    moon: sky ? sky.moon : null,
    stars: sky ? sky.stars : [],
    woodCells,
    still: { treeInk, forestInk, solid: solid.halo() },
    occasion,
    decor,
  };
}

/**
 * A moon and stars. The moon is a dithered disc, put where the least of it is
 * hidden: it tries every spot along the top of the frame and keeps the one
 * with the fewest leaves and trunks in front.
 */
function nightSky(
  cols: number,
  rows: number,
  ground: number,
  seed: number,
  taken: Uint8Array,
  scenery: readonly SceneryCell[],
  woodCells: Uint8Array,
): { moon: Moon; stars: Star[] } {
  const radius = Math.max(2, Math.min(3, rows * 0.14));
  const halfWidth = Math.ceil((radius * DOTS_Y) / DOT_ASPECT / DOTS_X);
  const busy = Uint8Array.from(taken);
  for (const cell of scenery) busy[cell.y * cols + cell.x] = 1;
  for (let i = 0; i < busy.length; i++) if (woodCells[i]) busy[i] = 1;

  const row = Math.round(radius + 1);
  let best = Math.min(cols - 1, halfWidth);
  let fewest = Infinity;
  for (let cx = halfWidth + 1; cx < cols - halfWidth - 1; cx++) {
    let hidden = 0;
    for (let y = Math.max(0, Math.floor(row - radius)); y <= Math.min(rows - 1, Math.ceil(row + radius)); y++) {
      for (let x = cx - halfWidth; x <= cx + halfWidth; x++) hidden += busy[y * cols + x];
    }
    if (hidden < fewest) {
      fewest = hidden;
      best = cx;
    }
  }

  const ink = new DotCanvas(cols, rows);
  const disc = new DotCanvas(cols, rows);
  const cx = best * DOTS_X + 1;
  const cy = row * DOTS_Y + 2;
  const r = radius * DOTS_Y;
  for (let py = Math.floor(cy - r); py <= Math.ceil(cy + r); py++) {
    for (let px = Math.floor(cx - r); px <= Math.ceil(cx + r); px++) {
      const distance = Math.hypot((px - cx) * DOT_ASPECT, py - cy) / r;
      if (distance >= 1) continue;
      disc.set(px, py);
      // Bright, with darker seas, and a rim that is always lit so the disc reads as round.
      const sea = fbm(px * 0.11, py * 0.13, seed + 7, 2) > 0.55;
      if (distance > 0.88 || (sea ? 0.42 : 0.94) > bayer(px, py)) ink.set(px, py);
    }
  }

  const rng = mulberry32(seed ^ 0x1b873593);
  const stars: Star[] = [];
  const count = Math.round((cols * ground) / 26);
  for (let i = 0; i < count; i++) {
    stars.push({
      x: randInt(rng, 0, cols * DOTS_X - 1),
      // Thick overhead, thinning out toward the trees.
      y: Math.floor(rng() ** 1.7 * ground * DOTS_Y * 0.7),
      rate: randRange(rng, 0.6, 3.2),
      phase: randRange(rng, 0, Math.PI * 2),
    });
  }
  return { moon: { ink, disc }, stars };
}

// ── The landscape ───────────────────────────────────────────────────────

/** How light the soil is in each mood. */
const SOIL: Record<Mood, number> = { day: 1, night: 0.62, rain: 0.88, fog: 0.9, wind: 1 };

/** The flow, if it is this scene's and there is anything moving in it. */
function stirOf(scene: Scene, flow?: Flow | null): Flow | null {
  return flow && flow.moving && scene.mood === "fog" && flow.cols === scene.cols && flow.rows === scene.rows ? flow : null;
}

/** How thick a heap of pushed-up fog can get, on top of whatever fog was there. */
const HEAPED_FOG = 0.75;

/**
 * Fog thickness for every cell. Where the pointer has stirred it, the fog in
 * a cell is the fog that was carried there, less what was pushed out of it or
 * plus what was heaped up in it.
 */
export function fogLevels(scene: Scene, time: number, flow?: Flow | null): Float32Array {
  const { cols, rows, seed } = scene;
  const fog = new Float32Array(cols * rows);
  const stirred = stirOf(scene, flow);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const index = y * cols + x;
      if (!stirred) {
        fog[index] = fogDensity(seed, x, y, time, rows);
        continue;
      }
      const carried = fogDensity(seed, x - stirred.shiftX[index], y - stirred.shiftY[index], time, rows);
      const gap = stirred.gap[index];
      fog[index] = gap >= 0 ? carried * (1 - gap) : Math.min(1, carried - gap * HEAPED_FOG);
    }
  }
  return fog;
}

/**
 * Brightness of the air in one character cell, before anything finer is
 * added. The slow, smooth things live here (haze, fog), which is why one
 * value per cell is enough.
 */
function airLevel(
  scene: Scene,
  x: number,
  y: number,
  time: number,
  fog: Float32Array | null,
  thin: Float32Array | null,
): number {
  const { ground, mood } = scene;
  const height = (ground - y) / ground;
  // Haze gathers at mid height, between the undergrowth and the canopy.
  const offset = (height - 0.45) / 0.35;
  const band = Math.exp(-offset * offset);
  if (mood === "fog") {
    const density = fog ? fog[y * scene.cols + x] : fogDensity(scene.seed, x, y, time, scene.rows);
    // Where the pointer has parted the fog, the thin haze between the banks goes with it.
    return 0.05 * (thin ? 1 - Math.max(0, thin[y * scene.cols + x]) : 1) + density * 0.55;
  }
  // Rain raises a mist off the ground.
  if (mood === "rain") return 0.012 + 0.1 * Math.exp(-(ground - 1 - y) / 1.4);
  if (mood === "night") return 0.02 * band;
  return 0.012 + 0.018 * band;
}

/**
 * Shafts of sun slanting down through the canopy. They depend only on how far
 * along the slant a dot is, so one frame's worth fits in a short table.
 */
function sunbeams(scene: Scene, time: number): (px: number, py: number) => number {
  const width = scene.cols * DOTS_X;
  const soil = scene.ground * DOTS_Y;
  const slant = 0.7;
  const table = new Float32Array(Math.ceil(width + soil * slant) + 2);
  for (let i = 0; i < table.length; i++) {
    // Measured in cells, so the beams are as wide on a phone as on a desk.
    const across = (i - soil * slant) / DOTS_X;
    const shaft = Math.max(0, Math.sin(across * 0.15 + scene.seed * 0.7 + time * 0.04));
    const broken = 0.35 + 0.65 * valueNoise(across * 0.06, 2.5, scene.seed + 19);
    table[i] = shaft ** 5 * broken * 0.4;
  }
  return (px, py) => {
    const index = Math.max(0, Math.round(px - py * slant + soil * slant));
    // Brightest where they come in, fading on the way down.
    return table[index] * (0.4 + (0.6 * Math.max(0, soil - py)) / soil);
  };
}

/**
 * Brightness of the landscape at any dot of one frame, 0 (nothing) to 1
 * (solid). What is slow to work out is worked out once per cell and kept.
 */
export class FieldSampler {
  private readonly levels: Float32Array;
  private readonly beams: ((px: number, py: number) => number) | null;
  private readonly width: number;

  constructor(
    private readonly scene: Scene,
    private readonly input: FieldInput,
  ) {
    this.width = scene.cols * DOTS_X;
    this.levels = new Float32Array(scene.cols * scene.rows).fill(-1);
    this.beams = scene.mood === "day" ? sunbeams(scene, input.time) : null;
  }

  /** The air of one character cell: haze or fog, plus the glow of anything alight nearby. */
  level(x: number, y: number): number {
    const index = y * this.scene.cols + x;
    let level = this.levels[index];
    if (level < 0) {
      level = airLevel(this.scene, x, y, this.input.time, this.input.fog ?? null, this.input.thin ?? null);
      if (this.input.glow) level += this.input.glow[index];
      this.levels[index] = level;
    }
    return level;
  }

  at(px: number, py: number): number {
    const { scene } = this;
    let value: number;
    if (py >= scene.surface[px]) {
      value = scene.soil[(py - scene.soilTop) * this.width + px];
      // The ground line is drawn whole in any light; only the soil under it dims.
      if (py > scene.surface[px]) value *= SOIL[scene.mood];
    } else {
      value = this.level(px >> 1, py >> 2);
      if (this.beams) value += this.beams(px, py);
    }
    return clamp01(value);
  }
}

/** How far the pointer's light reaches, in dot heights. */
const POINTER_REACH = 30;
/** How far either side of a click's ring its light reaches. */
const RING_REACH = 8;

/**
 * Brightness the visitor adds, for every dot: a pool of light under the
 * pointer and a ring spreading from each click. Null when there is neither.
 */
export function lightLevels(
  scene: Scene,
  input: { pointer?: Pointer | null; clicks?: readonly Click[] },
): Float32Array | null {
  const width = scene.cols * DOTS_X;
  const height = scene.rows * DOTS_Y;
  // A click is remembered for longer than its ring is seen.
  const rings = (input.clicks ?? []).filter((click) => click.age >= 0 && click.age <= RIPPLE_LIFE);
  if (!input.pointer && rings.length === 0) return null;

  const light = new Float32Array(width * height);
  // Every source only reaches so far, so only the dots inside that reach are visited.
  const shine = (cx: number, cy: number, reach: number, at: (distance: number) => number): void => {
    const top = Math.max(0, Math.floor(cy - reach));
    const bottom = Math.min(height - 1, Math.ceil(cy + reach));
    const left = Math.max(0, Math.floor(cx - reach / DOT_ASPECT));
    const right = Math.min(width - 1, Math.ceil(cx + reach / DOT_ASPECT));
    for (let py = top; py <= bottom; py++) {
      for (let px = left; px <= right; px++) {
        const distance = Math.hypot((px - cx) * DOT_ASPECT, py - cy);
        if (distance <= reach) light[py * width + px] += at(distance);
      }
    }
  };

  if (input.pointer) {
    shine(input.pointer.x * DOTS_X, input.pointer.y * DOTS_Y, POINTER_REACH, (distance) =>
      0.85 * Math.exp(-(distance * distance) / 150),
    );
  }
  for (const click of rings) {
    const reach = click.age * RIPPLE_SPEED;
    const power = 0.95 * (1 - click.age / RIPPLE_LIFE);
    shine(click.x * DOTS_X, click.y * DOTS_Y, reach + RING_REACH, (distance) => {
      const off = distance - reach;
      return off < -RING_REACH ? 0 : power * Math.exp(-(off * off) / 9);
    });
  }
  return light;
}

/** The visitor's light as dots, dithered like everything else. */
export function drawLight(
  scene: Scene,
  input: { pointer?: Pointer | null; clicks?: readonly Click[] },
  covered?: Uint8Array | null,
): DotCanvas {
  const canvas = new DotCanvas(scene.cols, scene.rows);
  const light = lightLevels(scene, input);
  if (!light) return canvas;
  for (let py = 0; py < canvas.height; py++) {
    const row = (py >> 2) * scene.cols;
    for (let px = 0; px < canvas.width; px++) {
      const value = light[py * canvas.width + px];
      if (value <= 0 || (covered && covered[row + (px >> 1)])) continue;
      if (value > bayer(px, py)) canvas.set(px, py);
    }
  }
  return canvas;
}

/**
 * The light of every fairy and firefly, added up per cell. Each one only
 * reaches a few cells, so it is splatted once here instead of being asked
 * about at every dot of the landscape.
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

/**
 * One frame of the landscape: air, light and soil, dithered dot by dot, with
 * the far trunks and the grass drawn into it. `covered` cells are left empty.
 */
export function drawField(scene: Scene, input: FieldInput, covered?: Uint8Array | null): DotCanvas {
  const { cols, rows } = scene;
  const canvas = new DotCanvas(cols, rows);
  const sampler = new FieldSampler(scene, input);
  for (let py = 0; py < canvas.height; py++) {
    const row = (py >> 2) * cols;
    for (let px = 0; px < canvas.width; px++) {
      if (covered && covered[row + (px >> 1)]) continue;
      if (sampler.at(px, py) > bayer(px, py)) canvas.set(px, py);
    }
  }

  // Far trunks show through thin air only: a sunbeam, fog or any light in front hides them.
  for (let y = 0; y < scene.ground; y++) {
    for (let x = 0; x < cols; x++) {
      const index = y * cols + x;
      const trunk = scene.farTrunks.cells[index];
      if (trunk === 0 || (covered && covered[index])) continue;
      if (sampler.level(x, y) < FAR_TRUNK_FADES) canvas.cells[index] |= trunk;
    }
  }
  for (let index = 0; index < canvas.cells.length; index++) {
    if (!covered || !covered[index]) canvas.cells[index] |= scene.blades.cells[index];
  }
  return canvas;
}

// ── Trees and creatures ─────────────────────────────────────────────────

/**
 * Everything that stands in the landscape at one moment: the forest, the
 * middle tree as far as it has grown, the weather's creatures, and whatever
 * an occasion adds. The wind moves leaves here, a click in the wind tears
 * some off, and the fog takes dots and cells away.
 */
export function compose(
  scene: Scene,
  input: { time: number; tick?: number; clicks?: readonly Click[]; flow?: Flow | null },
): Composition {
  const { cols, rows, ground, mood } = scene;
  const { time } = input;
  const tick = input.tick ?? Infinity;
  const clicks = input.clicks ?? [];
  const grid: (DrawCell | undefined)[] = new Array<DrawCell | undefined>(cols * rows);
  const cover = new Uint8Array(cols * rows);
  const windy = mood === "wind";
  const fog = mood === "fog" ? fogLevels(scene, time, input.flow) : null;
  // Lights hung on the middle tree. The weather and the occasion add theirs further down.
  const hung: Light[] = [];

  // Cells that leaves are in: 1 for the forest's, 2 for the middle tree's.
  // With the trunks, these are what hides anything that passes behind a tree.
  const leafy = new Uint8Array(cols * rows);
  const place = (x: number, y: number, ch: string, kind: string, tree: number): void => {
    if (x < 0 || x >= cols || y < 0 || y >= rows) return;
    const index = y * cols + x;
    grid[index] = { x, y, ch, kind };
    cover[index] = 1;
    leafy[index] = tree;
  };
  const veiled = (x: number, y: number, veil: number): boolean =>
    fog !== null && fog[y * cols + x] * veil > bayer(x, y);
  // A leaf the wind has moved never lands on a trunk.
  const onWood = (x: number, y: number): boolean => x >= 0 && x < cols && scene.woodCells[y * cols + x] === 1;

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

  // Leaves a click has shaken off the middle tree, on their way out of the frame.
  const loose: DrawCell[] = [];
  for (const leaf of scene.tree.leaves) {
    if (leafReveal(leaf) > tick) continue;
    if (veiled(leaf.x, leaf.y, FOG_VEIL.leaf)) continue;
    if (windy) {
      const torn = tornLeaf(scene, leaf, clicks);
      if (torn === "gone") continue;
      if (torn) {
        loose.push({ ...torn, kind: "torn" });
        continue;
      }
    }
    const x = windy ? leaf.x + swayOffset(leaf.x, leaf.y, time, ground) : leaf.x;
    if (x !== leaf.x && onWood(x, leaf.y)) continue;
    // At Christmas some leaves carry a light, which goes wherever the leaf goes.
    const bulb = bulbOn(scene, leaf, time);
    if (bulb) {
      place(x, leaf.y, bulb.ch, bulb.kind, 2);
      hung.push({ x, y: leaf.y, power: bulb.power });
    } else place(x, leaf.y, leaf.ch, "leaf", 2);
  }

  // The star goes up once the leaf it stands on has grown.
  const top = scene.decor.star === null ? null : scene.tree.leaves[scene.decor.star];
  if (top && top.y > 0 && leafReveal(top) <= tick && !veiled(top.x, top.y - 1, FOG_VEIL.leaf)) {
    place(top.x, top.y - 1, starGlyph(time), "star", 2);
    hung.push({ x: top.x, y: top.y - 1, power: 0.3 });
  }

  const weather = weatherAt(scene, time, clicks);
  const festivity = celebrate(scene, time, clicks);
  // Decorations first, so that a creature of the weather passes in front of them.
  const sprites = festivity.cells.concat(weather.cells);
  const hiding = (sprite: SpriteCell): boolean => {
    if (sprite.front) return false;
    const index = sprite.y * cols + sprite.x;
    // What circles the middle tree goes behind that tree only; the rest goes behind every tree.
    if (sprite.behind === "tree") return leafy[index] === 2 || scene.tree.trunkCells[index] === 1;
    return leafy[index] !== 0 || scene.woodCells[index] === 1;
  };
  // A creature behind a tree is hidden as soon as any part of it is.
  const hidden = new Set<number>();
  for (const sprite of sprites) {
    if (sprite.group !== undefined && hiding(sprite)) hidden.add(sprite.group);
  }
  for (const sprite of sprites) {
    if (hiding(sprite) || hidden.has(sprite.group ?? -1)) continue;
    place(sprite.x, sprite.y, sprite.ch, sprite.kind, 0);
  }
  // Nearest of all: they are what the visitor just did.
  for (const leaf of loose) place(leaf.x, leaf.y, leaf.ch, leaf.kind, 0);

  // The wood. On a clear day with the tree grown it never changes, and is kept.
  let wood: DotCanvas;
  let forest: DotCanvas;
  let solid: DotCanvas;
  if (fog === null && tick >= scene.tree.duration) {
    wood = scene.still.treeInk.copy();
    forest = scene.still.forestInk.copy();
    solid = scene.still.solid;
  } else {
    const thinned = (dot: WoodDot, veil: number): boolean =>
      fog !== null && fog[(dot.y >> 2) * cols + (dot.x >> 1)] * veil > bayer(dot.x, dot.y);
    wood = new DotCanvas(cols, rows);
    forest = new DotCanvas(cols, rows);
    const body = new DotCanvas(cols, rows);
    for (const dot of scene.tree.wood) {
      if (dot.order > tick || thinned(dot, FOG_VEIL.wood)) continue;
      body.set(dot.x, dot.y);
      if (dot.ink) wood.set(dot.x, dot.y);
    }
    const front = body.halo();
    for (const dot of scene.forestWood) {
      if (thinned(dot, FOG_VEIL.forest)) continue;
      body.set(dot.x, dot.y);
      if (dot.ink && !front.has(dot.x, dot.y)) forest.set(dot.x, dot.y);
    }
    solid = body.halo();
  }

  const sky = weather.sky;
  if (scene.moon) sky.add(scene.moon.ink);
  for (const star of scene.stars) {
    const twinkle = Math.sin(time * star.rate + star.phase);
    if (twinkle < -0.55) continue;
    sky.set(star.x, star.y);
    // At its brightest a star grows arms.
    if (twinkle > 0.86) {
      sky.set(star.x - 1, star.y);
      sky.set(star.x + 1, star.y);
      sky.set(star.x, star.y - 1);
      sky.set(star.x, star.y + 1);
    }
  }
  sky.cut(solid);
  // Snow and fireworks are behind the trees too.
  const festive = festivity.dots;
  festive.cut(solid);

  // Sparks pass in front of the wood and behind the leaves, each in a pocket of dark.
  const sparks = weather.sparks;
  sparks.cutCells(cover);
  if (sparks.count() > 0) {
    const pocket = sparks.halo();
    wood.cut(pocket);
    forest.cut(pocket);
    sky.cut(pocket);
    festive.cut(pocket);
  }

  wood.cutCells(cover);
  forest.cutCells(cover);
  sky.cutCells(cover);
  festive.cutCells(cover);

  const lights = hung.concat(weather.lights, festivity.lights);
  return { grid, cover, forest, wood, sky, sparks, festive, solid, lights, fog };
}

/** Every layer of one frame. */
export function renderFrame(scene: Scene, input: FrameInput): Frame {
  const composition = compose(scene, input);
  const { cover, lights, sparks, solid } = composition;
  const field = drawField(
    scene,
    {
      time: input.time,
      glow: lights.length > 0 ? glowOf(scene, lights) : null,
      fog: composition.fog,
      thin: stirOf(scene, input.flow)?.gap ?? null,
    },
    cover,
  );
  const light = drawLight(scene, input, cover);
  // The landscape and the visitor's light are behind everything that stands or shines.
  for (const layer of [field, light]) {
    layer.cut(solid);
    if (scene.moon) layer.cut(scene.moon.disc);
    if (sparks.count() > 0) layer.cut(sparks.halo());
  }

  return {
    field: field.toText(),
    light: light.toText(),
    sky: composition.sky.toText(),
    festive: composition.festive.toText(),
    forest: composition.forest.toText(),
    wood: composition.wood.toText(),
    glyphs: gridToHtml(scene.cols, scene.rows, composition.grid),
    sparks: sparks.toText(),
  };
}
