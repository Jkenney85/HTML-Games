/**
 * storage.js — tiny localStorage wrapper. Never throws (private mode, quota,
 * disabled storage all degrade to "nothing saved").
 *
 * Keys (with prefix):
 *   best              Classic high score              (unchanged since v1)
 *   save              Classic in-progress run          (unchanged key; v1 or v2 format)
 *   adventure.save    Adventure in-progress level
 *   adventure.progress { unlocked, current, best: { [level]: score } }
 *   daily.save        Daily Challenge in-progress run (only valid for its date)
 *   daily.history     { completed: [YYYY-MM-DD…], bestStreak, best: { [date]: score } }
 *   stars             star balance (integer)
 *   powerups          { rotate, hammer, reroll } charges
 *   themes            { active, unlocked: [...] }
 *   muted             '1' | '0'
 *   mode              last played mode
 *   schema            storage schema version
 */

import { CONFIG } from './config.js';

const SAVE_KEYS = { classic: 'save', adventure: 'adventure.save', daily: 'daily.save' };
const THEME_IDS = CONFIG.THEMES.map((t) => t.id);
const clampInt = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.floor(Number(v)) || 0));

export class GameStorage {
  constructor(prefix = 'prismgrid.') {
    this.prefix = prefix;
  }

  _get(key) {
    try {
      return window.localStorage.getItem(this.prefix + key);
    } catch {
      return null;
    }
  }

  _set(key, value) {
    try {
      window.localStorage.setItem(this.prefix + key, value);
      return true;
    } catch {
      return false;
    }
  }

  _remove(key) {
    try {
      window.localStorage.removeItem(this.prefix + key);
    } catch {
      /* ignore */
    }
  }

  _json(key) {
    const raw = this._get(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      this._remove(key);
      return null;
    }
  }

  /**
   * Bring older storage up to date, one schema step at a time.
   *   v1 → v2: Classic `best`/`save` keep their keys and formats; just validate.
   *   v2 → v3: add safe defaults for stars, power-ups, themes and daily history.
   * Every getter below also tolerates missing or corrupt values, so a failed
   * write can never break the game.
   */
  migrate(schema) {
    let current = parseInt(this._get('schema'), 10) || 1;
    if (current >= schema) return;

    if (current < 2) {
      const best = parseInt(this._get('best'), 10);
      if (this._get('best') !== null && !(Number.isFinite(best) && best >= 0)) this._remove('best');
      const save = this._json('save'); // drops unparseable saves
      if (save && typeof save !== 'object') this._remove('save');
      current = 2;
    }
    if (current < 3) {
      if (this._get('stars') === null) this.setStars(0);
      if (this._get('powerups') === null) this.setPowerUps({ ...CONFIG.POWERUPS.START });
      if (this._get('themes') === null) this.setThemes({ active: 'jewel', unlocked: ['jewel'] });
      if (this._get('daily.history') === null) this.setDailyHistory({ completed: [], bestStreak: 0, best: {} });
      current = 3;
    }
    this._set('schema', String(schema));
  }

  /* ---------- Classic best ---------- */

  getBest() {
    const n = parseInt(this._get('best'), 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  setBest(score) {
    this._set('best', String(Math.max(0, Math.floor(score))));
  }

  /* ---------- In-progress runs ---------- */

  saveGame(mode, state) {
    this._set(SAVE_KEYS[mode] || SAVE_KEYS.classic, JSON.stringify(state));
  }

  loadGame(mode = 'classic') {
    return this._json(SAVE_KEYS[mode] || SAVE_KEYS.classic);
  }

  hasGame(mode = 'classic') {
    return this._get(SAVE_KEYS[mode] || SAVE_KEYS.classic) !== null;
  }

  clearGame(mode = 'classic') {
    this._remove(SAVE_KEYS[mode] || SAVE_KEYS.classic);
  }

  /* ---------- Adventure progress ---------- */

  getAdventureProgress() {
    const p = this._json('adventure.progress') || {};
    const unlocked = Math.max(1, Math.floor(Number(p.unlocked)) || 1);
    const current = Math.min(unlocked, Math.max(1, Math.floor(Number(p.current)) || unlocked));
    const best = p.best && typeof p.best === 'object' ? p.best : {};
    return { unlocked, current, best };
  }

  setAdventureProgress(progress) {
    this._set('adventure.progress', JSON.stringify(progress));
  }

  /* ---------- Stars ---------- */

  getStars() {
    return clampInt(this._get('stars'), 0, 1e6);
  }

  setStars(n) {
    this._set('stars', String(clampInt(n, 0, 1e6)));
  }

  /* ---------- Power-ups ---------- */

  getPowerUps() {
    const saved = this._json('powerups');
    const out = {};
    for (const tool of CONFIG.POWERUPS.ORDER) {
      out[tool] = saved && tool in saved
        ? clampInt(saved[tool], 0, CONFIG.POWERUPS.MAX)
        : CONFIG.POWERUPS.START[tool];
    }
    return out;
  }

  setPowerUps(p) {
    this._set('powerups', JSON.stringify(p));
  }

  /* ---------- Themes ---------- */

  getThemes() {
    const t = this._json('themes') || {};
    const unlocked = Array.isArray(t.unlocked) ? t.unlocked.filter((id) => THEME_IDS.includes(id)) : [];
    if (!unlocked.includes('jewel')) unlocked.unshift('jewel');
    const active = unlocked.includes(t.active) ? t.active : 'jewel';
    return { active, unlocked };
  }

  setThemes(t) {
    this._set('themes', JSON.stringify(t));
  }

  /* ---------- Daily Challenge ---------- */

  getDailyHistory() {
    const h = this._json('daily.history') || {};
    const valid = (k) => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
    const completed = Array.isArray(h.completed) ? [...new Set(h.completed.filter(valid))].sort() : [];
    const best = h.best && typeof h.best === 'object' ? h.best : {};
    return { completed, bestStreak: clampInt(h.bestStreak, 0, 1e5), best };
  }

  setDailyHistory(h) {
    this._set('daily.history', JSON.stringify(h));
  }

  /* ---------- Preferences ---------- */

  getMuted() {
    return this._get('muted') === '1';
  }

  setMuted(muted) {
    this._set('muted', muted ? '1' : '0');
  }

  getLastMode() {
    const m = this._get('mode');
    return m === 'adventure' || m === 'daily' ? m : 'classic';
  }

  setLastMode(mode) {
    this._set('mode', mode);
  }
}
