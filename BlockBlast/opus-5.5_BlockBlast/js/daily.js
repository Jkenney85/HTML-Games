/**
 * daily.js — deterministic Daily Challenge.
 *
 * Everything is derived from the local calendar date (YYYY-MM-DD):
 *   seed  = FNV-1a hash of "<salt>-<date>"
 *   board = generateBoardRows(mulberry32(seed), difficulty-for-weekday)
 *   tray  = piece set k uses its own stream mulberry32(hash(seed + ':' + k))
 *
 * So every player on the same day gets the same starting board, the same
 * objectives and the same sequence of tray pieces. (The fairness rule only
 * swaps a piece when it can't fit anywhere on that player's board.)
 *
 * Also: streak counting and month-calendar helpers for the menu card.
 */

import { CONFIG } from './config.js';
import { mulberry32, hashString } from './shapes.js';
import { buildGrid, generateBoardRows, describeRows } from './levels.js';
import { OBJECTIVE } from './engine.js';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* ===================== Dates ===================== */

const pad = (n) => String(n).padStart(2, '0');

/** Local calendar date as YYYY-MM-DD (not UTC, so "today" matches the player's clock). */
export function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(key, n) {
  const d = parseKey(key);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}

/** Monday = 0 … Sunday = 6 */
export function weekdayIndex(key) {
  return (parseKey(key).getDay() + 6) % 7;
}

export function prettyDate(key, { weekday = true } = {}) {
  const d = parseKey(key);
  const day = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return weekday ? `${WEEKDAYS[weekdayIndex(key)]}, ${day}` : day;
}

/* ===================== Challenge ===================== */

export function dailySeed(key) {
  return hashString(`${CONFIG.DAILY.SEED_SALT}-${key}`);
}

/** Pure definition (legend rows + objectives) for a given date. */
export function getDailyDef(key = dateKey()) {
  const seed = dailySeed(key);
  const rng = mulberry32(seed);
  const dow = weekdayIndex(key);
  const difficulty = CONFIG.DAILY.BASE_DIFFICULTY + dow * CONFIG.DAILY.WEEKDAY_RAMP;
  const rows = generateBoardRows(rng, difficulty);
  const gemsOnBoard = describeRows(rows).gems;

  return {
    key,
    seed,
    title: `${WEEKDAYS[dow]} Challenge`,
    rows,
    objectives: [
      { type: OBJECTIVE.GEMS, target: Math.max(1, Math.min(gemsOnBoard, 3 + Math.floor(dow / 2))) },
      { type: OBJECTIVE.SCORE, target: 300 + dow * 50 },
    ],
    moveLimit: 0,
  };
}

/** Ready for engine.startDaily(): includes a fresh grid. */
export function getDaily(key = dateKey()) {
  const def = getDailyDef(key);
  return {
    ...def,
    objectives: def.objectives.map((o) => ({ ...o })),
    grid: buildGrid(def.rows, def.seed % CONFIG.COLORS.length),
  };
}

/** The RNG for the k-th tray of a daily run — independent of how the board looks. */
export function trayRng(seed, k) {
  return mulberry32(hashString(`${seed}:${k}`));
}

/* ===================== History & streaks ===================== */

/**
 * Current streak: consecutive completed days ending today, or ending
 * yesterday if today isn't done yet (so the streak isn't shown as broken
 * before the player has had a chance to play).
 */
export function computeStreak(completed, today = dateKey()) {
  const done = completed instanceof Set ? completed : new Set(completed);
  let k = done.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (done.has(k)) {
    n++;
    k = addDays(k, -1);
  }
  return n;
}

/**
 * Month grid for the calendar badge: Monday-first weeks, null for padding.
 * @returns {{ label:string, cells:(null|{day:number,key:string,done:boolean,today:boolean,future:boolean})[] }}
 */
export function monthCalendar(completed, today = dateKey()) {
  const done = completed instanceof Set ? completed : new Set(completed);
  const t = parseKey(today);
  const year = t.getFullYear();
  const month = t.getMonth();
  const first = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;

  const cells = Array(lead).fill(null);
  for (let day = 1; day <= daysInMonth; day++) {
    const key = `${year}-${pad(month + 1)}-${pad(day)}`;
    cells.push({ day, key, done: done.has(key), today: key === today, future: key > today });
  }
  while (cells.length % 7) cells.push(null);
  return { label: `${MONTHS[month]} ${year}`, cells };
}

export const WEEKDAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
