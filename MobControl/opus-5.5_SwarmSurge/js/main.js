// Swarm Surge: bootstrap, mode switching, fixed-timestep loop, HUD/overlays
// and PWA registration.

import { CONFIG, WORLD, TEAM, CHAMPION, BARRAGE, UPGRADES, BRICKS, UNIT_TYPES } from './config.js';
import { createWorld, resetWorld, Gate } from './entities.js';
import { Physics } from './physics.js';
import { Renderer, PC, applyTheme } from './renderer.js';
import { Shop, BRICK_SVG } from './shop.js';
import { Input } from './input.js';
import { audio } from './audio.js';
import { storage } from './storage.js';
import { getStage, WaveDirector, EndlessDirector, endlessScore, buildObstacles, STARTER_STAGE_COUNT } from './levels.js';

const $ = (id) => document.getElementById(id);
const DEBUG = new URLSearchParams(location.search).has('debug');

/** Short haptic tap where supported (Android / Chrome; iOS Safari ignores it). */
function vibrate(pattern = 15) {
  // Browsers only allow vibration after the player has interacted with the page.
  const active = navigator.userActivation ? navigator.userActivation.hasBeenActive : true;
  try { if (active && navigator.vibrate) navigator.vibrate(pattern); } catch { /* unsupported */ }
}

class Game {
  constructor() {
    this.canvas = $('game');
    this.renderer = new Renderer(this.canvas);
    this.world = createWorld();
    this.physics = new Physics(this.world);
    this.input = new Input(this.canvas);

    this.state = 'menu';         // menu | playing | paused | won | lost
    this.mode = 'levels';        // levels | endless
    this.stageNo = storage.get('stage');
    this.menuStage = this.stageNo;
    this.stage = null;
    this.director = null;
    this.outro = 0;
    this.acc = 0;
    this.last = 0;
    this.hudCache = {};
    this.gateFloatT = new Float32Array(CONFIG.MAX_GATES);
    this.baseFloatT = 0;
    this.toastTimer = 0;
    this.fps = { frames: 0, t: 0, value: 0 };
    this.uiChampion = false;     // Champion / Barrage requested from the HUD buttons
    this.uiUlt = false;
    this.toldChampion = false;   // one-time "how to launch" hints
    this.toldUlt = false;
    this.flyers = [];            // brick icons flying to the counter (screen space)
    this.brickShown = 0;         // live counter value during the Victory Surge
    this.surgeTimer = 0;
    this.surgeSwept = false;
    this.lastVibe = 0;
    this.shopReturn = 'menu';

    applyTheme(storage.get('activeTheme'));
    this.shop = new Shop({
      onClose: () => this.showOverlay(this.shopReturn),
      onUpgrade: () => { this.applyUpgrades(); this.refreshBrickLabels(); },
      onTheme: (id) => { applyTheme(id); this.renderer.rebuild(); },
    });

    this.wireHooks();
    this.wireUi();
    this.input.attach();
    this.input.onFirstGesture = () => audio.unlock();
    this.input.onPause = () => this.togglePause();

    const onResize = () => this.renderer.resize();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', () => setTimeout(onResize, 120));
    if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.state === 'playing') this.pause();
        audio.suspend();
      } else {
        audio.resume();
      }
    });

    this.renderer.resize();
    this.loadStage(this.menuStage);   // the menu shows the next stage behind it
    this.showMenu();
    requestAnimationFrame((t) => this.frame(t));
  }

  // --------------------------------------------------------------- Hooks ----

  wireHooks() {
    const w = this.world;
    const h = this.physics.hooks;

    h.onGatePass = (gate, unit, made) => {
      if (made <= 0) return;
      w.stats.spawned += made;
      this.addCharge(Math.min(made, 3) * CONFIG.CHARGE_PER_GATE_CLONE);
      const champ = unit.type === 'champion';
      w.particles.emit(unit.x, gate.y, champ ? PC.GOLD : PC.GATE, champ ? 14 : 2, champ ? 90 : 50, 70, 0.45, champ ? 3 : 2);
      if (champ) {
        w.floaters.spawn(unit.x, gate.y - 6, made > 1 ? `CHAMPION \u00d7${made + 1}` : 'CHAMPION +1', '#ffd25a', 17, 0.9);
      } else if (w.time - this.gateFloatT[gate.index] > 0.3) {
        this.gateFloatT[gate.index] = w.time;
        w.floaters.spawn(unit.x, gate.y - 6, gate.label, '#ffffff', 15, 0.6);
      }
      audio.onGateMultiply(gate, made);
    };

    h.onGateShrink = (gate, unit, removed) => {
      w.particles.emit(unit.x, gate.y, PC.RED, unit.type === 'champion' ? 10 : 4, 60, 60, 0.4, 2.2);
      if (unit.type === 'champion') w.floaters.spawn(unit.x, gate.y, `-${removed}`, '#ff6a7f', 16, 0.8);
      else if (w.time - this.gateFloatT[gate.index] > 0.3) {
        this.gateFloatT[gate.index] = w.time;
        w.floaters.spawn(unit.x, gate.y - 6, gate.label, '#ff6a7f', 15, 0.6);
      }
      audio.onGateShrink();
    };

    h.onClash = (x, y, player, enemy) => {
      if (player.type === 'champion') {
        // Champions plough through: enemies go flying.
        w.particles.emit(x, y, PC.ENEMY, 7, 170, 200, 0.6, 3);
        w.particles.emit(x, y, PC.SPARK, 2, 120, 160, 0.3, 2);
      } else {
        w.particles.emit(x, y, PC.PLAYER, 3, 70, 90, 0.4, 2.4);
        w.particles.emit(x, y, PC.ENEMY, 3, 70, 90, 0.4, 2.4);
      }
      audio.onClash();
    };

    h.onKill = (u, cause) => {
      if (u.team === TEAM.ENEMY) {
        w.stats.defeated++;
        // Bigger enemies are worth more charge, and the largest ones get a callout.
        const worth = Math.sqrt(u.maxHp);
        this.addCharge(CONFIG.CHARGE_PER_KILL * worth);
        this.addUlt(CONFIG.ULT_PER_KILL * worth);
        if (u.maxHp >= 8) {
          w.particles.emit(u.x, u.y, PC.ENEMY_LIGHT, u.maxHp >= 20 ? 30 : 18, 110, 140, 0.6, 3.2);
          w.floaters.spawn(u.x, u.y, u.maxHp >= 20 ? 'GIANT DOWN!' : 'SMASH!', '#ffd25a', u.maxHp >= 20 ? 20 : 17, 0.9);
        }
      } else {
        w.stats.lost++;
        if (u.type === 'champion') {
          w.particles.emit(u.x, u.y, PC.GOLD, 26, 140, 180, 0.8, 3.4);
          w.floaters.spawn(u.x, u.y, 'Champion down', '#ffd25a', 14, 1);
        }
      }
      if (cause === 'blade') w.particles.emit(u.x, u.y, PC.SPARK, 6, 130, 120, 0.3, 2);
    };

    h.onBaseHit = (u, dmg) => {
      if (this.state === 'won') { this.collectBrick(u); return; }
      w.base.damage(dmg);
      w.stats.baseHits += dmg;
      this.addCharge(CONFIG.CHARGE_PER_BASE_HIT);
      this.addUlt(CONFIG.ULT_PER_BASE_HIT * Math.min(dmg, 5));
      const champ = u.type === 'champion';
      w.particles.emit(u.x, w.base.frontY, champ ? PC.GOLD : PC.PLAYER, champ ? 30 : 3, champ ? 160 : 60, 120, 0.6, champ ? 3.4 : 2.6);
      w.particles.emit(u.x, w.base.frontY, PC.WHITE, champ ? 8 : 1, 40, 140, 0.4, 2);
      if (champ) {
        w.floaters.spawn(u.x, w.base.frontY, `-${dmg}`, '#ffd25a', 26, 1.1);
        w.rings.spawn(u.x, w.base.frontY + 4, 40, '#ffd25a', 0.45);
        w.shake = Math.max(w.shake, 0.45);
      } else if (w.time - this.baseFloatT > 0.12) {
        this.baseFloatT = w.time;
        w.floaters.spawn(w.base.x + (Math.random() - 0.5) * w.base.w * 0.7, w.base.frontY, `-${dmg}`, '#ffe36e', 16, 0.7);
      }
      audio.onBaseHit(champ);
    };

    h.onBreach = (u) => {
      w.particles.emit(u.x, u.y, PC.ENEMY, 14, 120, 160, 0.7, 3);
      if (this.state === 'playing') this.lose();
    };

    h.onBump = (ob) => {
      w.particles.emit(ob.x, ob.y + ob.r, PC.BUMPER, 3, 50, 80, 0.3, 2);
      audio.onBump();
    };

    h.onBlade = (ob, u, killed) => {
      if (!killed) w.particles.emit(u.x, u.y, PC.SPARK, 3, 90, 90, 0.25, 1.8);
      audio.onBlade(ob.lethal);
    };
  }

  addCharge(v) {
    const w = this.world;
    const was = w.charge;
    w.charge = Math.min(100, w.charge + v * (this.chargeMul || 1));
    if (was < 100 && w.charge >= 100 && this.state === 'playing') {
      audio.onChampionReady();
      if (!this.toldChampion) {
        this.toldChampion = true;
        this.toast('<b>Champion ready!</b><br>Release your hold (or press Shift / tap the gold bar) to launch it.', 3);
      }
    }
  }

  addUlt(v) {
    const w = this.world;
    const was = w.ult;
    w.ult = Math.min(100, w.ult + v);
    if (was < 100 && w.ult >= 100 && this.state === 'playing') {
      audio.onUltReady();
      if (!this.toldUlt) {
        this.toldUlt = true;
        this.toast('<b>Rocket Barrage ready!</b><br>Tap the rocket button or press E.', 3);
      }
    }
  }

  // ------------------------------------------------------------ Upgrades ----

  /** Read upgrade levels from storage and apply them to the running game. */
  applyUpgrades() {
    const lv = (id) => storage.level(id);
    const U = UPGRADES;
    this.fireRate = U.fireRate.fireRate(lv('fireRate'));
    this.armorChance = U.mob.armorChance(lv('mob'));
    this.chargeMul = 100 / U.champion.chargeNeeded(lv('champion'));
    this.ultRockets = U.ultimate.rockets(lv('ultimate'));
    this.ultRadius = U.ultimate.radius(lv('ultimate'));
    const pool = this.world.units;
    pool.playerSpeedMul = U.mob.speedMul(lv('mob'));
    pool.championHp = U.champion.hp(lv('champion'));
    this.world.cannon.trim = U.fireRate.trim(lv('fireRate'));
  }

  // -------------------------------------------------------------- Bricks ----

  /** A unit reached the ruins during the Victory Surge: turn it into Bricks. */
  collectBrick(u) {
    const w = this.world;
    const value = u.type === 'champion' ? BRICKS.PER_CHAMPION : BRICKS.PER_UNIT;
    w.stats.bricks += value;
    w.particles.emit(u.x, Math.max(u.y, w.base.frontY), PC.BRICK, value > 1 ? 8 : 2, 70, 140, 0.5, 2.6);
    const x0 = this.renderer.sx(u.x, u.y), y0 = this.renderer.sy(u.y) - 10;
    // Keep the number of flying icons bounded: extra Bricks ride on the newest icon.
    const last = this.flyers[this.flyers.length - 1];
    if (this.flyers.length >= 80 && last) { last.value += value; return; }
    const r = $('brick-counter').getBoundingClientRect();
    this.flyers.push({
      x0, y0, x1: r.left + 22, y1: r.top + r.height / 2,
      t: 0, dur: 0.55 + Math.random() * 0.35, arc: 60 + Math.random() * 90,
      spin: (Math.random() - 0.5) * 8, value,
    });
  }

  updateFlyers(dt) {
    if (!this.flyers.length) return;
    let landed = 0;
    for (const f of this.flyers) {
      f.t += dt / f.dur;
      if (f.t >= 1) { landed += f.value; f.done = true; }
    }
    if (landed) {
      this.flyers = this.flyers.filter((f) => !f.done);
      this.brickShown += landed;
      $('brick-count').textContent = this.brickShown.toLocaleString();
      const c = $('brick-counter');
      c.classList.remove('bump'); void c.offsetWidth; c.classList.add('bump');
      audio.onBrickCollect();
    }
  }

  refreshBrickLabels() {
    const b = storage.get('bricks').toLocaleString();
    for (const el of document.querySelectorAll('[data-bricks]')) el.textContent = b;
  }

  openShop(tab = 'upgrades') {
    this.shopReturn = this.state === 'menu' ? 'menu' : 'result';
    for (const o of ['menu', 'pause', 'result']) $(o).classList.add('hidden');
    this.shop.open(tab);
  }

  // ------------------------------------------------- Champion & Barrage ----

  /** Units leave from the barrel tip and arc down onto the lane ahead of the cannon. */
  launchFromBarrel(u) {
    u.z = CONFIG.MUZZLE_HEIGHT * (u.radius > 7 ? 0.8 : 1);
    u.vz = CONFIG.MUZZLE_LIFT;
    u.vy = -u.speed * CONFIG.LAUNCH_BOOST;
  }

  launchChampion() {
    const w = this.world;
    if (w.charge < 100) return false;
    const c = w.cannon;
    const u = w.units.spawn(TEAM.PLAYER, 'champion', c.x, c.y - CONFIG.MUZZLE_OFFSET - 6);
    if (u) this.launchFromBarrel(u);
    if (!u) {
      w.floaters.spawn(c.x, c.y - 40, `Max ${CHAMPION.MAX_ACTIVE} Champions`, '#ffd25a', 13, 0.9);
      return false;
    }
    w.charge = 0;
    w.stats.champions++;
    w.stats.spawned++;
    c.launch = 1;
    w.particles.emit(c.x, c.y - 30, PC.GOLD, 26, 130, 160, 0.6, 3);
    w.rings.spawn(c.x, c.y - 20, 36, '#ffd25a', 0.4);
    w.floaters.spawn(c.x, c.y - 50, 'CHAMPION!', '#ffd25a', 22, 1.1);
    w.shake = Math.max(w.shake, 0.3);
    audio.onChampionLaunch();
    vibrate(15);
    return true;
  }

  startBarrage() {
    const w = this.world;
    if (w.ult < 100 || w.barrage.active) return false;
    w.ult = 0;
    w.stats.barrages++;
    const [lo, hi] = this.ultRockets;
    const n = lo + Math.floor(Math.random() * (hi - lo + 1));
    const radius = this.ultRadius;
    const targets = [];
    // A few rockets go straight for the base...
    for (let i = 0; i < BARRAGE.BASE_ROCKETS; i++) {
      targets.push({ x: w.base.x + (Math.random() - 0.5) * w.base.w * 0.7, y: w.base.frontY + 4, onBase: true, radius });
    }
    // ...the rest hunt enemy clusters in the upper half of the arena.
    const enemies = w.units.items.filter((u) => u.active && u.team === TEAM.ENEMY && u.y < WORLD.L * 0.55);
    while (targets.length < n) {
      if (enemies.length) {
        const e = enemies[Math.floor(Math.random() * enemies.length)];
        targets.push({ x: e.x + (Math.random() - 0.5) * 16, y: e.y + 20 + Math.random() * 20, radius });
      } else {
        targets.push({ x: 20 + Math.random() * (WORLD.W - 40), y: 140 + Math.random() * (WORLD.L * 0.5 - 140), radius });
      }
    }
    // Shuffle so base hits are mixed into the sequence.
    for (let i = targets.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [targets[i], targets[j]] = [targets[j], targets[i]];
    }
    w.barrage.start(targets);
    audio.onBarrage();
    this.toast('<b>Rocket Barrage!</b>', 1.2);
    return true;
  }

  landRocket(r) {
    const w = this.world;
    const kills = this.physics.explode(r.x, r.y, r.radius);
    w.rings.spawn(r.x, r.y, r.radius * 1.15, '#ffb04a', 0.5);
    w.rings.spawn(r.x, r.y, r.radius * 0.6, '#ffffff', 0.25);
    if (w.time - this.lastVibe > 0.12) { this.lastVibe = w.time; vibrate(15); }
    w.particles.emit(r.x, r.y, PC.FIRE, 22, 150, 200, 0.6, 3.4);
    w.particles.emit(r.x, r.y, PC.SMOKE, 12, 70, 90, 1.0, 5, 6, 60);
    w.particles.emit(r.x, r.y, PC.SPARK, 8, 200, 260, 0.4, 2);
    w.shake = Math.min(1, w.shake + 0.35);
    if (r.onBase && w.base.ruin === 0) {
      w.base.damage(BARRAGE.BASE_DAMAGE);
      w.stats.baseHits += BARRAGE.BASE_DAMAGE;
      w.floaters.spawn(r.x, w.base.frontY, `-${BARRAGE.BASE_DAMAGE}`, '#ffb04a', 24, 1);
    }
    if (kills > 2) w.floaters.spawn(r.x, r.y, `\u00d7${kills}`, '#ffd25a', 16, 0.8);
    audio.onRocketExplosion();
  }

  // ---------------------------------------------------------- Lifecycle ----

  /** Prepare the world for a Campaign stage (without starting play). */
  loadStage(n) {
    this.mode = 'levels';
    this.stageNo = n;
    this.stage = getStage(n);
    resetWorld(this.world, this.stage.baseHP, false);
    this.world.gates = this.stage.gates.map((def, i) => new Gate(i, def));
    this.world.obstacles = buildObstacles(this.stage.obstacles);
    this.director = new WaveDirector(this.stage.waves);
    this.resetCommon();
  }

  loadEndless() {
    this.mode = 'endless';
    this.stage = null;
    this.director = new EndlessDirector();
    resetWorld(this.world, 1, true);
    const first = this.director.initial();
    this.world.gates = first.gates.map((def, i) => new Gate(i, def));
    this.world.obstacles = buildObstacles(first.obstacles);
    this.resetCommon();
  }

  resetCommon() {
    this.physics.breachEnabled = true;
    this.gateFloatT.fill(-10);
    this.baseFloatT = 0;
    this.outro = 0;
    this.acc = 0;
    this.hudCache = {};
    this.uiChampion = this.uiUlt = false;
    this.physics.surge = false;
    this.flyers = [];
    this.surgeTimer = 0;
    this.surgeSwept = false;
    this.applyUpgrades();
    $('brick-counter').classList.add('hidden');
  }

  startStage(n) {
    this.loadStage(n);
    storage.set({ stage: n });
    this.beginPlay();
    const s = this.stage;
    this.toast(s.tip ? `<b>Stage ${n} \u00b7 ${s.name}</b><br>${s.tip}` : `<b>Stage ${n}</b><br>Enemy base: ${s.baseHP} HP`, s.tip ? 4.5 : 2.2);
  }

  startEndless() {
    this.loadEndless();
    this.beginPlay();
    this.toast('<b>Endless Survival</b><br>Hold the line as long as you can. Gates shift every few seconds.', 3.5);
  }

  beginPlay() {
    this.resultShown = false;
    this.state = 'playing';
    this.input.enabled = true;
    this.input.releaseAll();
    this.hideOverlays();
    $('hud').classList.remove('hidden');
    $('hud-bottom').classList.remove('hidden');
    $('hud').dataset.mode = this.mode;
  }

  restart() {
    if (this.mode === 'endless') this.startEndless();
    else this.startStage(this.stageNo);
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.enabled = false;
    this.input.releaseAll();
    $('pause-sub').textContent = this.mode === 'endless' ? 'Endless Survival' : `Stage ${this.stageNo}`;
    this.showOverlay('pause');
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.input.enabled = true;
    this.input.releaseAll();
    this.last = performance.now();
    this.hideOverlays();
  }

  togglePause() {
    if (this.state === 'playing') this.pause();
    else if (this.state === 'paused') this.resume();
  }

  win() {
    this.state = 'won';
    this.input.enabled = false;
    this.physics.breachEnabled = false;
    // Victory Surge: every surviving unit rushes into the ruins and becomes Bricks.
    this.physics.surge = true;
    this.surgeTimer = BRICKS.SURGE_TIME;
    this.surgeSwept = false;
    this.outro = 0.7;            // pause after the last brick lands
    this.brickShown = 0;
    $('brick-count').textContent = '0';
    $('brick-counter').classList.remove('hidden');
    $('hud').classList.add('hidden');
    $('hud-bottom').classList.add('hidden');
    vibrate([15, 40, 15]);
    const w = this.world;
    w.barrage.clear();
    // Every remaining enemy pops.
    for (const u of w.units.items) {
      if (u.active && u.team === TEAM.ENEMY) {
        w.particles.emit(u.x, u.y, PC.ENEMY, 4, 80, 120, 0.5, 2.6);
        w.units.release(u);
      }
    }
    for (let i = 0; i < 6; i++) {
      w.particles.emit(w.base.x + (Math.random() - 0.5) * w.base.w, w.base.frontY - 4, i % 2 ? PC.GOLD : PC.ENEMY, 24, 160, 220, 1.0, 3.4);
    }
    w.floaters.spawn(w.base.x, w.base.frontY + 30, 'CLEARED!', '#ffd25a', 30, 1.4);
    w.shake = 0.6;
    storage.completeStage(this.stageNo);
    audio.onWin();
  }

  lose() {
    this.state = 'lost';
    this.input.enabled = false;
    this.physics.breachEnabled = false;
    this.outro = 1.1;
    this.world.shake = 1;
    $('flash').classList.remove('go');
    void $('flash').offsetWidth;
    $('flash').classList.add('go');
    audio.onLose();
    const st = this.world.stats;
    if (this.mode === 'endless') {
      const secs = this.director.elapsed;
      const score = endlessScore(st, secs);
      this.endlessResult = { score, secs, best: storage.recordEndless(score, secs, st.defeated) };
      st.bricks = Math.floor(st.defeated * BRICKS.ENDLESS_PER_KILL + secs * BRICKS.ENDLESS_PER_SECOND);
    } else {
      st.bricks = Math.floor(st.defeated * BRICKS.CONSOLATION_PER_KILL);
    }
    storage.addBricks(st.bricks);
  }

  // --------------------------------------------------------------- Loop ----

  frame(t) {
    requestAnimationFrame((tt) => this.frame(tt));
    const dt = Math.min(0.1, Math.max(0, (t - (this.last || t)) / 1000));
    this.last = t;

    if (this.state === 'playing' || this.state === 'won' || this.state === 'lost') {
      this.acc += dt;
      let steps = 0;
      while (this.acc >= CONFIG.STEP && steps < CONFIG.MAX_STEPS_PER_FRAME) {
        this.update(CONFIG.STEP);
        this.acc -= CONFIG.STEP;
        steps++;
      }
      if (steps === CONFIG.MAX_STEPS_PER_FRAME) this.acc = 0;
    } else if (this.state === 'menu') {
      // Attract mode: gates keep gliding behind the menu.
      const w = this.world;
      w.time += dt;
      for (const g of w.gates) g.update(w.time, dt);
      this.acc = 0;
    }

    const alpha = this.state === 'paused' || this.state === 'menu' ? 1 : this.acc / CONFIG.STEP;
    this.renderer.render(this.world, alpha, dt);
    this.updateFlyers(dt);
    this.renderer.drawFlyers(this.flyers);
    this.updateHud(dt);

    if (DEBUG) {
      const f = this.fps;
      f.frames++; f.t += dt;
      if (f.t >= 0.5) { f.value = Math.round(f.frames / f.t); f.frames = 0; f.t = 0; }
      $('debug').textContent = `${f.value} fps \u00b7 blue ${this.world.units.count[0]} \u00b7 red ${this.world.units.count[1]} \u00b7 fx ${this.world.particles.alive}`;
    }
  }

  update(dt) {
    const w = this.world;
    const cannon = w.cannon;
    const playing = this.state === 'playing';
    w.time += dt;
    cannon.px = cannon.x;

    if (playing) {
      // Cannon: 1:1 drag at the cannon's depth, plus keyboard.
      const drag = this.input.consumeDrag();
      if (drag) cannon.moveBy(drag / this.renderer.pxPerUnit(cannon.y));
      const axis = this.input.axis;
      if (axis) cannon.moveBy(axis * CONFIG.CANNON_KEY_SPEED * dt);

      // Hold to fire.
      if (this.input.firing) {
        if (!cannon.firing) { cannon.firing = true; cannon.fireTimer = 0; }
        cannon.fireTimer -= dt;
        while (cannon.fireTimer <= 0) {
          cannon.fireTimer += 1 / this.fireRate;
          const type = Math.random() < this.armorChance ? 'armored' : 'normal';
          const u = w.units.spawn(TEAM.PLAYER, type, cannon.x + (Math.random() - 0.5) * 3, cannon.y - CONFIG.MUZZLE_OFFSET);
          if (u) {
            this.launchFromBarrel(u);
            w.stats.spawned++;
            w.stats.fired++;
            cannon.recoil = 1;
            w.particles.emit(cannon.x, cannon.y - CONFIG.MUZZLE_OFFSET, PC.PLAYER_LIGHT, 3, 50, 70, 0.25, 2, CONFIG.MUZZLE_HEIGHT + 4);
            audio.onFire();
          }
        }
      } else {
        cannon.firing = false;
      }

      // Champion: releasing the hold, Shift, or the gold HUD bar.
      const released = this.input.consumeRelease();
      const wantChampion = this.input.consumeChampion() || this.uiChampion;
      this.uiChampion = false;
      if ((released || wantChampion) && w.charge >= 100) this.launchChampion();

      // Rocket Barrage: E / Enter or the HUD button.
      const wantUlt = this.input.consumeUlt() || this.uiUlt;
      this.uiUlt = false;
      if (wantUlt) this.startBarrage();
    } else {
      cannon.firing = false;
    }

    for (const g of w.gates) g.update(w.time, dt);
    for (const o of w.obstacles) o.update(dt);

    if (playing) {
      const spawnEnemy = (type) => {
        const b = w.base;
        const u = w.units.spawn(TEAM.ENEMY, type, b.x + (Math.random() - 0.5) * b.w * 0.45, b.frontY + 8 + Math.random() * 8);
        if (u) {
          const cfgSpeed = this.mode === 'endless' ? this.director.waves.cfg.speed : this.stage.waves.speed;
          u.speed = cfgSpeed * (UNIT_TYPES[type]?.speedMul ?? 1) * (0.92 + Math.random() * 0.16);
          u.vy = u.speed * 0.5;
        }
      };
      if (this.mode === 'endless') {
        const ev = this.director.update(dt, w, spawnEnemy);
        if (ev.shifted) { audio.onGateShift(); this.toast('<b>Gates shifting!</b>', 1.4); }
        if (ev.newWave) audio.onWave();
      } else if (this.director.update(dt, spawnEnemy)) {
        audio.onWave();
      }
    }

    this.physics.step(dt);

    // Rocket Barrage: rockets fall and explode; smoke trails while airborne.
    if (w.barrage.active) {
      w.barrage.update(dt, (r) => this.landRocket(r));
      for (const r of w.barrage.rockets) {
        if (!r.active || r.landed || w.barrage.time < r.delay) continue;
        if (r.t < 0.05) audio.onRocketLaunch();
        if (Math.random() < 0.7) w.particles.emit(r.x, r.y, PC.SMOKE, 1, 8, 10, 0.5, 4, 560 * (1 - r.t) * (1 - r.t) + 20, 0);
      }
    }

    // Heavy Champion footsteps: dust puffs and a thud every stride.
    for (const u of w.units.items) {
      if (!u.active || !u.heavy) continue;
      const step = (u.anim / 4) | 0;
      if (step !== u.stepIdx) {
        u.stepIdx = step;
        w.particles.emit(u.x, u.y + 2, PC.DUST, 4, 40, 30, 0.4, 3);
        audio.onChampionStep();
      }
    }

    w.base.update(dt);
    cannon.update(dt, w.charge >= 100 && this.state === 'playing');
    w.particles.update(dt);
    w.rings.update(dt);
    w.floaters.update(dt);
    w.shake = Math.max(0, w.shake - dt * 2.2);

    if (playing && !w.base.infinite && w.base.hp <= 0) this.win();

    if (this.state === 'won' && !this.resultShown) {
      if (!this.surgeSwept) {
        this.surgeTimer -= dt;
        const left = w.units.count[TEAM.PLAYER];
        if (this.surgeTimer <= 0 || left === 0) {
          // Time's up: sweep every unit still on the field into the counter.
          for (const u of w.units.items) {
            if (u.active && u.team === TEAM.PLAYER) { this.collectBrick(u); w.units.release(u); }
          }
          this.surgeSwept = true;
          vibrate(15);
        }
      } else if (this.flyers.length === 0) {
        this.outro -= dt;
        if (this.outro <= 0) {
          storage.addBricks(w.stats.bricks);
          this.showResult();
        }
      }
    } else if (this.state === 'lost' && !this.resultShown && this.outro > 0) {
      this.outro -= dt;
      if (this.outro <= 0) this.showResult();
    }
  }

  // ----------------------------------------------------------------- HUD ----

  setText(id, value) {
    if (this.hudCache[id] === value) return;
    this.hudCache[id] = value;
    $(id).textContent = value;
  }

  updateHud(dt) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) $('toast').classList.remove('show');
    }
    if (this.state === 'menu') return;
    const w = this.world;
    if (this.mode === 'endless') {
      const secs = this.director.elapsed;
      this.setText('hud-label', 'ENDLESS');
      this.setText('hud-value', fmtTime(secs));
      this.setText('hud-sub', `Score ${endlessScore(w.stats, secs).toLocaleString()}  \u00b7  KO ${w.stats.defeated}`);
    } else {
      this.setText('hud-label', 'STAGE');
      this.setText('hud-value', String(this.stageNo));
      this.setText('hud-sub', this.stage.name);
    }
    this.setText('hud-units', String(w.units.count[TEAM.PLAYER]));

    const pct = Math.floor(w.charge);
    if (this.hudCache.charge !== pct) {
      this.hudCache.charge = pct;
      $('champ-fill').style.transform = `scaleX(${pct / 100})`;
      const ready = pct >= 100;
      $('btn-champion').classList.toggle('ready', ready);
      $('champ-label').textContent = ready ? 'READY \u2014 RELEASE!' : `CHAMPION ${pct}%`;
    }
    const ult = Math.floor(w.ult);
    if (this.hudCache.ult !== ult) {
      this.hudCache.ult = ult;
      $('btn-rocket').style.setProperty('--p', String(ult / 100));
      $('btn-rocket').classList.toggle('ready', ult >= 100);
    }
  }

  toast(html, secs = 2.5) {
    const t = $('toast');
    t.innerHTML = html;
    t.classList.add('show');
    this.toastTimer = secs;
  }

  // ------------------------------------------------------------ Overlays ----

  wireUi() {
    const tap = (id, fn) => $(id).addEventListener('click', (e) => {
      e.preventDefault();
      audio.unlock();
      audio.onUiTap();
      fn();
    });

    tap('btn-campaign', () => this.startStage(this.menuStage));
    tap('btn-endless', () => this.startEndless());
    tap('stage-prev', () => this.pickStage(-1));
    tap('stage-next', () => this.pickStage(1));
    tap('btn-reset', () => {
      if (confirm('Reset campaign progress, Endless records, Bricks, upgrades and themes?')) {
        storage.reset();
        applyTheme(storage.get('activeTheme'));
        this.renderer.rebuild();
        this.menuStage = 1;
        this.loadStage(1);
        this.showMenu();
      }
    });

    tap('btn-pause', () => this.togglePause());
    // HUD ability buttons act on pointerdown so they feel instant mid-battle.
    const ability = (id, fn) => $(id).addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.state === 'playing') fn();
    });
    ability('btn-champion', () => { this.uiChampion = true; });
    ability('btn-rocket', () => { this.uiUlt = true; });
    tap('btn-mute', () => this.toggleMute());
    tap('btn-resume', () => this.resume());
    tap('btn-restart', () => this.restart());
    tap('btn-quit', () => this.goMenu());

    tap('btn-result-primary', () => {
      if (this.mode === 'levels' && this.lastResult === 'won') this.startStage(this.stageNo + 1);
      else this.restart();
    });
    tap('btn-result-menu', () => this.goMenu());
    tap('btn-shop', () => this.openShop('upgrades'));
    tap('btn-result-shop', () => this.openShop('upgrades'));

    this.syncMute();
  }

  toggleMute() {
    audio.setMuted(!audio.muted);
    this.syncMute();
  }

  syncMute() {
    $('btn-mute').classList.toggle('muted', audio.muted);
    $('btn-mute').setAttribute('aria-label', audio.muted ? 'Unmute' : 'Mute');
  }

  pickStage(delta) {
    const max = storage.get('maxStage');
    this.menuStage = Math.min(max, Math.max(1, this.menuStage + delta));
    this.loadStage(this.menuStage);
    this.showMenu();
  }

  goMenu() {
    this.menuStage = Math.min(storage.get('maxStage'), storage.get('stage'));
    this.loadStage(this.menuStage);
    this.showMenu();
  }

  showMenu() {
    this.state = 'menu';
    this.input.enabled = false;
    this.input.releaseAll();
    $('hud').classList.add('hidden');
    $('hud-bottom').classList.add('hidden');
    $('toast').classList.remove('show');
    const max = storage.get('maxStage');
    $('stage-label').textContent = `Stage ${this.menuStage}`;
    $('stage-name').textContent = getStage(this.menuStage).name;
    $('stage-prev').disabled = this.menuStage <= 1;
    $('stage-next').disabled = this.menuStage >= max;
    $('campaign-sub').textContent = this.menuStage <= STARTER_STAGE_COUNT ? 'Training stages, then endless new ones' : `Unlocked up to stage ${max}`;
    const best = storage.get('endlessBest');
    $('endless-sub').textContent = best ? `Best ${best.toLocaleString()} \u00b7 ${fmtTime(storage.get('endlessBestTime'))}` : 'How long can you hold?';
    $('brick-counter').classList.add('hidden');
    this.refreshBrickLabels();
    this.showOverlay('menu');
  }

  showResult() {
    const w = this.world;
    this.resultShown = true;
    this.lastResult = this.state;
    $('brick-counter').classList.add('hidden');
    $('hud-bottom').classList.add('hidden');
    const won = this.state === 'won';
    const rows = [];
    if (this.mode === 'endless') {
      const r = this.endlessResult;
      $('result-title').textContent = r.best ? 'New best!' : 'Overrun!';
      $('result-sub').textContent = 'Endless Survival';
      rows.push(['Score', r.score.toLocaleString()], ['Survived', fmtTime(r.secs)],
        ['Enemies defeated', w.stats.defeated], ['Units spawned', w.stats.spawned],
        ['Best score', storage.get('endlessBest').toLocaleString()]);
      $('btn-result-primary').textContent = 'Play again';
    } else {
      $('result-title').textContent = won ? 'Stage cleared!' : 'Breach!';
      $('result-sub').textContent = `Stage ${this.stageNo} \u00b7 ${this.stage.name}`;
      rows.push(['Units spawned', w.stats.spawned], ['Enemies defeated', w.stats.defeated],
        ['Base damage', `${w.stats.baseHits} / ${w.base.maxHp}`], ['Champions launched', w.stats.champions],
        ['Rocket Barrages', w.stats.barrages], ['Time', fmtTime(w.time)]);
      $('btn-result-primary').textContent = won ? `Stage ${this.stageNo + 1} \u2192` : 'Retry';
    }
    $('result').dataset.outcome = won ? 'won' : 'lost';
    const earned = w.stats.bricks;
    $('result-bricks').innerHTML = `${BRICK_SVG}<span class="earned">+${earned.toLocaleString()}</span>` +
      `<span class="total">${won ? 'Bricks from the Victory Surge' : this.mode === 'endless' ? 'Bricks for surviving' : 'Consolation Bricks'}` +
      ` \u00b7 Total <b data-bricks>${storage.get('bricks').toLocaleString()}</b></span>`;
    $('result-stats').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    this.showOverlay('result');
  }

  showOverlay(id) {
    for (const o of ['menu', 'pause', 'result']) $(o).classList.toggle('hidden', o !== id);
  }

  hideOverlays() {
    for (const o of ['menu', 'pause', 'result']) $(o).classList.add('hidden');
  }
}

function fmtTime(s) {
  s = Math.floor(s);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ------------------------------------------------------------- Bootstrap ----

window.addEventListener('DOMContentLoaded', () => {
  if (DEBUG) $('debug').hidden = false;
  window.swarmSurge = new Game();
});

if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker not registered:', err));
  });
}

export { WORLD };
