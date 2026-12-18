// localStorage wrapper: campaign progress, Endless records, Bricks, upgrade
// levels, themes and settings. Every access is guarded so private browsing or
// a full quota never breaks play. Older saves are migrated on load: any field
// they lack gets its default (0 Bricks, level-1 upgrades, the default theme).

import { UPGRADES, THEMES, DEFAULT_THEME, FREE_THEMES } from './config.js';

const KEY = 'swarm-surge.v1';

const DEFAULT_UPGRADES = Object.freeze(
  Object.fromEntries(Object.values(UPGRADES).map((u) => [u.key, 1]))
);

const DEFAULTS = Object.freeze({
  stage: 1,            // stage the Campaign button resumes at
  maxStage: 1,         // highest stage unlocked
  endlessBest: 0,
  endlessBestTime: 0,
  endlessBestDefeated: 0,
  endlessRuns: 0,
  muted: false,
  bricks: 0,
  bricksEarned: 0,     // lifetime total
  upgrades: DEFAULT_UPGRADES,
  activeTheme: DEFAULT_THEME,
  unlockedThemes: FREE_THEMES,
});

const num = (v, d, min = 0) => (Number.isFinite(v) && v >= min ? v : d);

/** Fill in missing or invalid fields so saves from any earlier version load. */
function migrate(raw) {
  const s = { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
  s.stage = Math.floor(num(s.stage, 1, 1));
  s.maxStage = Math.max(s.stage, Math.floor(num(s.maxStage, 1, 1)));
  s.bricks = Math.floor(num(s.bricks, 0));
  s.bricksEarned = Math.max(s.bricks, Math.floor(num(s.bricksEarned, 0)));
  s.muted = !!s.muted;

  const ups = {};
  for (const u of Object.values(UPGRADES)) {
    const lvl = s.upgrades && s.upgrades[u.key];
    ups[u.key] = Math.min(u.maxLevel, Math.floor(num(lvl, 1, 1)));
  }
  s.upgrades = ups;

  const owned = new Set(Array.isArray(s.unlockedThemes) ? s.unlockedThemes.filter((t) => THEMES[t]) : []);
  for (const t of FREE_THEMES) owned.add(t);
  s.unlockedThemes = [...owned];
  if (!THEMES[s.activeTheme] || !owned.has(s.activeTheme)) s.activeTheme = DEFAULT_THEME;
  return s;
}

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    return migrate(raw ? JSON.parse(raw) : null);
  } catch {
    return migrate(null);
  }
}

let cache = read();

function write() {
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* ignore */ }
}

export const storage = {
  get(key) { return cache[key]; },

  all() { return structuredClone(cache); },

  set(patch) {
    cache = { ...cache, ...patch };
    write();
    return cache;
  },

  /** Record a cleared stage and unlock the next one. */
  completeStage(n) {
    return this.set({ stage: n + 1, maxStage: Math.max(cache.maxStage, n + 1) });
  },

  /** Record an Endless run; returns true when it is a new best score. */
  recordEndless(score, seconds, defeated) {
    const best = score > cache.endlessBest;
    this.set({
      endlessRuns: cache.endlessRuns + 1,
      endlessBest: Math.max(cache.endlessBest, score),
      endlessBestTime: Math.max(cache.endlessBestTime, Math.floor(seconds)),
      endlessBestDefeated: Math.max(cache.endlessBestDefeated, defeated),
    });
    return best;
  },

  // ---- Bricks ----------------------------------------------------------------

  addBricks(n) {
    n = Math.max(0, Math.floor(n));
    return this.set({ bricks: cache.bricks + n, bricksEarned: cache.bricksEarned + n }).bricks;
  },

  /** Spend Bricks if the balance allows it; returns true on success. */
  spend(cost) {
    if (!Number.isFinite(cost) || cost < 0 || cache.bricks < cost) return false;
    this.set({ bricks: cache.bricks - cost });
    return true;
  },

  // ---- Upgrades --------------------------------------------------------------

  level(id) { return cache.upgrades[UPGRADES[id].key]; },

  setLevel(id, level) {
    const u = UPGRADES[id];
    this.set({ upgrades: { ...cache.upgrades, [u.key]: Math.min(u.maxLevel, Math.max(1, level)) } });
  },

  // ---- Themes ----------------------------------------------------------------

  ownsTheme(id) { return cache.unlockedThemes.includes(id); },

  unlockTheme(id) {
    if (!THEMES[id] || this.ownsTheme(id)) return;
    this.set({ unlockedThemes: [...cache.unlockedThemes, id] });
  },

  setTheme(id) {
    if (THEMES[id] && this.ownsTheme(id)) this.set({ activeTheme: id });
  },

  /** Clears progress, records, Bricks, upgrades and themes (keeps the mute setting). */
  reset() {
    cache = migrate({ muted: cache.muted });
    write();
  },
};
