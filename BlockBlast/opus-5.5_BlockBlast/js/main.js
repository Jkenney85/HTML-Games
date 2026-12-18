/**
 * main.js — wires engine, levels, daily, renderer, input, storage and audio
 * together and runs the app flow:
 *   start menu → Classic / Adventure / Daily → results
 * plus the power-up toolbar, the Stars economy, themes and the "rescue"
 * state (board locked up but a power-up could save the run).
 */

import { CONFIG } from './config.js';
import { GameEngine, MODE, OBJECTIVE } from './engine.js';
import { getLevel, getLevelDef } from './levels.js';
import { dateKey, prettyDate, getDaily, getDailyDef, computeStreak, monthCalendar, WEEKDAY_INITIALS, parseKey } from './daily.js';
import { Renderer } from './renderer.js';
import { InputController } from './input.js';
import { GameStorage } from './storage.js';
import { GameAudio, Haptics } from './audio.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString();
const P = CONFIG.POWERUPS;

const els = {
  app: $('app'),
  hud: $('hud'),
  board: $('board'),
  boardWrap: $('board-wrap'),
  tray: $('tray'),
  fx: $('fx'),
  drag: $('drag-piece'),
  popups: $('popups'),
  score: $('score'),
  best: $('best'),
  combo: $('combo'),
  comboCount: $('combo-count'),
  comboPips: $('combo-pips'),
  levelLabel: $('level-label'),
  levelNum: $('level-num'),
  levelTitle: $('level-title'),
  objectives: $('objectives'),
  moves: $('moves'),
  movesValue: $('moves-value'),
  btnMute: $('btn-mute'),
  btnMenu: $('btn-menu'),
  // toolbar
  toolbar: $('toolbar'),
  tools: { rotate: $('tool-rotate'), hammer: $('tool-hammer'), reroll: $('tool-reroll') },
  stars: $('stars-value'),
  starsPill: $('stars-pill'),
  btnThemes: $('btn-themes'),
  toast: $('toast'),
  rescue: $('rescue'),
  btnGiveUp: $('btn-give-up'),
  // menu
  menu: $('menu'),
  menuClose: $('btn-menu-close'),
  menuStars: $('menu-stars'),
  btnMenuThemes: $('btn-menu-themes'),
  tabs: [...document.querySelectorAll('.seg-btn')],
  panels: [...document.querySelectorAll('.panel')],
  menuBest: $('menu-best'),
  btnClassicContinue: $('btn-classic-continue'),
  btnClassicNew: $('btn-classic-new'),
  levelGrid: $('level-grid'),
  advSummary: $('adv-summary'),
  btnAdvPlay: $('btn-adv-play'),
  btnAdvRestart: $('btn-adv-restart'),
  // daily
  dailyDate: $('daily-date'),
  dailyTitle: $('daily-title'),
  dailyGoals: $('daily-goals'),
  dailyStreak: $('daily-streak'),
  dailyBestStreak: $('daily-best-streak'),
  dailyMonth: $('daily-month'),
  dailyMonthCount: $('daily-month-count'),
  dailyCal: $('daily-cal'),
  dailyReward: $('daily-reward'),
  btnDailyPlay: $('btn-daily-play'),
  btnDailyRestart: $('btn-daily-restart'),
  // themes
  themes: $('themes'),
  themesClose: $('btn-themes-close'),
  themeList: $('theme-list'),
  themesStars: $('themes-stars'),
  // result + confirm
  result: $('result'),
  resultKicker: $('result-kicker'),
  resultTitle: $('result-title'),
  resultBadge: $('result-badge'),
  resultStats: $('result-stats'),
  resultPrimary: $('result-primary'),
  resultSecondary: $('result-secondary'),
  confirm: $('confirm'),
  confirmTitle: $('confirm-title'),
  confirmText: $('confirm-text'),
  btnConfirmYes: $('btn-confirm-yes'),
  btnConfirmNo: $('btn-confirm-no'),
};

/* ================= State ================= */

const storage = new GameStorage(CONFIG.STORAGE_PREFIX);
storage.migrate(CONFIG.STORAGE_SCHEMA);

const engine = new GameEngine(CONFIG);
const renderer = new Renderer({ engine, els });

let best = storage.getBest();
let bestAtGameStart = best;
let progress = storage.getAdventureProgress();
let stars = storage.getStars();
let inventory = storage.getPowerUps();
let themeState = storage.getThemes();
let dailyHistory = storage.getDailyHistory();
let phase = 'menu';          // 'menu' | 'playing' | 'rescue' | 'ending' | 'result'
let sessionActive = false;   // a game has been started/loaded this session
let menuTab = storage.getLastMode();
let tool = null;             // active power-up tool: 'rotate' | 'hammer' | null
let endTimers = [];
let lastReward = null;       // { stars, first, streak } for the result screen

/* ================= Audio, haptics & mute ================= */

GameAudio.attachUnlock();
GameAudio.setMuted(storage.getMuted());
renderer.setMuted(storage.getMuted());
els.btnMute.addEventListener('click', () => {
  const muted = !GameAudio.muted;
  GameAudio.setMuted(muted);
  storage.setMuted(muted);
  renderer.setMuted(muted);
  if (!muted) GameAudio.onPickup(null); // tiny confirmation tick
});

/* ================= Themes ================= */

const themeById = (id) => CONFIG.THEMES.find((t) => t.id === id) || CONFIG.THEMES[0];

function applyTheme(id) {
  const theme = themeById(id);
  document.documentElement.dataset.theme = theme.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.metaColor);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme.id === 'matcha' ? 'light' : 'dark');
  renderer.setTheme(theme);
  if (sessionActive) syncTray(false);
}

function openThemes() {
  setTool(null);
  renderThemes();
  openOverlay(els.themes);
}

function closeThemes() {
  closeOverlay(els.themes);
}

function renderThemes() {
  els.themesStars.textContent = fmt(stars);
  els.themeList.innerHTML = '';
  for (const theme of CONFIG.THEMES) {
    const owned = themeState.unlocked.includes(theme.id);
    const active = themeState.active === theme.id;
    const card = document.createElement('div');
    card.className = `theme-card${active ? ' active' : ''}${owned ? '' : ' locked'}`;
    card.dataset.theme = theme.id;

    const preview = document.createElement('canvas');
    preview.className = 'theme-preview';
    const info = document.createElement('div');
    info.className = 'theme-info';
    const name = document.createElement('b');
    name.textContent = theme.name;
    const blurb = document.createElement('span');
    blurb.textContent = theme.blurb;
    info.append(name, blurb);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'theme-btn';
    btn.dataset.theme = theme.id;
    if (active) {
      btn.textContent = 'In use';
      btn.disabled = true;
    } else if (owned) {
      btn.textContent = 'Use';
    } else {
      btn.innerHTML = `<span class="star-glyph" aria-hidden="true">★</span> ${theme.cost}`;
      btn.setAttribute('aria-label', `Unlock ${theme.name} for ${theme.cost} stars`);
      btn.classList.add(stars >= theme.cost ? 'can-buy' : 'cant-buy');
    }
    card.append(preview, info, btn);
    els.themeList.appendChild(card);
    renderer.renderThemePreview(preview, theme, 96, 58);
  }
}

els.themeList.addEventListener('click', (e) => {
  const btn = e.target.closest('.theme-btn');
  if (!btn || btn.disabled) return;
  const theme = themeById(btn.dataset.theme);
  if (themeState.unlocked.includes(theme.id)) {
    themeState.active = theme.id;
    storage.setThemes(themeState);
    applyTheme(theme.id);
    renderThemes();
    return;
  }
  if (stars < theme.cost) {
    renderer.toast(`You need ${theme.cost - stars} more ★ for ${theme.name}`);
    btn.classList.remove('nope');
    void btn.offsetWidth;
    btn.classList.add('nope');
    return;
  }
  askConfirm(`Unlock ${theme.name}?`, `Spend ${theme.cost} ★ (you have ${stars} ★).`, `Unlock`, () => {
    spendStars(theme.cost);
    themeState.unlocked.push(theme.id);
    themeState.active = theme.id;
    storage.setThemes(themeState);
    applyTheme(theme.id);
    renderThemes();
    GameAudio.onThemeUnlock();
    Haptics.pulse(CONFIG.HAPTICS.DAILY);
    renderer.toast(`${theme.name} unlocked!`);
    const card = els.themeList.querySelector(`.theme-card[data-theme="${theme.id}"]`);
    if (card) card.classList.add('unlocked-now');
  });
});
els.themesClose.addEventListener('click', closeThemes);
els.themes.addEventListener('click', (e) => {
  if (e.target === els.themes) closeThemes();
});
els.btnThemes.addEventListener('click', openThemes);
els.btnMenuThemes.addEventListener('click', openThemes);

/* ================= Stars ================= */

function addStars(n, { popup = true } = {}) {
  if (n <= 0) return;
  stars += n;
  storage.setStars(stars);
  if (popup && sessionActive) renderer.starsEarned(n);
  GameAudio.onStars(n);
  syncToolbar();
}

function spendStars(n) {
  stars = Math.max(0, stars - n);
  storage.setStars(stars);
  syncToolbar();
}

/** Classic: +1 ★ per 1,000-point milestone and per ×5 combo. */
function checkClassicStars(res) {
  if (engine.mode !== MODE.CLASSIC) return;
  const S = CONFIG.STARS;
  const m = engine.meta;
  const milestone = Math.floor(engine.score / S.CLASSIC_MILESTONE);
  const earnedMilestones = milestone - (m.milestone || 0);
  if (earnedMilestones > 0) {
    m.milestone = milestone;
    addStars(earnedMilestones);
    const g = renderer.refreshGridRect();
    const cx = g.left + (CONFIG.GRID_SIZE * g.cell) / 2;
    renderer.popup(`${fmt(milestone * S.CLASSIC_MILESTONE)} points!`, cx, g.top + g.cell * 1.2, 'pop-milestone');
  }
  // The combo count rises by one per clearing move, so each multiple is hit once per chain.
  if (res && res.lines > 0 && res.comboCount >= S.COMBO_STAR_EVERY && res.comboCount % S.COMBO_STAR_EVERY === 0) {
    addStars(1);
  }
}

/* ================= HUD sync ================= */

function syncHud(instant = false) {
  renderer.setScore(engine.score, instant);
  renderer.setBest(best);
  renderer.setCombo(engine.comboCount, engine.movesSinceClear, CONFIG.COMBO_GRACE_MOVES);
  if (engine.hasObjectives) {
    renderer.updateObjectives(engine.objectives);
    renderer.setMoves(engine.movesLeft);
  } else {
    renderer.setMoves(null);
  }
}

function syncTray(animate = true) {
  renderer.renderTray(engine.tray, engine.getPlayableMask(), { animate });
  const turnable = new Set(engine.meta?.turnable || []);
  engine.tray.forEach((p, i) => renderer.slots[i].classList.toggle('turnable', !!p && turnable.has(p.uid)));
}

function charges() {
  if (engine.isDaily) {
    if (!engine.meta.charges) engine.meta.charges = { ...P.DAILY_CHARGES };
    return engine.meta.charges;
  }
  return inventory;
}

function toolsUsable() {
  return (
    sessionActive &&
    (phase === 'playing' || phase === 'rescue') &&
    els.menu.hidden && els.confirm.hidden && els.themes.hidden && els.result.hidden &&
    engine.canUsePowerUps()
  );
}

function syncToolbar() {
  renderer.setToolbar({
    counts: sessionActive ? charges() : inventory,
    stars,
    mode: tool,
    daily: sessionActive && engine.isDaily,
    helpful: phase === 'rescue' ? rescueTools() : null,
    costs: P.COST,
    enabled: sessionActive && (phase === 'playing' || phase === 'rescue'),
  });
}

function persist() {
  if (!sessionActive) return;
  if (engine.gameOver && phase !== 'rescue') storage.clearGame(engine.mode);
  else storage.saveGame(engine.mode, engine.serialize());
}

/* ================= Starting games ================= */

function clearEndTimers() {
  endTimers.forEach(clearTimeout);
  endTimers = [];
}

/** A locked board that a power-up might still save. */
function restorable(probe) {
  if (!probe.gameOver) return true;
  return probe.status === 'lost' && probe.lostReason === 'space';
}

function tryRestore(mode, check = () => true) {
  const saved = storage.loadGame(mode);
  if (!saved) return false;
  const probe = new GameEngine(CONFIG);
  if (!probe.restore(saved) || probe.mode !== mode || !restorable(probe) || !check(probe)) {
    storage.clearGame(mode);
    return false;
  }
  return engine.restore(saved);
}

function playClassic({ fresh = false } = {}) {
  persist();
  if (fresh) storage.clearGame(MODE.CLASSIC);
  if (fresh || !tryRestore(MODE.CLASSIC)) engine.startClassic();
  enterGame();
}

function playLevel(n, { fresh = false } = {}) {
  if (n > progress.unlocked) return;
  persist();
  if (fresh) storage.clearGame(MODE.ADVENTURE);
  const saved = storage.loadGame(MODE.ADVENTURE);
  const savedHere = saved?.level?.levelNumber === n;
  if (fresh || !savedHere || !tryRestore(MODE.ADVENTURE)) engine.startLevel(getLevel(n));
  progress.current = n;
  storage.setAdventureProgress(progress);
  enterGame();
}

function playDaily({ fresh = false } = {}) {
  const key = dateKey();
  persist();
  if (fresh) storage.clearGame(MODE.DAILY);
  if (fresh || !tryRestore(MODE.DAILY, (p) => p.daily?.key === key)) {
    engine.startDaily(getDaily(key));
    engine.meta.charges = { ...P.DAILY_CHARGES };
  }
  enterGame();
}

function hudInfo() {
  if (engine.mode === MODE.ADVENTURE) {
    return { label: 'Level', value: engine.level.levelNumber, title: engine.level.title };
  }
  if (engine.mode === MODE.DAILY) {
    const d = parseKey(engine.daily.key);
    return { label: d.toLocaleString('en', { month: 'short' }), value: d.getDate(), title: engine.level.title };
  }
  return {};
}

function enterGame() {
  clearEndTimers();
  sessionActive = true;
  phase = 'playing';
  tool = null;
  bestAtGameStart = best;
  menuTab = engine.mode;
  storage.setLastMode(engine.mode);

  closeOverlay(els.menu);
  closeOverlay(els.result);
  closeOverlay(els.confirm);
  closeOverlay(els.themes);

  renderer.reset();
  renderer.setMode(engine.mode, hudInfo());
  if (engine.hasObjectives) renderer.buildObjectives(engine.objectives);
  renderer.layout();
  renderer.invalidateTray();
  syncHud(true);
  syncTray(true);
  syncToolbar();
  if (engine.gameOver) {
    if (engine.status === 'lost' && rescueAvailable()) enterRescue();
    else beginEnd();
  }
  persist();
}

/* ================= Moves ================= */

function handleDrop(index, row, col) {
  if (phase !== 'playing') return false;
  const res = engine.place(index, row, col);
  if (!res.ok) return false;

  if (engine.meta.turnable) {
    const uids = new Set(engine.tray.filter(Boolean).map((p) => p.uid));
    engine.meta.turnable = engine.meta.turnable.filter((u) => uids.has(u));
  }

  renderer.onPlaced(res);
  GameAudio.onPlace(res);
  Haptics.pulse(res.lines > 0 ? CONFIG.HAPTICS.CLEAR : CONFIG.HAPTICS.SNAP);
  if (res.lines > 0) {
    GameAudio.onClear(res);
    if (res.comboCount >= 2) GameAudio.onCombo(res.comboCount);
  }
  if (res.iceHits.length) GameAudio.onObstacleHit('ice');
  if (res.cratesSmashed.length) setTimeout(() => GameAudio.onObstacleHit('crate'), res.iceHits.length ? 70 : 0);
  if (res.gemsCollected.length) {
    renderer.flyGems(res.gemsCollected, (i) => GameAudio.onGemCollect(i));
  }

  afterScoreChange(res);
  syncHud();
  syncTray(true);
  handleStatus(res);
  persist();
  return true;
}

function afterScoreChange(res) {
  if (engine.mode === MODE.CLASSIC && engine.score > best) {
    best = engine.score;
    storage.setBest(best);
  }
  checkClassicStars(res);
}

/** React to the engine's status after a move or a power-up. */
function handleStatus(res) {
  if (engine.status === 'won') {
    setTool(null);
    renderer.showRescue(false);
    beginEnd(res);
  } else if (engine.status === 'lost') {
    if (rescueAvailable()) {
      if (phase !== 'rescue') enterRescue();
    } else {
      setTool(null);
      renderer.showRescue(false);
      if (phase === 'rescue') phase = 'playing';
      beginEnd(res);
    }
  } else if (phase === 'rescue') {
    phase = 'playing';
    renderer.showRescue(false);
    renderer.toast('Back in play!');
  }
  syncToolbar();
}

/* ================= Power-ups ================= */

function canAfford(name) {
  return !engine.isDaily && stars >= P.COST[name];
}

function hasOrCanGet(name) {
  return charges()[name] > 0 || canAfford(name);
}

/** Which power-ups could save a board that's out of space (empty set if none). */
function rescueTools() {
  const out = new Set();
  if (engine.status !== 'lost' || engine.lostReason !== 'space') return out;
  if (hasOrCanGet('hammer')) out.add('hammer');
  if (hasOrCanGet('reroll')) out.add('reroll');
  const turnable = new Set(engine.meta.turnable || []);
  const paidTurn = engine.tray.some((p) => p && turnable.has(p.uid));
  if ((hasOrCanGet('rotate') || paidTurn) && engine.rotationWouldHelp()) out.add('rotate');
  return out;
}

const rescueAvailable = () => rescueTools().size > 0;

function enterRescue() {
  phase = 'rescue';
  setTool(null);
  renderer.showRescue(true);
  GameAudio.onObstacleHit('ice');
  syncToolbar();
}

function giveUp() {
  if (phase !== 'rescue') return;
  setTool(null);
  renderer.showRescue(false);
  phase = 'playing';
  storage.clearGame(engine.mode);
  beginEnd(null);
}
els.btnGiveUp.addEventListener('click', giveUp);

const TOOL_HINTS = {
  rotate: 'Tap a piece to turn it',
  hammer: 'Tap the board to smash a 3×3 area',
};

function setTool(name) {
  if (tool === name) return;
  tool = name;
  if (!name) renderer.setReticle(null);
  syncToolbar();
}

function spendCharge(name) {
  const c = charges();
  c[name] = Math.max(0, c[name] - 1);
  if (!engine.isDaily) storage.setPowerUps(inventory);
}

function buyCharge(name) {
  spendStars(P.COST[name]);
  inventory[name] = Math.min(P.MAX, inventory[name] + 1);
  storage.setPowerUps(inventory);
  syncToolbar();
}

function onToolButton(name) {
  if (!toolsUsable()) return;
  if (tool === name) {
    setTool(null);
    return;
  }
  const label = P.NAMES[name];
  if (charges()[name] <= 0) {
    if (engine.isDaily) {
      renderer.toast(`No ${label} left in today's challenge`);
      return;
    }
    if (!canAfford(name)) {
      renderer.toast(`${label} costs ${P.COST[name]} ★ — you have ${stars} ★`);
      return;
    }
    askConfirm(`Buy a ${label}?`, `Spend ${P.COST[name]} ★ for one ${label} charge. You have ${stars} ★.`, `Buy · ${P.COST[name]} ★`, () => {
      buyCharge(name);
      activateTool(name);
    });
    return;
  }
  activateTool(name);
}

function activateTool(name) {
  if (name === 'reroll') {
    doReroll();
    return;
  }
  setTool(name);
  renderer.toast(TOOL_HINTS[name], 1600);
}

/**
 * Rotate tray piece `index`. One charge unlocks turning for that piece until
 * it's placed, so lining it up never costs more than one charge.
 * @returns the rotated piece, or null
 */
function doRotate(index, { dragging = false } = {}) {
  if (!toolsUsable()) return null;
  const piece = engine.tray[index];
  if (!piece) return null;
  if (!engine.canRotate(index)) {
    if (!dragging) renderer.nudgeSlot(index);
    renderer.toast('That piece looks the same turned', 1400);
    return null;
  }
  const turnable = engine.meta.turnable || (engine.meta.turnable = []);
  if (!turnable.includes(piece.uid)) {
    if (charges().rotate <= 0) {
      if (!dragging) renderer.nudgeSlot(index);
      if (engine.isDaily) renderer.toast("No Rotate left in today's challenge");
      else if (canAfford('rotate')) renderer.toast('Out of Rotate — tap the Rotate button to buy one');
      else renderer.toast(`Rotate costs ${P.COST.rotate} ★ — you have ${stars} ★`);
      return null;
    }
    spendCharge('rotate');
    turnable.push(piece.uid);
  }
  const res = engine.rotatePiece(index);
  if (!res.ok) return null;
  GameAudio.onRotate();
  Haptics.pulse(CONFIG.HAPTICS.ROTATE);
  if (!dragging) renderer.animateRotate(index);
  syncTray(false);
  handleStatus(res);
  persist();
  return res.piece;
}

function doHammer(row, col) {
  if (!toolsUsable() || tool !== 'hammer') return;
  if (charges().hammer <= 0) {
    setTool(null);
    return;
  }
  const res = engine.smash(row, col);
  if (!res.ok) {
    renderer.toast('Nothing to smash there — aim at blocks', 1500);
    return;
  }
  spendCharge('hammer');
  setTool(null);
  renderer.onSmash(res);
  GameAudio.onHammerSmash();
  Haptics.pulse(CONFIG.HAPTICS.HAMMER);
  if (res.cratesSmashed.length) setTimeout(() => GameAudio.onObstacleHit('crate'), 90);
  if (res.iceHits.length) setTimeout(() => GameAudio.onObstacleHit('ice'), 40);
  if (res.gemsCollected.length) renderer.flyGems(res.gemsCollected, (i) => GameAudio.onGemCollect(i));
  afterScoreChange(null);
  syncHud();
  syncTray(false);
  handleStatus(res);
  persist();
}

function doReroll() {
  if (!toolsUsable() || charges().reroll <= 0) return;
  const res = engine.reroll();
  if (!res.ok) return;
  spendCharge('reroll');
  setTool(null);
  engine.meta.turnable = [];
  GameAudio.onReroll();
  Haptics.pulse(CONFIG.HAPTICS.REROLL);
  syncTray(true);
  handleStatus(res);
  persist();
}

for (const [name, btn] of Object.entries(els.tools)) {
  btn.addEventListener('click', () => onToolButton(name));
}

/* ================= End of game / level / daily ================= */

function beginEnd(res) {
  phase = 'ending';
  setTool(null);
  const A = CONFIG.ANIM;
  const gems = res?.gemsCollected?.length || 0;
  const settle = A.CLEAR_DURATION_MS + 250 + (gems ? A.GEM_FLIGHT_MS + gems * A.GEM_FLIGHT_STAGGER_MS : 0);
  lastReward = null;

  if (engine.status === 'won' && engine.mode === MODE.ADVENTURE) {
    // Record progress immediately so closing the app now can't lose it.
    const n = engine.level.levelNumber;
    const first = !(n in progress.best) && n >= progress.unlocked;
    progress.unlocked = Math.max(progress.unlocked, n + 1);
    progress.current = n + 1;
    progress.best[n] = Math.max(progress.best[n] || 0, engine.score);
    storage.setAdventureProgress(progress);
    storage.clearGame(MODE.ADVENTURE);
    const earned = first ? CONFIG.STARS.LEVEL_FIRST_CLEAR : CONFIG.STARS.LEVEL_REPLAY;
    lastReward = { stars: earned, first };
    stars += earned;
    storage.setStars(stars);

    endTimers.push(setTimeout(() => {
      renderer.celebrateWin();
      GameAudio.onLevelWin({ level: n, score: engine.score });
      endTimers.push(setTimeout(showLevelWin, A.LEVEL_WIN_OVERLAY_DELAY_MS));
    }, settle));
    return;
  }

  if (engine.status === 'won' && engine.mode === MODE.DAILY) {
    const key = engine.daily.key;
    const completed = new Set(dailyHistory.completed);
    const first = !completed.has(key);
    completed.add(key);
    dailyHistory.completed = [...completed].sort();
    dailyHistory.best[key] = Math.max(dailyHistory.best[key] || 0, engine.score);
    const streak = computeStreak(completed, dateKey());
    dailyHistory.bestStreak = Math.max(dailyHistory.bestStreak, streak);
    storage.setDailyHistory(dailyHistory);
    storage.clearGame(MODE.DAILY);
    const S = CONFIG.STARS;
    const earned = first ? S.DAILY_BASE + Math.min(S.DAILY_STREAK_BONUS_MAX, Math.max(0, streak - 1)) : 0;
    lastReward = { stars: earned, first, streak };
    stars += earned;
    storage.setStars(stars);

    endTimers.push(setTimeout(() => {
      renderer.celebrateWin();
      GameAudio.onLevelWin({ daily: key, score: engine.score });
      Haptics.pulse(CONFIG.HAPTICS.DAILY);
      endTimers.push(setTimeout(showDailyWin, A.LEVEL_WIN_OVERLAY_DELAY_MS));
    }, settle));
    return;
  }

  storage.clearGame(engine.mode);
  endTimers.push(setTimeout(() => {
    renderer.playGameOver();
    GameAudio.onGameOver({ score: engine.score, mode: engine.mode });
    const show = engine.mode === MODE.CLASSIC ? showClassicOver : engine.mode === MODE.DAILY ? showDailyFail : showLevelFail;
    endTimers.push(setTimeout(show, A.GAME_OVER_OVERLAY_DELAY_MS));
  }, settle));
}

function showResult({ kicker = '', title, badge = '', stats = [], primary, secondary }) {
  phase = 'result';
  els.resultKicker.textContent = kicker;
  els.resultKicker.hidden = !kicker;
  els.resultTitle.textContent = title;
  els.resultBadge.textContent = badge;
  els.resultBadge.hidden = !badge;
  els.resultStats.innerHTML = '';
  for (const s of stats) {
    const row = document.createElement('div');
    row.className = `stat${s.cls ? ` ${s.cls}` : ''}`;
    row.innerHTML = `<span class="stat-label"></span><span class="stat-value${s.big ? ' big' : ''}"></span>`;
    row.firstChild.textContent = s.label;
    row.lastChild.textContent = s.value;
    els.resultStats.appendChild(row);
  }
  els.resultPrimary.textContent = primary.label;
  els.resultPrimary.onclick = primary.action;
  els.resultSecondary.textContent = secondary.label;
  els.resultSecondary.onclick = secondary.action;
  openOverlay(els.result);
  syncToolbar();
  setTimeout(() => els.resultPrimary.focus({ preventScroll: true }), 60);
}

const starStat = (n) => ({ label: 'Stars earned', value: `+${n} ★`, cls: 'stat-stars' });

function showClassicOver() {
  const isNewBest = engine.score > 0 && engine.score > bestAtGameStart;
  const earned = engine.meta.milestone || 0;
  const stats = [
    { label: 'Score', value: fmt(engine.score), big: true },
    { label: 'Best', value: fmt(best) },
  ];
  if (earned) stats.push({ label: 'Milestones', value: `${earned} × ★` });
  showResult({
    title: 'No Moves Left',
    badge: isNewBest ? 'New Best!' : '',
    stats,
    primary: { label: 'Play Again', action: () => playClassic({ fresh: true }) },
    secondary: { label: 'Menu', action: () => openMenu('classic') },
  });
}

function showLevelWin() {
  const n = engine.level.levelNumber;
  const stats = [{ label: 'Score', value: fmt(engine.score), big: true }];
  if (engine.gemsCollected) stats.push({ label: 'Gems', value: String(engine.gemsCollected) });
  if (engine.moveLimit) stats.push({ label: 'Moves to spare', value: String(engine.movesLeft) });
  if (lastReward) stats.push(starStat(lastReward.stars));
  showResult({
    kicker: `Level ${n} · ${engine.level.title}`,
    title: 'Level Complete!',
    stats,
    primary: { label: 'Next Level', action: () => playLevel(n + 1, { fresh: true }) },
    secondary: { label: 'Menu', action: () => openMenu('adventure') },
  });
  if (lastReward) renderer.starsEarned(lastReward.stars);
  if (lastReward) GameAudio.onStars(lastReward.stars);
}

function objectiveStats() {
  return engine.objectives.map((o) =>
    o.type === OBJECTIVE.GEMS
      ? { label: 'Gems', value: `${Math.min(o.progress, o.target)} / ${o.target}` }
      : { label: 'Score', value: `${fmt(Math.min(o.progress, o.target))} / ${fmt(o.target)}` }
  );
}

function showLevelFail() {
  const n = engine.level.levelNumber;
  showResult({
    kicker: `Level ${n} · ${engine.level.title}`,
    title: engine.lostReason === 'moves' ? 'Out of Moves' : 'No Space Left',
    stats: objectiveStats(),
    primary: { label: 'Try Again', action: () => playLevel(n, { fresh: true }) },
    secondary: { label: 'Menu', action: () => openMenu('adventure') },
  });
}

function showDailyWin() {
  const r = lastReward || { stars: 0, first: false, streak: computeStreak(dailyHistory.completed) };
  const stats = [{ label: 'Score', value: fmt(engine.score), big: true }];
  if (r.first) stats.push(starStat(r.stars));
  else stats.push({ label: "Today's best", value: fmt(dailyHistory.best[engine.daily.key] || engine.score) });
  stats.push({ label: 'Streak', value: `${r.streak} day${r.streak === 1 ? '' : 's'}` });
  showResult({
    kicker: `Daily · ${prettyDate(engine.daily.key)}`,
    title: 'Challenge Complete!',
    badge: r.first && r.streak >= 2 ? `${r.streak}-day streak!` : '',
    stats,
    primary: { label: 'Done', action: () => openMenu('daily') },
    secondary: { label: 'Play Again', action: () => playDaily({ fresh: true }) },
  });
  if (r.first && r.stars) renderer.starsEarned(r.stars);
}

function showDailyFail() {
  showResult({
    kicker: `Daily · ${prettyDate(engine.daily.key)}`,
    title: engine.lostReason === 'moves' ? 'Out of Moves' : 'No Space Left',
    stats: objectiveStats(),
    primary: { label: 'Try Again', action: () => playDaily({ fresh: true }) },
    secondary: { label: 'Menu', action: () => openMenu('daily') },
  });
}

/* ================= Overlays ================= */

function openOverlay(el) {
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('show'));
}

function closeOverlay(el) {
  if (el.hidden) return;
  el.classList.remove('show');
  setTimeout(() => {
    if (!el.classList.contains('show')) el.hidden = true;
  }, 300);
}

let confirmAction = null;
function askConfirm(title, text, yesLabel, action) {
  els.confirmTitle.textContent = title;
  els.confirmText.textContent = text;
  els.btnConfirmYes.textContent = yesLabel;
  confirmAction = action;
  openOverlay(els.confirm);
}
els.btnConfirmYes.addEventListener('click', () => {
  const fn = confirmAction;
  confirmAction = null;
  closeOverlay(els.confirm);
  fn?.();
});
els.btnConfirmNo.addEventListener('click', () => closeOverlay(els.confirm));
els.confirm.addEventListener('click', (e) => {
  if (e.target === els.confirm) closeOverlay(els.confirm);
});

/* ================= Menu ================= */

let pausedFrom = 'playing';

function canResume() {
  if (!sessionActive || !['playing', 'rescue', 'menu'].includes(phase)) return false;
  return !engine.gameOver || phase === 'rescue' || (phase === 'menu' && pausedFrom === 'rescue');
}

function openMenu(tab = menuTab) {
  if (phase === 'ending') return;
  setTool(null);
  persist();
  clearEndTimers();
  if (phase !== 'menu') pausedFrom = phase === 'rescue' ? 'rescue' : 'playing';
  phase = 'menu';
  menuTab = tab;
  closeOverlay(els.result);
  renderMenu();
  openOverlay(els.menu);
}

function closeMenu() {
  if (!canResume()) return;
  closeOverlay(els.menu);
  phase = pausedFrom;
  syncToolbar();
}

function renderMenu() {
  els.tabs.forEach((b) => {
    const on = b.dataset.tab === menuTab;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
  els.panels.forEach((p) => (p.hidden = p.dataset.panel !== menuTab));
  els.menu.querySelector('.segmented').dataset.active = menuTab;
  els.menuClose.hidden = !canResume();
  els.menuStars.textContent = fmt(stars);

  // Classic
  els.menuBest.textContent = fmt(best);
  const classicSaved = storage.hasGame(MODE.CLASSIC);
  els.btnClassicContinue.hidden = !classicSaved;
  els.btnClassicNew.classList.toggle('primary', !classicSaved);
  els.btnClassicNew.classList.toggle('secondary', classicSaved);

  renderAdventurePanel();
  renderDailyPanel();
}

function renderAdventurePanel() {
  const cur = Math.min(progress.current, progress.unlocked);
  const def = getLevelDef(cur);
  const saved = storage.loadGame(MODE.ADVENTURE);
  const savedHere = !!(saved && saved.level && saved.level.levelNumber === cur);
  els.advSummary.innerHTML = '';
  const num = document.createElement('b');
  num.textContent = `Level ${cur}`;
  const title = document.createElement('span');
  title.textContent = def.title;
  els.advSummary.append(num, title);
  els.btnAdvPlay.textContent = savedHere ? `Continue Level ${cur}` : `Play Level ${cur}`;
  els.btnAdvPlay.dataset.level = cur;
  els.btnAdvRestart.hidden = !savedHere;

  const A = CONFIG.ADVENTURE;
  const total = Math.max(A.LEVEL_GRID_MIN, progress.unlocked + A.LEVEL_GRID_LOOKAHEAD);
  els.levelGrid.innerHTML = '';
  for (let n = 1; n <= total; n++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lvl';
    b.dataset.level = n;
    const locked = n > progress.unlocked;
    if (locked) {
      b.classList.add('locked');
      b.disabled = true;
      b.setAttribute('aria-label', `Level ${n}, locked`);
    } else if (n < progress.unlocked) {
      b.classList.add('done');
      b.setAttribute('aria-label', `Level ${n}, completed`);
    } else {
      b.setAttribute('aria-label', `Level ${n}`);
    }
    if (n === cur) b.classList.add('current');
    b.textContent = n;
    els.levelGrid.appendChild(b);
  }
  if (menuTab === 'adventure') {
    requestAnimationFrame(() => {
      const curBtn = els.levelGrid.querySelector('.current');
      if (curBtn) els.levelGrid.scrollTop = curBtn.offsetTop - els.levelGrid.clientHeight / 2;
    });
  }
}

function renderDailyPanel() {
  const today = dateKey();
  const def = getDailyDef(today);
  const completed = new Set(dailyHistory.completed);
  const doneToday = completed.has(today);
  const streak = computeStreak(completed, today);
  const saved = storage.loadGame(MODE.DAILY);
  const savedToday = !!(saved && saved.daily && saved.daily.key === today);

  els.dailyDate.textContent = prettyDate(today);
  els.dailyTitle.textContent = def.title;
  els.dailyGoals.innerHTML = '';
  for (const o of def.objectives) {
    const chip = document.createElement('span');
    chip.className = `goal goal-${o.type}`;
    chip.textContent = o.type === OBJECTIVE.GEMS ? `Collect ${o.target} gems` : `Score ${fmt(o.target)}`;
    els.dailyGoals.appendChild(chip);
  }

  els.dailyStreak.textContent = streak;
  els.dailyBestStreak.textContent = Math.max(dailyHistory.bestStreak, streak);

  const cal = monthCalendar(completed, today);
  els.dailyMonth.textContent = cal.label;
  els.dailyMonthCount.textContent = `${cal.cells.filter((c) => c && c.done).length} done`;
  els.dailyCal.innerHTML = '';
  for (const d of WEEKDAY_INITIALS) {
    const h = document.createElement('span');
    h.className = 'cal-head';
    h.textContent = d;
    els.dailyCal.appendChild(h);
  }
  for (const c of cal.cells) {
    const cell = document.createElement('span');
    if (!c) {
      cell.className = 'cal-pad';
    } else {
      cell.className = `cal-day${c.done ? ' done' : ''}${c.today ? ' today' : ''}${c.future ? ' future' : ''}`;
      cell.textContent = c.done ? '' : c.day;
      cell.setAttribute('aria-label', `${c.key}${c.done ? ', completed' : ''}`);
    }
    els.dailyCal.appendChild(cell);
  }

  const S = CONFIG.STARS;
  const nextStreak = doneToday ? streak : streak + 1;
  const reward = S.DAILY_BASE + Math.min(S.DAILY_STREAK_BONUS_MAX, Math.max(0, nextStreak - 1));
  els.dailyReward.innerHTML = '';
  if (doneToday) {
    els.dailyReward.classList.add('done');
    els.dailyReward.textContent = `Completed today · best ${fmt(dailyHistory.best[today] || 0)} — new challenge tomorrow`;
  } else {
    els.dailyReward.classList.remove('done');
    els.dailyReward.textContent = `Reward: ${reward} ★${nextStreak > 1 ? ` (incl. +${reward - S.DAILY_BASE} streak bonus)` : ''}`;
  }

  els.btnDailyPlay.textContent = savedToday ? 'Continue Challenge' : doneToday ? 'Play Again' : "Play Today's Challenge";
  els.btnDailyPlay.classList.toggle('primary', !doneToday || savedToday);
  els.btnDailyPlay.classList.toggle('secondary', doneToday && !savedToday);
  els.btnDailyPlay.classList.toggle('wide', doneToday && !savedToday);
  els.btnDailyRestart.hidden = !savedToday;
}

els.tabs.forEach((b) =>
  b.addEventListener('click', () => {
    menuTab = b.dataset.tab;
    renderMenu();
  })
);
els.menuClose.addEventListener('click', closeMenu);
els.btnMenu.addEventListener('click', () => openMenu(engine.mode));
els.btnClassicContinue.addEventListener('click', () => playClassic());
els.btnClassicNew.addEventListener('click', () => {
  if (storage.hasGame(MODE.CLASSIC)) {
    askConfirm('New Game?', 'Your current Classic run will be lost.', 'New Game', () => playClassic({ fresh: true }));
  } else {
    playClassic({ fresh: true });
  }
});
els.btnAdvPlay.addEventListener('click', () => playLevel(Number(els.btnAdvPlay.dataset.level)));
els.btnAdvRestart.addEventListener('click', () => {
  const n = Number(els.btnAdvPlay.dataset.level);
  askConfirm('Restart Level?', `Level ${n} will start over from the beginning.`, 'Restart', () => playLevel(n, { fresh: true }));
});
els.levelGrid.addEventListener('click', (e) => {
  const b = e.target.closest('.lvl');
  if (!b || b.disabled) return;
  const n = Number(b.dataset.level);
  progress.current = n;
  storage.setAdventureProgress(progress);
  playLevel(n);
});
els.btnDailyPlay.addEventListener('click', () => playDaily());
els.btnDailyRestart.addEventListener('click', () => {
  askConfirm('Restart Challenge?', "Today's board, pieces and power-ups start over.", 'Restart', () => playDaily({ fresh: true }));
});

/* ================= Input ================= */

const input = new InputController({
  trayEl: els.tray,
  boardEl: els.boardWrap,
  renderer,
  engine,
  canInteract: () =>
    (phase === 'playing' || phase === 'rescue') && els.confirm.hidden && els.menu.hidden && els.themes.hidden,
  canUseTools: toolsUsable,
  getTool: () => tool,
  onPickup: (index, piece) => {
    if (tool) setTool(null);
    GameAudio.onPickup(piece);
  },
  onDrop: handleDrop,
  onRotate: doRotate,
  onHammer: doHammer,
});

// Registered after the InputController so it can cancel a drag/aim first.
window.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Escape') {
    if (!els.confirm.hidden) closeOverlay(els.confirm);
    else if (!els.themes.hidden) closeThemes();
    else if (tool) setTool(null);
    else if (phase === 'menu') closeMenu();
    else if (phase === 'playing' || phase === 'rescue') openMenu(engine.mode);
    return;
  }
  const k = e.key.toLowerCase();
  if (k === 'm') els.btnMute.click();
  if (e.repeat || !toolsUsable()) return;
  if (k === P.KEYS.rotate.toLowerCase()) onToolButton('rotate');
  else if (k === P.KEYS.hammer.toLowerCase()) onToolButton('hammer');
  else if (k === P.KEYS.reroll.toLowerCase()) onToolButton('reroll');
});

/* ================= Viewport & iOS hardening ================= */

let resizeRaf = 0;
function onResize() {
  cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(() => {
    if (input.active) return;
    renderer.layout();
    renderer.invalidateTray();
    if (sessionActive) syncTray(false);
  });
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', onResize);
window.visualViewport?.addEventListener('resize', onResize);

document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());
document.addEventListener(
  'touchmove',
  (e) => {
    if (e.touches.length > 1 || !e.target.closest('.scrollable')) e.preventDefault();
  },
  { passive: false }
);
document.addEventListener('contextmenu', (e) => {
  if (e.target.closest('#app')) e.preventDefault();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && ['playing', 'rescue', 'menu'].includes(phase)) persist();
  // A new day may have started while the app was in the background.
  if (document.visibilityState === 'visible' && phase === 'menu') renderMenu();
});

/* ================= Boot ================= */

applyTheme(themeState.active);
renderer.setMode(MODE.CLASSIC, {});
syncHud(true);
syncToolbar();
renderer.renderTray([null, null, null], [false, false, false], { animate: false });
requestAnimationFrame(onResize);
openMenu(menuTab);

window.__PRISM_GRID_BOOTED = true;
document.documentElement.classList.add('booted');

/* ================= PWA ================= */

if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.info('Service worker not registered:', err.message);
    });
  });
}

// Handy for debugging from the console.
window.prismGrid = {
  engine, renderer, input, storage, CONFIG,
  playLevel, playClassic, playDaily, openMenu, openThemes, applyTheme,
  get progress() { return progress; },
  get stars() { return stars; },
  set stars(n) { stars = Math.max(0, n | 0); storage.setStars(stars); syncToolbar(); },
  get inventory() { return inventory; },
  get phase() { return phase; },
};
