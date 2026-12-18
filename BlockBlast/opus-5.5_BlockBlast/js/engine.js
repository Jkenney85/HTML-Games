/**
 * engine.js — pure game state & rules. No DOM, no canvas, no timers.
 *
 * Every mutating call returns a plain result object describing what happened,
 * so renderers, audio and HUD can react to it.
 *
 * Grid cells:
 *   { filled: boolean, color: string|null, obstacle: null|Obstacle, item: null|'gem' }
 *
 * Obstacles:
 *   { type: 'ice', hp }  — sits on a filled block. Each line clear through it
 *                          removes one layer; at hp 1 the ice is gone and a
 *                          normal block remains, which the next clear removes.
 *   { type: 'crate' }    — occupies an otherwise empty cell; pieces can't go
 *                          there. Smashed when a line passes through it or a
 *                          row/column directly next to it is cleared.
 * Items:
 *   'gem'                — inside a block or resting on an empty cell. Collected
 *                          when a cleared line passes through its cell.
 *
 * Modes: classic (endless), adventure (levels), daily (date-seeded; each tray
 * set draws from its own seeded stream so the piece sequence is shared).
 *
 * Power-ups (rotatePiece, smash, reroll) are allowed while playing, and also
 * when the board has locked up (lost for lack of space) so they can rescue a run.
 */

import { CONFIG } from './config.js';
import { generateTray, SHAPE_MAP, rotateShapeCW, mulberry32, hashString } from './shapes.js';

export const MODE = Object.freeze({ CLASSIC: 'classic', ADVENTURE: 'adventure', DAILY: 'daily' });
export const OBSTACLE = Object.freeze({ ICE: 'ice', CRATE: 'crate' });
export const ITEM = Object.freeze({ GEM: 'gem' });
export const OBJECTIVE = Object.freeze({ SCORE: 'score', GEMS: 'gems' });

export function createCell() {
  return { filled: false, color: null, obstacle: null, item: null };
}

export function createGrid(size) {
  return Array.from({ length: size }, () => Array.from({ length: size }, createCell));
}

/** Does this cell count toward completing a line (and block placement)? */
export const isOccupied = (cell) => cell.filled || !!cell.obstacle;

export class GameEngine {
  constructor(config = CONFIG, rng = Math.random) {
    this.config = config;
    this.rng = rng;
    this.size = config.GRID_SIZE;
    this._uid = 0;
    this.startClassic();
  }

  /* ================= Lifecycle ================= */

  /** Kept for backwards compatibility: starts a fresh Classic game. */
  newGame() {
    return this.startClassic();
  }

  startClassic() {
    this.mode = MODE.CLASSIC;
    this.level = null;
    this.daily = null;
    this.objectives = [];
    this.moveLimit = 0;
    this._reset(createGrid(this.size));
    return this;
  }

  /**
   * Start an Adventure level.
   * @param {{levelNumber:number, title:string, grid:Array, objectives:Array, moveLimit?:number}} level
   *        `grid` must be a fresh cell grid (levels.getLevel builds one).
   */
  startLevel(level) {
    this.mode = MODE.ADVENTURE;
    this.level = { levelNumber: level.levelNumber, title: level.title };
    this.daily = null;
    this.objectives = level.objectives.map((o) => ({ type: o.type, target: o.target, progress: 0 }));
    this.moveLimit = level.moveLimit || 0;
    this._reset(level.grid);
    return this;
  }

  /**
   * Start a Daily Challenge.
   * @param {{key:string, seed:number, title:string, grid:Array, objectives:Array, moveLimit?:number}} daily
   */
  startDaily(daily) {
    this.mode = MODE.DAILY;
    this.level = { levelNumber: 0, title: daily.title };
    this.daily = { key: daily.key, seed: daily.seed >>> 0 };
    this.objectives = daily.objectives.map((o) => ({ type: o.type, target: o.target, progress: 0 }));
    this.moveLimit = daily.moveLimit || 0;
    this._reset(daily.grid);
    return this;
  }

  _reset(grid) {
    this.grid = grid;
    this.meta = {};
    this.trayCount = 0;
    this.score = 0;
    this.comboCount = 0;
    this.movesSinceClear = 0;
    this.moves = 0;
    this.linesCleared = 0;
    this.gemsCollected = 0;
    this.cratesSmashed = 0;
    this.iceCracked = 0;
    this.tray = this._spawnTray();
    this._updateObjectives();
    this._evaluateEnd();
  }

  get isAdventure() {
    return this.mode === MODE.ADVENTURE;
  }

  get isDaily() {
    return this.mode === MODE.DAILY;
  }

  /** Adventure and Daily runs have objectives; Classic doesn't. */
  get hasObjectives() {
    return this.mode !== MODE.CLASSIC;
  }

  /** Moves remaining in a move-limited level, otherwise null. */
  get movesLeft() {
    return this.moveLimit ? Math.max(0, this.moveLimit - this.moves) : null;
  }

  /* ================= Queries ================= */

  inBounds(r, c) {
    return r >= 0 && c >= 0 && r < this.size && c < this.size;
  }

  /** A cell can receive a block if nothing (block, ice or crate) is in it. */
  isFree(r, c) {
    return !isOccupied(this.grid[r][c]);
  }

  /** Can `shape` (anything with `cells`) have its top-left at (row, col)? */
  canPlace(shape, row, col) {
    if (!shape) return false;
    for (const [dr, dc] of shape.cells) {
      const r = row + dr;
      const c = col + dc;
      if (!this.inBounds(r, c) || !this.isFree(r, c)) return false;
    }
    return true;
  }

  fitsAnywhere(shape) {
    for (let r = 0; r <= this.size - shape.h; r++) {
      for (let c = 0; c <= this.size - shape.w; c++) {
        if (this.canPlace(shape, r, c)) return true;
      }
    }
    return false;
  }

  /** Could `shape` complete at least one line somewhere? */
  canCompleteLine(shape) {
    for (let r = 0; r <= this.size - shape.h; r++) {
      for (let c = 0; c <= this.size - shape.w; c++) {
        const p = this.predictClears(shape, r, c);
        if (p && p.rows.length + p.cols.length > 0) return true;
      }
    }
    return false;
  }

  /** Per-slot boolean: does that tray piece have any legal spot? */
  getPlayableMask() {
    return this.tray.map((p) => !!p && this.fitsAnywhere(p));
  }

  hasAnyMove() {
    return this.tray.some((p) => p && this.fitsAnywhere(p));
  }

  countItems(item = ITEM.GEM) {
    let n = 0;
    for (const row of this.grid) for (const cell of row) if (cell.item === item) n++;
    return n;
  }

  objectivesMet() {
    return this.objectives.length > 0 && this.objectives.every((o) => o.progress >= o.target);
  }

  /**
   * Preview a drop at (row, col). Returns null if illegal, otherwise the lines
   * that would complete plus the crates that would smash and gems collected.
   */
  predictClears(shape, row, col) {
    if (!this.canPlace(shape, row, col)) return null;
    const N = this.size;
    const pending = new Set(shape.cells.map(([dr, dc]) => (row + dr) * N + (col + dc)));
    const occ = (r, c) => pending.has(r * N + c) || isOccupied(this.grid[r][c]);
    const { rows, cols } = this._scanLines(occ);
    if (!rows.length && !cols.length) return { rows, cols, crates: [], gems: [] };

    const lineCells = this._lineCells(rows, cols);
    const gems = [];
    const crateKeys = new Set();
    for (const { r, c } of lineCells) {
      const cell = this.grid[r][c];
      if (cell.item === ITEM.GEM) gems.push([r, c]);
      if (cell.obstacle?.type === OBSTACLE.CRATE) crateKeys.add(r * N + c);
    }
    this._forAdjacent(rows, cols, (r, c) => {
      if (this.grid[r][c].obstacle?.type === OBSTACLE.CRATE) crateKeys.add(r * N + c);
    });
    const crates = [...crateKeys].map((k) => [Math.floor(k / N), k % N]);
    return { rows, cols, crates, gems };
  }

  /* ================= Mutations ================= */

  /**
   * Place tray piece `trayIndex` with its top-left at (row, col).
   * Handles locking, simultaneous row+column clears, obstacles, gems,
   * scoring, combo, objectives, refill and end-of-game detection atomically.
   */
  place(trayIndex, row, col) {
    if (this.gameOver) return { ok: false, reason: 'game-over' };
    const piece = this.tray[trayIndex];
    if (!piece) return { ok: false, reason: 'empty-slot' };
    if (!this.canPlace(piece, row, col)) return { ok: false, reason: 'blocked' };

    // 1. Lock the piece (resting gems stay in their cells, now inside a block).
    const placedCells = piece.cells.map(([dr, dc]) => {
      const r = row + dr;
      const c = col + dc;
      const cell = this.grid[r][c];
      cell.filled = true;
      cell.color = piece.color;
      return [r, c];
    });
    this.tray[trayIndex] = null;
    this.moves += 1;

    // 2. Find every full line before touching anything so crossing lines clear together.
    const { rows, cols } = this._scanLines((r, c) => isOccupied(this.grid[r][c]));
    const clearedCells = [];
    const iceHits = [];
    const cratesSmashed = [];
    const gemsCollected = [];

    for (const { r, c } of this._lineCells(rows, cols)) {
      const cell = this.grid[r][c];
      if (cell.item === ITEM.GEM) {
        cell.item = null;
        gemsCollected.push({ r, c });
      }
      const ob = cell.obstacle;
      if (ob?.type === OBSTACLE.CRATE) {
        cell.obstacle = null;
        cratesSmashed.push({ r, c });
        continue;
      }
      if (ob?.type === OBSTACLE.ICE) {
        ob.hp -= 1;
        const melted = ob.hp <= 1;
        if (melted) cell.obstacle = null;
        iceHits.push({ r, c, melted, hp: melted ? 0 : ob.hp, color: cell.color });
        continue; // the block underneath survives this clear
      }
      clearedCells.push({ r, c, color: cell.color });
      this._clearCell(r, c);
    }

    // 3. Crates next to a cleared row/column smash too.
    this._forAdjacent(rows, cols, (r, c) => {
      const cell = this.grid[r][c];
      if (cell.obstacle?.type === OBSTACLE.CRATE) {
        cell.obstacle = null;
        cratesSmashed.push({ r, c, adjacent: true });
      }
    });

    // 4. Scoring & combo.
    const S = this.config.SCORING;
    const lines = rows.length + cols.length;
    const placementPoints = piece.size * S.POINTS_PER_BLOCK;
    let clearPoints = 0;
    let allClearBonus = 0;
    let comboBroken = false;
    const prevCombo = this.comboCount;

    if (lines > 0) {
      this.comboCount += 1;
      this.movesSinceClear = 0;
      this.linesCleared += lines;
      clearPoints = S.LINE_BASE * lines * this._lineMultiplier(lines) * this._comboMultiplier();
      if (!this.grid.some((rowCells) => rowCells.some(isOccupied))) {
        allClearBonus = S.ALL_CLEAR_BONUS;
      }
    } else {
      this.movesSinceClear += 1;
      if (this.comboCount > 0 && this.movesSinceClear >= this.config.COMBO_GRACE_MOVES) {
        this.comboCount = 0;
        this.movesSinceClear = 0;
        comboBroken = prevCombo >= 2;
      }
    }

    const objectPoints =
      gemsCollected.length * S.GEM_POINTS +
      cratesSmashed.length * S.CRATE_POINTS +
      iceHits.length * S.ICE_POINTS;
    const total = placementPoints + clearPoints + allClearBonus + objectPoints;
    this.score += total;
    this.gemsCollected += gemsCollected.length;
    this.cratesSmashed += cratesSmashed.length;
    this.iceCracked += iceHits.length;
    this._updateObjectives();

    // 5. Refill the tray only once all pieces are used.
    let trayRefilled = false;
    if (this.tray.every((p) => p === null)) {
      this.tray = this._spawnTray();
      trayRefilled = true;
    }

    // 6. Win / lose.
    this._evaluateEnd();

    return {
      ok: true,
      mode: this.mode,
      piece,
      trayIndex,
      row,
      col,
      placedCells,
      clearedRows: rows,
      clearedCols: cols,
      clearedCells,
      iceHits,
      cratesSmashed,
      gemsCollected,
      lines,
      comboCount: this.comboCount,
      comboBroken,
      movesSinceClear: this.movesSinceClear,
      allClear: allClearBonus > 0,
      points: {
        placement: placementPoints,
        clear: clearPoints,
        allClear: allClearBonus,
        objects: objectPoints,
        total,
      },
      score: this.score,
      objectives: this.objectives.map((o) => ({ ...o })),
      movesLeft: this.movesLeft,
      trayRefilled,
      playable: this.getPlayableMask(),
      status: this.status,
      lostReason: this.lostReason,
      gameOver: this.gameOver,
    };
  }

  /* ================= Power-ups ================= */

  /** Power-ups work while playing, and to rescue a board that has locked up. */
  canUsePowerUps() {
    return this.status === 'playing' || (this.status === 'lost' && this.lostReason === 'space');
  }

  /** Would rotating this tray piece change it? (A 2×2 or single block wouldn't.) */
  canRotate(index) {
    const piece = this.tray[index];
    if (!piece) return false;
    const shape = SHAPE_MAP.get(piece.shapeId);
    return !!shape && rotateShapeCW(shape).id !== shape.id;
  }

  /** True if some unplaceable tray piece would fit after one or more turns. */
  rotationWouldHelp() {
    return this.tray.some((p) => {
      if (!p || this.fitsAnywhere(p)) return false;
      let shape = SHAPE_MAP.get(p.shapeId);
      for (let i = 0; i < 3; i++) {
        shape = rotateShapeCW(shape);
        if (this.fitsAnywhere(shape)) return true;
      }
      return false;
    });
  }

  /** Turn tray piece `index` 90° clockwise. Keeps its uid and colour. */
  rotatePiece(index) {
    if (!this.canUsePowerUps()) return { ok: false, reason: 'not-allowed' };
    if (!this.canRotate(index)) return { ok: false, reason: 'symmetric' };
    const piece = this.tray[index];
    const shape = rotateShapeCW(SHAPE_MAP.get(piece.shapeId));
    const rotated = { ...piece, shapeId: shape.id, cells: shape.cells, w: shape.w, h: shape.h };
    this.tray[index] = rotated;
    this._evaluateEnd();
    return { ok: true, index, piece: rotated, playable: this.getPlayableMask(), status: this.status, gameOver: this.gameOver };
  }

  /**
   * Hammer: smash the 3×3 area centred on (row, col). Blocks are cleared,
   * ice is shattered (block and all), crates break and gems are collected.
   * Doesn't use a move or affect the combo.
   */
  smash(row, col) {
    if (!this.canUsePowerUps()) return { ok: false, reason: 'not-allowed' };
    if (!this.inBounds(row, col)) return { ok: false, reason: 'out-of-bounds' };

    const area = [];
    for (let r = row - 1; r <= row + 1; r++) {
      for (let c = col - 1; c <= col + 1; c++) {
        if (this.inBounds(r, c)) area.push({ r, c });
      }
    }
    const hasTarget = area.some(({ r, c }) => isOccupied(this.grid[r][c]) || this.grid[r][c].item);
    if (!hasTarget) return { ok: false, reason: 'empty' };

    const clearedCells = [];
    const iceHits = [];
    const cratesSmashed = [];
    const gemsCollected = [];
    for (const { r, c } of area) {
      const cell = this.grid[r][c];
      if (cell.item === ITEM.GEM) {
        cell.item = null;
        gemsCollected.push({ r, c });
      }
      const ob = cell.obstacle;
      if (ob?.type === OBSTACLE.CRATE) {
        cell.obstacle = null;
        cratesSmashed.push({ r, c });
        continue;
      }
      if (ob?.type === OBSTACLE.ICE) {
        cell.obstacle = null;
        iceHits.push({ r, c, melted: true, hp: 0, color: cell.color, shattered: true });
      }
      if (cell.filled) {
        clearedCells.push({ r, c, color: cell.color });
        this._clearCell(r, c);
      }
    }

    const S = this.config.SCORING;
    const total =
      clearedCells.length * this.config.POWERUPS.HAMMER_BLOCK_POINTS +
      gemsCollected.length * S.GEM_POINTS +
      cratesSmashed.length * S.CRATE_POINTS +
      iceHits.length * S.ICE_POINTS;
    this.score += total;
    this.gemsCollected += gemsCollected.length;
    this.cratesSmashed += cratesSmashed.length;
    this.iceCracked += iceHits.length;
    this._updateObjectives();
    this._evaluateEnd();

    return {
      ok: true,
      center: { r: row, c: col },
      clearedCells,
      iceHits,
      cratesSmashed,
      gemsCollected,
      points: { total },
      score: this.score,
      objectives: this.objectives.map((o) => ({ ...o })),
      playable: this.getPlayableMask(),
      status: this.status,
      lostReason: this.lostReason,
      gameOver: this.gameOver,
    };
  }

  /** Discard the remaining tray pieces and deal 3 fresh ones that all fit. */
  reroll() {
    if (!this.canUsePowerUps()) return { ok: false, reason: 'not-allowed' };
    this.tray = this._spawnTray({ allFit: true });
    this._evaluateEnd();
    return { ok: true, tray: this.tray, playable: this.getPlayableMask(), status: this.status, gameOver: this.gameOver };
  }

  /* ================= Persistence ================= */

  serialize() {
    return {
      v: this.config.SAVE_VERSION,
      size: this.size,
      mode: this.mode,
      level: this.level ? { ...this.level } : null,
      daily: this.daily ? { ...this.daily } : null,
      meta: JSON.parse(JSON.stringify(this.meta || {})),
      trayCount: this.trayCount,
      objectives: this.objectives.map((o) => ({ ...o })),
      moveLimit: this.moveLimit,
      grid: this.grid.map((row) =>
        row.map((cell) =>
          cell.filled || cell.obstacle || cell.item
            ? {
                filled: cell.filled,
                color: cell.color,
                obstacle: cell.obstacle ? { ...cell.obstacle } : null,
                item: cell.item,
              }
            : null
        )
      ),
      tray: this.tray.map((p) => (p ? { shapeId: p.shapeId, color: p.color } : null)),
      score: this.score,
      comboCount: this.comboCount,
      movesSinceClear: this.movesSinceClear,
      moves: this.moves,
      linesCleared: this.linesCleared,
      gemsCollected: this.gemsCollected,
      cratesSmashed: this.cratesSmashed,
      iceCracked: this.iceCracked,
    };
  }

  /**
   * Load a serialized state (v2, or a v1 Classic save from the first release).
   * Returns false and leaves the current state untouched if the data is invalid.
   */
  restore(data) {
    try {
      if (!data || ![1, 2, 3].includes(data.v) || data.size !== this.size) return false;
      if (!Array.isArray(data.grid) || data.grid.length !== this.size) return false;
      if (!Array.isArray(data.tray) || data.tray.length !== this.config.TRAY_SIZE) return false;

      const mode = data.v === 1 ? MODE.CLASSIC : data.mode;
      if (!Object.values(MODE).includes(mode)) return false;
      const objectives = mode === MODE.CLASSIC ? [] : data.objectives;
      if (mode === MODE.DAILY && !(data.daily && typeof data.daily.key === 'string')) return false;
      if (mode !== MODE.CLASSIC) {
        if (!data.level || !Array.isArray(objectives) || !objectives.length) return false;
        if (!objectives.every((o) => o && Object.values(OBJECTIVE).includes(o.type) && o.target > 0)) {
          return false;
        }
      }

      const grid = createGrid(this.size);
      for (let r = 0; r < this.size; r++) {
        if (!Array.isArray(data.grid[r]) || data.grid[r].length !== this.size) return false;
        for (let c = 0; c < this.size; c++) {
          const saved = data.grid[r][c];
          if (!saved) continue;
          const cell = grid[r][c];
          cell.filled = typeof saved.filled === 'boolean' ? saved.filled : typeof saved.color === 'string';
          cell.color = cell.filled ? saved.color : null;
          cell.obstacle = saved.obstacle && typeof saved.obstacle === 'object' ? { ...saved.obstacle } : null;
          cell.item = saved.item === ITEM.GEM ? ITEM.GEM : null;
        }
      }

      const tray = data.tray.map((p) => {
        if (!p) return null;
        const shape = SHAPE_MAP.get(p.shapeId);
        if (!shape) throw new Error(`Unknown shape ${p.shapeId}`);
        return this._makePiece(shape, p.color);
      });
      if (tray.every((p) => p === null)) return false;

      this.mode = mode;
      this.level = mode === MODE.CLASSIC ? null : { levelNumber: Number(data.level.levelNumber), title: String(data.level.title) };
      this.daily = mode === MODE.DAILY ? { key: data.daily.key, seed: Number(data.daily.seed) >>> 0 } : null;
      this.meta = data.meta && typeof data.meta === 'object' ? JSON.parse(JSON.stringify(data.meta)) : {};
      this.trayCount = Number(data.trayCount) || 0;
      this.objectives = objectives.map((o) => ({ type: o.type, target: Number(o.target), progress: 0 }));
      this.moveLimit = mode === MODE.CLASSIC ? 0 : Number(data.moveLimit) || 0;
      this.grid = grid;
      this.tray = tray;
      this.score = Number(data.score) || 0;
      this.comboCount = Number(data.comboCount) || 0;
      this.movesSinceClear = Number(data.movesSinceClear) || 0;
      this.moves = Number(data.moves) || 0;
      this.linesCleared = Number(data.linesCleared) || 0;
      this.gemsCollected = Number(data.gemsCollected) || 0;
      this.cratesSmashed = Number(data.cratesSmashed) || 0;
      this.iceCracked = Number(data.iceCracked) || 0;
      this._updateObjectives();
      this._evaluateEnd();
      return true;
    } catch {
      return false;
    }
  }

  /* ================= Internals ================= */

  _scanLines(isFilled) {
    const rows = [];
    const cols = [];
    for (let r = 0; r < this.size; r++) {
      let full = true;
      for (let c = 0; c < this.size && full; c++) full = isFilled(r, c);
      if (full) rows.push(r);
    }
    for (let c = 0; c < this.size; c++) {
      let full = true;
      for (let r = 0; r < this.size && full; r++) full = isFilled(r, c);
      if (full) cols.push(c);
    }
    return { rows, cols };
  }

  /** Unique cells covered by the given rows and columns. */
  _lineCells(rows, cols) {
    const out = new Map();
    const add = (r, c) => out.set(r * this.size + c, { r, c });
    rows.forEach((r) => { for (let c = 0; c < this.size; c++) add(r, c); });
    cols.forEach((c) => { for (let r = 0; r < this.size; r++) add(r, c); });
    return [...out.values()];
  }

  /** Visit every cell in the rows/columns directly beside the cleared lines. */
  _forAdjacent(rows, cols, fn) {
    for (const r of rows) {
      for (const rr of [r - 1, r + 1]) {
        if (rr < 0 || rr >= this.size) continue;
        for (let c = 0; c < this.size; c++) fn(rr, c);
      }
    }
    for (const c of cols) {
      for (const cc of [c - 1, c + 1]) {
        if (cc < 0 || cc >= this.size) continue;
        for (let r = 0; r < this.size; r++) fn(r, cc);
      }
    }
  }

  _clearCell(r, c) {
    const cell = this.grid[r][c];
    cell.filled = false;
    cell.color = null;
    cell.item = null;
  }

  _updateObjectives() {
    for (const o of this.objectives) {
      if (o.type === OBJECTIVE.SCORE) o.progress = this.score;
      else if (o.type === OBJECTIVE.GEMS) o.progress = this.gemsCollected;
    }
  }

  _evaluateEnd() {
    this.lostReason = null;
    if (this.hasObjectives && this.objectivesMet()) {
      this.status = 'won';
    } else if (this.hasObjectives && this.moveLimit && this.moves >= this.moveLimit) {
      this.status = 'lost';
      this.lostReason = 'moves';
    } else if (!this.hasAnyMove()) {
      this.status = 'lost';
      this.lostReason = 'space';
    } else {
      this.status = 'playing';
    }
    this.gameOver = this.status !== 'playing';
  }

  _lineMultiplier(lines) {
    const table = this.config.SCORING.MULTI_LINE_MULTIPLIER;
    return table[Math.min(lines, table.length - 1)];
  }

  _comboMultiplier() {
    return 1 + Math.max(0, this.comboCount - 1) * this.config.SCORING.COMBO_MULTIPLIER_STEP;
  }

  _makePiece(shape, color) {
    this._uid += 1;
    return {
      uid: this._uid,
      shapeId: shape.id,
      cells: shape.cells,
      w: shape.w,
      h: shape.h,
      size: shape.size,
      color,
    };
  }

  /**
   * The RNG for the next tray set. Daily runs give each set its own seeded
   * stream, so set k is the same for every player regardless of their board.
   */
  _nextTrayRng() {
    const k = this.trayCount;
    this.trayCount += 1;
    if (this.mode === MODE.DAILY && this.daily) {
      return mulberry32(hashString(`${this.daily.seed}:${k}`));
    }
    return this.rng;
  }

  _spawnTray({ allFit: forceAllFit = false } = {}) {
    const S = this.config.SPAWN;
    const rng = this._nextTrayRng();
    const obstacles = this.mode !== MODE.CLASSIC;
    const chance = obstacles ? S.ADVENTURE_ASSIST : S.CLASSIC_ASSIST;
    const allFit = forceAllFit || (obstacles && S.ADVENTURE_ALL_FIT);
    const shapes = generateTray(
      rng,
      this.config.TRAY_SIZE,
      (shape) => this.fitsAnywhere(shape),
      S,
      chance > 0 || allFit ? { chance, allFit, canClear: (shape) => this.canCompleteLine(shape) } : null
    );
    // Give each piece in the set a different colour where possible.
    const palette = [...this.config.COLORS];
    for (let i = palette.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [palette[i], palette[j]] = [palette[j], palette[i]];
    }
    return shapes.map((shape, i) => this._makePiece(shape, palette[i % palette.length]));
  }
}
