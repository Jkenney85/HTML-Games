/**
 * levels.js — Adventure Mode level data.
 *
 * 15 hand-built levels introduce one idea at a time, then a seeded procedural
 * generator produces endless levels (the same level number always produces
 * the same board).
 *
 * Board legend (8 rows × 8 chars):
 *   .            empty cell
 *   R O Y G C B P  coloured block (red, orange, yellow, green, cyan, blue, purple)
 *   *            block with a gem inside
 *   +            gem resting on an empty cell (cover it, then clear the line)
 *   #            ice-covered block
 *   $            ice-covered block with a gem inside
 *   X            wooden crate
 *
 * Rule for authors: no row or column may start completely occupied.
 */

import { CONFIG } from './config.js';
import { createGrid, OBSTACLE, ITEM, OBJECTIVE } from './engine.js';
import { mulberry32 } from './shapes.js';

const COLOR_INDEX = { R: 0, O: 1, Y: 2, G: 3, C: 4, B: 5, P: 6 };
const gems = (target) => ({ type: OBJECTIVE.GEMS, target });
const score = (target) => ({ type: OBJECTIVE.SCORE, target });

/* ===================== Hand-built levels ===================== */

const HANDCRAFTED = [
  {
    title: 'First Light',
    objectives: [gems(3)],
    rows: [
      '........',
      '........',
      '........',
      '...*....',
      '........',
      '........',
      'OO*OO...',
      'BBBB*.BB',
    ],
  },
  {
    title: 'Warm Up',
    objectives: [score(300)],
    rows: [
      '........',
      '........',
      '........',
      '........',
      'P......C',
      'PB....GC',
      'PBY..OGC',
      'PBYR.OGC',
    ],
  },
  {
    title: 'Loose Gems',
    objectives: [gems(4)],
    rows: [
      'GG....GG',
      'G+....+G',
      '........',
      '........',
      '........',
      '........',
      'C+....+C',
      'CC....CC',
    ],
  },
  {
    title: 'Thin Ice',
    objectives: [gems(2)],
    rows: [
      '........',
      '........',
      '........',
      '........',
      '........',
      '...$$...',
      '###.####',
      '........',
    ],
  },
  {
    title: 'Crate Divide',
    objectives: [gems(4)],
    rows: [
      '...X....',
      '...X....',
      '.*.X.*..',
      '...X....',
      '...X....',
      '.*.X.*..',
      '...X....',
      '........',
    ],
  },
  {
    title: 'Count Your Moves',
    objectives: [score(250)],
    moveLimit: 20,
    rows: [
      '........',
      '........',
      '.CCCCCC.',
      '.C....C.',
      '.C....C.',
      '.CCCCCC.',
      '........',
      '........',
    ],
  },
  {
    title: 'Frozen Vault',
    objectives: [gems(6)],
    rows: [
      '##....##',
      '#$....$#',
      '........',
      '...**...',
      '...**...',
      '........',
      '#$....$#',
      '##....##',
    ],
  },
  {
    title: 'Lumber Yard',
    objectives: [gems(4)],
    rows: [
      'XX....XX',
      'X......X',
      '..+..+..',
      '........',
      '........',
      '..+..+..',
      'X......X',
      'XX....XX',
    ],
  },
  {
    title: 'Checkpoint',
    objectives: [score(500)],
    moveLimit: 28,
    rows: [
      'R.O.Y.G.',
      '.B.C.P.R',
      'O.Y.G.B.',
      '........',
      '........',
      '.C.P.R.O',
      'Y.G.B.C.',
      '........',
    ],
  },
  {
    title: 'Glacier',
    objectives: [gems(3)],
    rows: [
      '........',
      '.######.',
      '.#$..$#.',
      '.#....#.',
      '.#....#.',
      '.#$..$#.',
      '.######.',
      '........',
    ],
  },
  {
    title: 'Crate Maze',
    objectives: [gems(6)],
    rows: [
      'X..X..X.',
      '.*....*.',
      '...XX...',
      'X.*..*.X',
      'X.*..*.X',
      '...XX...',
      '.*....*.',
      '.X..X..X',
    ],
  },
  {
    title: 'Diamond Rush',
    objectives: [gems(8)],
    moveLimit: 30,
    rows: [
      '........',
      '...**...',
      '..*..*..',
      '.*....*.',
      '.*....*.',
      '..*..*..',
      '...**...',
      '........',
    ],
  },
  {
    title: 'Cold Storage',
    objectives: [gems(3), score(400)],
    rows: [
      'X##..##X',
      '#......#',
      '#.$..$.#',
      '........',
      '........',
      '#.$..$.#',
      '#......#',
      'X##..##X',
    ],
  },
  {
    title: 'Pressure',
    objectives: [score(700)],
    moveLimit: 36,
    rows: [
      'X......X',
      '..R..B..',
      '....G...',
      '.Y..X..P',
      'P..X..Y.',
      '...O....',
      '..C..R..',
      'X......X',
    ],
  },
  {
    title: 'The Prism Core',
    objectives: [gems(5), score(800)],
    rows: [
      'X.#..#.X',
      '.$....$.',
      '#..**..#',
      '...XX...',
      '...XX...',
      '#..**..#',
      '.$....$.',
      'X.#..#.X',
    ],
  },
];

export const HANDCRAFTED_LEVELS = Object.freeze(
  HANDCRAFTED.map((l, i) => Object.freeze({ levelNumber: i + 1, moveLimit: 0, ...l }))
);

/* ===================== Parsing ===================== */

/** Deterministic colour for legend chars that don't name one (*, #, $). */
function autoColor(r, c, seed) {
  const palette = CONFIG.COLORS;
  return palette[(r * 3 + c * 5 + seed) % palette.length];
}

/** Build a fresh engine grid from legend rows. */
export function buildGrid(rows, seed = 0) {
  const size = CONFIG.GRID_SIZE;
  const grid = createGrid(size);
  for (let r = 0; r < size; r++) {
    const line = rows[r] || '';
    for (let c = 0; c < size; c++) {
      const ch = line[c] || '.';
      const cell = grid[r][c];
      if (ch in COLOR_INDEX) {
        cell.filled = true;
        cell.color = CONFIG.COLORS[COLOR_INDEX[ch]];
      } else if (ch === '*' || ch === '#' || ch === '$') {
        cell.filled = true;
        cell.color = autoColor(r, c, seed);
        if (ch !== '*') cell.obstacle = { type: OBSTACLE.ICE, hp: CONFIG.ICE_HP };
        if (ch !== '#') cell.item = ITEM.GEM;
      } else if (ch === '+') {
        cell.item = ITEM.GEM;
      } else if (ch === 'X') {
        cell.obstacle = { type: OBSTACLE.CRATE };
      }
    }
  }
  return grid;
}

/** Count features in a level's legend rows. */
export function describeRows(rows) {
  const out = { gems: 0, ice: 0, crates: 0, blocks: 0 };
  for (const line of rows) {
    for (const ch of line) {
      if (ch === '*' || ch === '+' || ch === '$') out.gems++;
      if (ch === '#' || ch === '$') out.ice++;
      if (ch === 'X') out.crates++;
      if (ch !== '.' && ch !== '+' && ch !== 'X') out.blocks++;
    }
  }
  return out;
}

/* ===================== Procedural generator ===================== */

const TITLE_A = ['Shimmer', 'Glass', 'Ember', 'Frost', 'Velvet', 'Hidden', 'Echo', 'Lantern', 'Copper', 'Moonlit', 'Silent', 'Crystal', 'Twilight', 'Amber', 'Drifting', 'Hollow'];
const TITLE_B = ['Steps', 'Garden', 'Mosaic', 'Vault', 'Harbor', 'Atrium', 'Canyon', 'Cascade', 'Quarry', 'Lattice', 'Orchard', 'Spire', 'Grotto', 'Terrace', 'Forge', 'Meadow'];
const COLOR_KEYS = Object.keys(COLOR_INDEX);

/**
 * Generate a random 8×8 legend board from `rng` at difficulty `d` (1, 2, 3…).
 * Shared by procedural Adventure levels and the Daily Challenge.
 * Obstacle density grows slowly and is capped (~22 occupied cells at most)
 * so boards stay open enough to play. No line ever starts complete.
 */
export function generateBoardRows(rng, d) {
  const size = CONFIG.GRID_SIZE;
  const board = Array.from({ length: size }, () => Array(size).fill('.'));
  const mirrored = rng() < 0.6;
  const rand = (k) => Math.floor(rng() * k);

  const put = (ch, count, allowOn = ['.']) => {
    let placed = 0;
    for (let tries = 0; placed < count && tries < 400; tries++) {
      const r = rand(size);
      const c = rand(mirrored ? size / 2 : size);
      if (!allowOn.includes(board[r][c])) continue;
      const value = ch === 'color' ? COLOR_KEYS[rand(COLOR_KEYS.length)] : ch;
      board[r][c] = value;
      placed++;
      if (mirrored) {
        board[r][size - 1 - c] = value;
        placed++;
      }
    }
  };

  const crateCount = Math.min(6, Math.floor(d / 4) + (d >= 2 ? 1 : 0));
  const iceCount = Math.min(8, Math.floor(d / 3) + 1);
  const blockCount = Math.min(8, 3 + Math.floor(d / 2));
  const gemTotal = Math.min(10, 4 + Math.floor(d / 4));

  put('X', crateCount);
  put('#', iceCount);
  put('color', blockCount);
  // Gems: some embedded in ice, some in blocks, the rest resting on empty cells.
  const iceGems = Math.min(Math.floor(gemTotal / 4), iceCount);
  put('$', iceGems, ['#']);
  put('*', Math.floor(gemTotal / 3), ['.', ...COLOR_KEYS]);
  const countGems = () => board.flat().filter((ch) => ch === '*' || ch === '+' || ch === '$').length;
  put('+', Math.max(0, gemTotal - countGems()));
  if (countGems() === 0) board[3][3] = '*';

  // Never start with a complete line: open one non-gem cell per full line.
  const occupied = (ch) => ch !== '.' && ch !== '+';
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (let r = 0; r < size; r++) {
      if (board[r].every(occupied)) {
        const opts = board[r].map((ch, c) => (ch === '*' || ch === '$' ? -1 : c)).filter((c) => c >= 0);
        board[r][opts.length ? opts[rand(opts.length)] : rand(size)] = '.';
        changed = true;
      }
    }
    for (let c = 0; c < size; c++) {
      if (board.every((row) => occupied(row[c]))) {
        const opts = board.map((row, r) => (row[c] === '*' || row[c] === '$' ? -1 : r)).filter((r) => r >= 0);
        board[opts.length ? opts[rand(opts.length)] : rand(size)][c] = '.';
        changed = true;
      }
    }
    if (!changed) break;
  }
  return board.map((row) => row.join(''));
}

/**
 * Generate the legend + objectives for procedural level `n` (n > 15).
 * Difficulty ramps with n but is capped so levels stay winnable.
 */
export function generateLevelDef(n) {
  const rng = mulberry32(Math.imul(n, 2654435761) ^ 0x5bd1e995);
  const rand = (k) => Math.floor(rng() * k);
  const d = Math.max(1, n - HANDCRAFTED_LEVELS.length); // 1, 2, 3, …
  const rows = generateBoardRows(rng, d);

  const available = describeRows(rows).gems;
  const objectives = [gems(Math.max(1, Math.min(available, 3 + Math.floor(d / 4))))];
  if (d % 3 === 0) objectives.push(score(Math.min(1500, 350 + d * 25)));
  const moveLimit = d % 4 === 0 ? 24 + objectives[0].target * 3 : 0;

  return {
    levelNumber: n,
    title: `${TITLE_A[rand(TITLE_A.length)]} ${TITLE_B[rand(TITLE_B.length)]}`,
    objectives,
    moveLimit,
    rows,
    procedural: true,
  };
}

/* ===================== Public API ===================== */

export function getLevelDef(n) {
  const num = Math.max(1, Math.floor(n) || 1);
  return num <= HANDCRAFTED_LEVELS.length ? HANDCRAFTED_LEVELS[num - 1] : generateLevelDef(num);
}

/** A ready-to-play level for engine.startLevel(), with a fresh grid. */
export function getLevel(n) {
  const def = getLevelDef(n);
  return {
    levelNumber: def.levelNumber,
    title: def.title,
    moveLimit: def.moveLimit || 0,
    objectives: def.objectives.map((o) => ({ ...o })),
    grid: buildGrid(def.rows, def.levelNumber),
    procedural: !!def.procedural,
  };
}
