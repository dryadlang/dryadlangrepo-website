// The landscape behind the home page's bonsai: a moon, a ridge of forest,
// mist drifting along it and a strip of soil. It is computed as brightness per
// cell and then dithered into characters, so it behaves like a small shader
// whose pixels happen to be letters. The pointer carries a light through it.

import { growBonsai, revealTick, type Bonsai } from "./bonsai";
import { clamp01, ditherChar } from "./dither";
import { fbm, valueNoise } from "./noise";
import { hash2 } from "./prng";
import { cellsToHtml, type DrawCell } from "./render";

export interface SceneOptions {
  cols: number;
  rows: number;
  seed: number;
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

export interface Scene {
  cols: number;
  rows: number;
  seed: number;
  bonsai: Bonsai;
  /** Where the bonsai's own grid sits inside the scene. */
  treeX: number;
  treeY: number;
  moon: { x: number; y: number; radius: number };
  /** First row of soil. */
  ground: number;
  /** Top row of the forest ridge, per column. */
  ridge: number[];
}

export interface FieldInput {
  time: number;
  pointer?: Pointer | null;
  ripples?: readonly Ripple[];
  /** Cells the tree already covers; the field leaves them empty. */
  covered?: Uint8Array | null;
}

const GROUND_ROWS = 2;
/** Seconds a ripple lasts. */
export const RIPPLE_LIFE = 1.6;

export function createScene(options: SceneOptions): Scene {
  const { cols, rows, seed } = options;
  const ground = rows - GROUND_ROWS;

  const treeHeight = Math.max(6, ground - 1);
  const treeWidth = Math.max(16, Math.min(cols - 2, Math.round(treeHeight * 3.4)));
  const bonsai = growBonsai({ width: treeWidth, height: treeHeight, seed, pot: true });

  // On a wide scene the tree stands right of centre and the moon balances it.
  const wide = cols >= treeWidth + 28;
  const centre = wide ? Math.round(cols * 0.6) : Math.round(cols / 2);
  const treeX = Math.max(0, Math.min(cols - treeWidth, centre - Math.floor(treeWidth / 2)));
  const treeY = ground - treeHeight;

  const radius = Math.max(2.2, Math.min(4.6, rows * 0.2, cols * 0.055));
  const moon = {
    x: wide ? Math.max(radius * 2 + 3, Math.round(cols * 0.16)) : Math.round(cols * 0.2),
    y: Math.round(radius + 1.5),
    radius,
  };

  // A long swell for the hills, with a short spiky wobble on top for treetops.
  const ridgeBase = ground - Math.max(2, Math.round(rows * 0.2));
  const ridge: number[] = [];
  for (let x = 0; x < cols; x++) {
    const swell = (valueNoise(x * 0.04, 0.5, seed + 31) - 0.5) * rows * 0.22;
    const spikes = valueNoise(x * 0.85, 3.5, seed + 37) * 1.7;
    ridge.push(Math.max(2, Math.min(ground - 1, Math.round(ridgeBase - swell - spikes))));
  }

  return { cols, rows, seed, bonsai, treeX, treeY, moon, ground, ridge };
}

/** Brightness of one cell of the landscape, 0 (nothing) to 1 (solid). */
export function fieldIntensity(scene: Scene, x: number, y: number, input: FieldInput): number {
  const { rows, seed, moon, ground, ridge } = scene;
  const { time } = input;
  let value = 0;

  // Rows are about twice as tall as columns are wide; halving dx keeps circles round.
  const moonDx = (x - moon.x) * 0.5;
  const moonDy = y - moon.y;
  const moonDistance = Math.hypot(moonDx, moonDy);
  const ridgeTop = ridge[x] ?? ground;

  if (y >= ground) {
    const depth = (y - ground) / GROUND_ROWS;
    value = 0.34 + depth * 0.3 + fbm(x * 0.18, y * 0.6, seed + 5, 2) * 0.28;
  } else if (y >= ridgeTop) {
    // The forest is a silhouette: nearly empty, so it reads as a dark shape
    // against the mist behind it. Only its top edge catches a little light.
    value = y === ridgeTop ? 0.15 : valueNoise(x * 0.7, y * 0.9, seed + 13) * 0.055;
  } else {
    if (moonDistance < moon.radius) {
      const nx = moonDx / moon.radius;
      const ny = moonDy / moon.radius;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const lit = Math.max(0, -0.55 * nx - 0.45 * ny + 0.7 * nz);
      const crater = fbm(x * 0.3, y * 0.6, seed + 7, 2) > 0.6 ? 0.22 : 0;
      value = 0.3 + lit * 0.8 - crater;
    } else {
      value = Math.max(0, 0.17 - (moonDistance - moon.radius) * 0.05);
      const star = hash2(x, y, seed + 11);
      if (star < 0.02 && y < ridgeTop - 2) {
        const twinkle = 0.5 + 0.5 * Math.sin(time * (1 + star * 60) + star * 900);
        value = Math.max(value, 0.14 + twinkle * 0.5);
      }
      // Mist lies on the ridge, thins out upward and drifts sideways.
      const band = (ridgeTop - y) / (rows * 0.13);
      const envelope = Math.exp(-band * band);
      const mist = fbm(x * 0.05 + time * 0.09, y * 0.4 - time * 0.015, seed + 3, 3);
      value += envelope * clamp01((mist - 0.44) / 0.3) * 0.5;
    }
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

  return clamp01(value);
}

/** One frame of the landscape as text rows joined by newlines. */
export function renderField(scene: Scene, input: FieldInput): string {
  const { cols, rows } = scene;
  const lines: string[] = [];
  for (let y = 0; y < rows; y++) {
    let line = "";
    for (let x = 0; x < cols; x++) {
      if (input.covered && input.covered[y * cols + x]) {
        line += " ";
        continue;
      }
      line += ditherChar(fieldIntensity(scene, x, y, input), x, y);
    }
    lines.push(line);
  }
  return lines.join("\n");
}

function treeCells(scene: Scene, tick: number): DrawCell[] {
  const cells: DrawCell[] = [];
  for (const cell of scene.bonsai.cells) {
    if (revealTick(cell) > tick) continue;
    cells.push({ x: cell.x + scene.treeX, y: cell.y + scene.treeY, ch: cell.ch, kind: cell.kind });
  }
  return cells;
}

/** The tree as it stands at a growth tick, as HTML rows for a <pre>. */
export function renderTree(scene: Scene, tick: number = Infinity): string {
  return cellsToHtml(scene.cols, scene.rows, treeCells(scene, tick));
}

/**
 * Which scene cells the tree occupies at a growth tick (1 = covered). Each
 * cell also claims its left and right neighbours, which keeps a clear edge
 * between the tree and the landscape behind it.
 */
export function treeCover(scene: Scene, tick: number = Infinity): Uint8Array {
  const covered = new Uint8Array(scene.cols * scene.rows);
  for (const cell of treeCells(scene, tick)) {
    if (cell.y < 0 || cell.y >= scene.rows) continue;
    for (let x = cell.x - 1; x <= cell.x + 1; x++) {
      if (x >= 0 && x < scene.cols) covered[cell.y * scene.cols + x] = 1;
    }
  }
  return covered;
}
