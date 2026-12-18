/**
 * shapes.js — polyomino catalogue + weighted, fairness-aware tray generation.
 * Pure data/logic: no DOM access.
 */

import { CONFIG } from './config.js';

/* ---------- Geometry helpers ---------- */

function parse(pattern) {
  const cells = [];
  pattern.forEach((row, r) => {
    [...row].forEach((ch, c) => {
      if (ch === '#') cells.push([r, c]);
    });
  });
  return cells;
}

function normalize(cells) {
  const minR = Math.min(...cells.map((p) => p[0]));
  const minC = Math.min(...cells.map((p) => p[1]));
  return cells
    .map(([r, c]) => [r - minR, c - minC])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

const keyOf = (cells) => cells.map((p) => p.join(',')).join(';');
const rotate90 = (cells) => cells.map(([r, c]) => [c, -r]);
const mirror = (cells) => cells.map(([r, c]) => [r, -c]);

/** All distinct orientations of a shape (rotations, optionally reflections). */
function orientations(cells, { rotate = true, reflect = false }) {
  const out = new Map();
  const seeds = reflect ? [cells, mirror(cells)] : [cells];
  for (const seed of seeds) {
    let cur = seed;
    for (let i = 0; i < (rotate ? 4 : 1); i++) {
      const n = normalize(cur);
      out.set(keyOf(n), n);
      cur = rotate90(cur);
    }
  }
  return [...out.values()];
}

/* ---------- Catalogue ----------
 * weight = relative spawn frequency of the base shape; it is split evenly
 * across that shape's orientations so rotations don't skew the odds.
 */
export const BASE_SHAPES = Object.freeze([
  { id: 'dot',     pattern: ['#'],                    weight: 3 },
  { id: 'line2',   pattern: ['##'],                   weight: 7 },
  { id: 'line3',   pattern: ['###'],                  weight: 8 },
  { id: 'line4',   pattern: ['####'],                 weight: 6 },
  { id: 'line5',   pattern: ['#####'],                weight: 4 },
  { id: 'sq2',     pattern: ['##', '##'],             weight: 7 },
  { id: 'sq3',     pattern: ['###', '###', '###'],    weight: 3 },
  { id: 'rect23',  pattern: ['###', '###'],           weight: 5 },
  { id: 'cornerS', pattern: ['##', '#.'],             weight: 6 },
  { id: 'L4',      pattern: ['#.', '#.', '##'],       weight: 7, reflect: true },
  { id: 'cornerL', pattern: ['#..', '#..', '###'],    weight: 4 },
  { id: 'T',       pattern: ['###', '.#.'],           weight: 5 },
  { id: 'S',       pattern: ['.##', '##.'],           weight: 4, reflect: true },
  { id: 'diag2',   pattern: ['#.', '.#'],             weight: 2 },
  { id: 'diag3',   pattern: ['#..', '.#.', '..#'],    weight: 2 },
]);

export const SHAPES = Object.freeze(
  BASE_SHAPES.flatMap((base) => {
    const forms = orientations(parse(base.pattern), {
      rotate: base.rotate !== false,
      reflect: !!base.reflect,
    });
    return forms.map((cells, i) =>
      Object.freeze({
        id: `${base.id}:${i}`,
        baseId: base.id,
        cells: Object.freeze(cells.map((p) => Object.freeze(p))),
        w: Math.max(...cells.map((p) => p[1])) + 1,
        h: Math.max(...cells.map((p) => p[0])) + 1,
        size: cells.length,
        weight: base.weight / forms.length,
      })
    );
  })
);

export const SHAPE_MAP = new Map(SHAPES.map((s) => [s.id, s]));
const SHAPE_BY_CELLS = new Map(SHAPES.map((s) => [keyOf(s.cells), s]));

/**
 * The shape you get by turning `shape` 90° clockwise (row → col, col → h-1-row).
 * Every orientation is in the catalogue, so this always resolves.
 */
export function rotateShapeCW(shape) {
  const turned = normalize(shape.cells.map(([r, c]) => [c, shape.h - 1 - r]));
  return SHAPE_BY_CELLS.get(keyOf(turned)) || shape;
}

/* ---------- Seeded randomness ---------- */

/** Mulberry32: tiny, fast, deterministic PRNG. Returns floats in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a 32-bit string hash — turns a date string into a seed. */
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/* ---------- Random selection ---------- */

export function pickWeighted(list, rng = Math.random) {
  let total = 0;
  for (const item of list) total += item.weight;
  let roll = rng() * total;
  for (const item of list) {
    roll -= item.weight;
    if (roll < 0) return item;
  }
  return list[list.length - 1];
}

/**
 * Generate a tray of `count` shapes.
 *
 * Fairness: `fits(shape)` must answer "can this shape go anywhere on the board
 * right now?" using the engine's own placement rules — so pre-filled blocks,
 * ice and crates are all respected. If any shape fits at all, at least one
 * shape in the returned set is guaranteed to fit.
 *
 * Assist (optional): with probability `assist.chance`, if no piece in the set
 * can complete a line, one slot is swapped for a shape that can.
 *
 * @param {() => number} rng
 * @param {number} count
 * @param {(shape) => boolean} fits
 * @param {object} [opts]   CONFIG.SPAWN-like options
 * Strict fairness (optional): with `assist.allFit`, every piece in the set is
 * individually guaranteed to fit somewhere.
 *
 * @param {{chance:number, canClear:(shape)=>boolean, allFit?:boolean}} [assist]
 */
export function generateTray(rng, count, fits, opts = CONFIG.SPAWN, assist = null) {
  let set = null;
  let last = null;

  for (let attempt = 0; attempt < opts.MAX_FAIR_ATTEMPTS && !set; attempt++) {
    const roll = Array.from({ length: count }, () => pickWeighted(SHAPES, rng));
    if (
      opts.AVOID_TRIPLE_DUPLICATES &&
      count > 2 &&
      roll.every((s) => s.baseId === roll[0].baseId)
    ) {
      continue;
    }
    last = roll;
    if (roll.some(fits)) set = roll;
  }

  if (!set) {
    // Nothing in the random rolls fits: swap one slot for a shape that does.
    set = last ?? Array.from({ length: count }, () => pickWeighted(SHAPES, rng));
    const fitting = SHAPES.filter(fits);
    if (fitting.length) set[Math.floor(rng() * count)] = pickWeighted(fitting, rng);
  }

  // Strict fairness (Adventure): every piece in the set must fit on its own,
  // so obstacle-heavy boards don't lock up after the first placement.
  if (assist?.allFit) {
    let fitting = null;
    set = set.map((shape) => {
      if (fits(shape)) return shape;
      fitting ??= SHAPES.filter(fits);
      return fitting.length ? pickWeighted(fitting, rng) : shape;
    });
  }

  if (assist && assist.chance > 0 && rng() < assist.chance && !set.some(assist.canClear)) {
    const helpers = SHAPES.filter(assist.canClear);
    if (helpers.length) {
      // Replace a slot that doesn't fit first, so we never remove the only playable piece.
      const order = [...set.keys()].sort((a, b) => Number(fits(set[a])) - Number(fits(set[b])));
      set[order[0]] = pickWeighted(helpers, rng);
    }
  }
  return set;
}
