// Stage definitions: five hand-made tutorial stages, an endless supply of
// seeded procedural stages, the enemy wave director, and the Endless Survival
// director that reshuffles gates over time.

import { WORLD, CONFIG } from './config.js';
import { Obstacle } from './entities.js';

// Layouts are authored in a 400-wide design space and scaled into the real
// (narrower) lane by toWorld*(): positions halve, widths and obstacle sizes
// shrink a little less so gates stay hittable.
const W = 400;
const DS = WORLD.W / W;
const GATE_W_SCALE = DS * 1.1;
const OB_SIZE_SCALE = DS * 1.4;
const TAU = Math.PI * 2;

function toWorldGate(def) {
  if (def.hidden) return { ...def };
  return { ...def, x: def.x * DS, w: (def.w ?? 140) * GATE_W_SCALE, amp: (def.amp ?? 0) * DS };
}

function toWorldObstacle(def) {
  return {
    ...def,
    x: def.x * DS,
    r: def.r != null ? def.r * OB_SIZE_SCALE : undefined,
    len: def.len != null ? def.len * DS * 1.1 : undefined,
    armWidth: 3,
  };
}

/** Wave size mix: relative odds of each enemy size. */
const MIX = (normal, brute = 0, heavy = 0, giant = 0) => ({ normal, brute, heavy, giant });

// Small seeded PRNG so procedural stage N is always the same stage.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const range = (rng, lo, hi) => lo + rng() * (hi - lo);

// ------------------------------------------------------- Starter stages ----

const STARTER = [
  {
    name: 'First Surge',
    tip: 'Hold anywhere to fire. Drag to steer the stream through the \u00d72 gate.',
    baseHP: 240,
    waves: { firstDelay: 3, interval: 3.2, size: 6, growth: 0.6, maxSize: 14, speed: 56, mix: MIX(0.9, 0.1) },
    gates: [{ x: W / 2, y: 600, w: 170, op: 'mul', value: 2 }],
  },
  {
    name: 'Sliding Door',
    tip: 'This +10 gate slides. Follow it and keep the stream inside.',
    baseHP: 340,
    waves: { firstDelay: 3, interval: 3.0, size: 7, growth: 0.7, maxSize: 16, speed: 58, mix: MIX(0.84, 0.16) },
    gates: [{ x: W / 2, y: 560, w: 120, op: 'add', value: 10, amp: 110, speed: 0.9 }],
  },
  {
    name: 'Fork in the Road',
    tip: 'Two gates, two choices: \u00d72 on the left, +15 on the right. The pillar splits your stream.',
    baseHP: 620,
    waves: { firstDelay: 3, interval: 2.9, size: 8, growth: 0.8, maxSize: 18, speed: 59, mix: MIX(0.78, 0.18, 0.04) },
    gates: [
      { x: 108, y: 590, w: 156, op: 'mul', value: 2 },
      { x: 292, y: 590, w: 156, op: 'add', value: 15 },
    ],
    obstacles: [{ kind: 'bumper', x: W / 2, y: 720, r: 18 }],
  },
  {
    name: 'Staircase',
    tip: 'Stack gates: units that pass both get multiplied twice. Mind the spinning paddles!',
    baseHP: 520,
    waves: { firstDelay: 3, interval: 3.1, size: 7, growth: 0.6, maxSize: 15, speed: 58, mix: MIX(0.72, 0.2, 0.08) },
    gates: [
      { x: W / 2, y: 690, w: 130, op: 'mul', value: 2, amp: 90, speed: 0.8 },
      { x: W / 2, y: 470, w: 120, op: 'add', value: 10, amp: 100, speed: 0.8, phase: Math.PI },
    ],
    obstacles: [{ kind: 'spinner', x: W / 2, y: 580, arms: 2, len: 64, omega: 1.5 }],
  },
  {
    name: 'Quickstep',
    tip: 'Fast gates! Hold steady, let them sweep through your stream, and launch a Champion when the gold bar fills.',
    baseHP: 420,
    waves: { firstDelay: 3, interval: 3.0, size: 8, growth: 0.7, maxSize: 17, speed: 62, mix: MIX(0.66, 0.22, 0.1, 0.02) },
    gates: [
      { x: W / 2, y: 650, w: 110, op: 'mul', value: 2, amp: 120, speed: 2.0 },
      { x: W / 2, y: 440, w: 110, op: 'mul', value: 2, amp: 120, speed: 2.0, phase: Math.PI },
    ],
    obstacles: [
      { kind: 'bumper', x: 110, y: 545, r: 16 },
      { kind: 'bumper', x: 290, y: 545, r: 16 },
    ],
  },
];

// ---------------------------------------------------- Procedural stages ----

function fitAmp(x, w, amp) {
  const room = (W - w) / 2 - 10 - Math.abs(x - W / 2);
  return Math.max(0, Math.min(amp, room));
}

function mulGate(rng, d) {
  const v = d > 10 && rng() < 0.3 ? 3 : 2;
  return { op: 'mul', value: v };
}

function addGate(rng, d) {
  const opts = d < 4 ? [5, 10, 10, 15] : [10, 15, 20, 25];
  return { op: 'add', value: pick(rng, opts) };
}

const LAYOUTS = {
  // One wide multiplier with a bonus gate above it.
  pair(rng, d) {
    const spd = range(rng, 0.7, 1.2 + d * 0.04);
    return [
      { ...mulGate(rng, d), x: W / 2, y: range(rng, 620, 700), w: 150, amp: fitAmp(W / 2, 150, range(rng, 50, 110)), speed: spd },
      { ...addGate(rng, d), x: W / 2, y: range(rng, 400, 470), w: 120, amp: fitAmp(W / 2, 120, range(rng, 60, 120)), speed: spd * 1.1, phase: rng() * TAU },
    ];
  },
  // Side-by-side choice, both drifting together.
  split(rng, d) {
    const amp = rng() < 0.5 ? 0 : range(rng, 15, 30);
    const swap = rng() < 0.5;
    const y = range(rng, 560, 660);
    const left = { ...(swap ? addGate(rng, d) : mulGate(rng, d)), x: 106, y, w: 150, amp, speed: 0.9 };
    const right = { ...(swap ? mulGate(rng, d) : addGate(rng, d)), x: 294, y, w: 150, amp, speed: 0.9 };
    const extra = d > 2 ? [{ ...mulGate(rng, d), x: W / 2, y: range(rng, 390, 450), w: 110, amp: 110, speed: range(rng, 0.9, 1.6) }] : [];
    return [left, right, ...extra];
  },
  // Three gates zig-zagging up the lane.
  stagger(rng, d) {
    const spd = range(rng, 0.8, 1.4 + d * 0.03);
    return [0, 1, 2].map((k) => ({
      ...(k === 1 ? addGate(rng, d) : mulGate(rng, d)),
      x: k % 2 ? 280 : 120, y: 720 - k * 150, w: 110,
      amp: 60, speed: spd, phase: k * 2.1,
    }));
  },
  // A row of narrow static gates plus a roaming multiplier.
  row(rng, d) {
    const vals = [mulGate(rng, d), addGate(rng, d), addGate(rng, d)].sort(() => rng() - 0.5);
    const y = range(rng, 620, 700);
    return [
      { ...vals[0], x: 72, y, w: 104 },
      { ...vals[1], x: 200, y, w: 104 },
      { ...vals[2], x: 328, y, w: 104 },
      { ...mulGate(rng, d), x: W / 2, y: range(rng, 400, 460), w: 100, amp: 120, speed: range(rng, 1.0, 1.8 + d * 0.03) },
    ];
  },
  // Two fast narrow multipliers in counter-phase.
  gauntlet(rng, d) {
    const spd = Math.min(3.2, range(rng, 1.6, 2.2) + d * 0.04);
    return [
      { ...mulGate(rng, d), x: W / 2, y: 660, w: 100, amp: 125, speed: spd },
      { ...mulGate(rng, d), x: W / 2, y: 470, w: 100, amp: 125, speed: spd, phase: Math.PI },
      ...(d > 6 ? [{ ...addGate(rng, d), x: W / 2, y: 330, w: 130, amp: 0 }] : []),
    ];
  },
};

// ------------------------------------------------- Obstacles & red gates ----

const OB_LO = 300, OB_HI = 770;

/** Mid-points of vertical gaps between gates that can hold an obstacle. */
function gapSlots(gates, need = 75) {
  const ys = [OB_HI + need, OB_LO - need, ...gates.filter((g) => !g.hidden).map((g) => g.y)].sort((a, b) => b - a);
  const out = [];
  for (let i = 0; i < ys.length - 1; i++) {
    if (ys[i] - ys[i + 1] >= need * 2) out.push({ y: (ys[i] + ys[i + 1]) / 2, room: (ys[i] - ys[i + 1]) / 2 });
  }
  return out;
}

function takeSlot(rng, slots) {
  if (!slots.length) return null;
  return slots.splice(Math.floor(rng() * slots.length), 1)[0];
}

function makeObstacles(rng, d, slot) {
  const y = slot.y;
  if (rng() < 0.45) {
    const count = 1 + Math.floor(rng() * 3);
    const xs = count === 1 ? [W / 2] : count === 2 ? [128, 272] : [86, W / 2, 314];
    return xs.map((x) => ({ kind: 'bumper', x, y: y + (rng() - 0.5) * 16, r: 14 + rng() * 5 }));
  }
  const lethal = d >= 4 && rng() < 0.45;
  return [{
    kind: 'spinner',
    x: W / 2 + (rng() - 0.5) * 70,
    y,
    arms: 2 + Math.floor(rng() * 3),
    len: Math.min(slot.room - 12, 50 + rng() * 22),
    omega: (rng() < 0.5 ? -1 : 1) * (1.1 + rng() * 0.8 + d * 0.03),
    lethal,
  }];
}

function makeRedGate(rng, d, slot) {
  const sub = rng() < 0.55;
  return {
    op: sub ? 'sub' : 'div',
    value: sub ? 5 + 5 * Math.floor(rng() * Math.min(3, 1 + d / 6)) : 2,
    x: rng() < 0.5 ? 104 : 296,
    y: slot.y,
    w: 110,
    amp: rng() < 0.5 ? 0 : 60,
    speed: 0.7 + rng() * 0.6,
    phase: rng() * TAU,
  };
}

/** Adds obstacles (and red gates at higher difficulty) into the gaps of a gate layout. */
function decorate(rng, d, gates, { obstacles = true, red = true } = {}) {
  const slots = gapSlots(gates);
  const obs = [];
  if (obstacles && slots.length) obs.push(...makeObstacles(rng, d, takeSlot(rng, slots)));
  if (red && d >= 3 && slots.length && rng() < Math.min(0.75, 0.35 + d * 0.03)) gates.push(makeRedGate(rng, d, takeSlot(rng, slots)));
  if (obstacles && d >= 6 && slots.length && rng() < 0.5) obs.push(...makeObstacles(rng, d, takeSlot(rng, slots)));
  return obs;
}

/** Instantiates obstacle definitions. */
export function buildObstacles(defs = [], appear = 1) {
  return defs.map((d) => new Obstacle({ ...d, appear }));
}

function proceduralStage(n) {
  const d = n - STARTER.length;        // 1, 2, 3...
  const rng = mulberry32(n * 9973 + 17);
  const layout = pick(rng, Object.keys(LAYOUTS));
  const gates = LAYOUTS[layout](rng, d);
  const obstacles = decorate(rng, d, gates);
  return {
    name: `Stage ${n}`,
    tip: null,
    baseHP: Math.round(600 + d * 60 + d * d * 2),
    waves: {
      firstDelay: Math.max(1.8, 2.6 - d * 0.04),
      interval: Math.max(1.7, 2.7 - d * 0.05),
      size: Math.min(18, 8 + Math.floor(d * 0.5)),
      growth: Math.min(2, 0.8 + d * 0.05),
      maxSize: Math.min(44, 18 + d * 1.5),
      speed: Math.min(85, 60 + d * 1.2),
      mix: MIX(
        Math.max(0.4, 0.64 - d * 0.015),
        Math.min(0.32, 0.22 + d * 0.006),
        Math.min(0.2, 0.1 + d * 0.006),
        d >= 3 ? Math.min(0.08, 0.02 + d * 0.003) : 0,
      ),
    },
    gates,
    obstacles,
    layout,
  };
}

/** Stage definition for 1-based stage number n. */
export function getStage(n) {
  n = Math.max(1, Math.floor(n));
  const def = n <= STARTER.length ? structuredClone(STARTER[n - 1]) : proceduralStage(n);
  def.index = n;
  def.gates = def.gates.map(toWorldGate);
  def.obstacles = (def.obstacles || []).map(toWorldObstacle);
  return def;
}

export const STARTER_STAGE_COUNT = STARTER.length;

// --------------------------------------------------------- Wave director ----
// Emits enemy waves from the base. Each wave picks enemy sizes from the
// stage's mix and trickles them out of the gate.

function rollType(mix) {
  const total = mix.normal + mix.brute + mix.heavy + mix.giant;
  let r = Math.random() * total;
  for (const t of ['giant', 'heavy', 'brute']) {
    if ((r -= mix[t]) < 0) return t;
  }
  return 'normal';
}

export class WaveDirector {
  constructor(waves) {
    this.cfg = waves;
    this.timer = waves.firstDelay;
    this.waveNo = 0;
    this.queue = [];          // enemy types still to release
    this.trickle = 0;
  }

  /** spawn(type) is called for each enemy to release. Returns true on a new wave. */
  update(dt, spawn) {
    let newWave = false;
    this.timer -= dt;
    if (this.timer <= 0) {
      const c = this.cfg;
      this.timer += c.interval;
      this.waveNo++;
      const n = Math.min(c.maxSize, Math.round(c.size + c.growth * (this.waveNo - 1)));
      // Bigger enemies phase in over the first waves of a stage, so every
      // stage opens with small fry and builds to its full mix.
      const m = c.mix || MIX(1), wv = this.waveNo;
      const ramp = (from, over) => Math.max(0, Math.min(1, (wv - from) / over));
      const mix = MIX(m.normal, m.brute * ramp(0, 3), m.heavy * ramp(2, 5), m.giant * ramp(5, 6));
      for (let i = 0; i < n; i++) this.queue.push(rollType(mix));
      newWave = true;
    }
    if (this.queue.length) {
      this.trickle -= dt;
      while (this.trickle <= 0 && this.queue.length) {
        const type = this.queue.shift();
        this.trickle += type === 'normal' ? 0.06 : type === 'brute' ? 0.1 : 0.18;
        spawn(type);
      }
    }
    return newWave;
  }
}

// ------------------------------------------------------- Endless director ----
// Survival: waves keep growing and every SHIFT_EVERY seconds the gates glide
// to a new layout with new values.

const SHIFT_EVERY = 18;
const ENDLESS_SLOTS = 5;

export class EndlessDirector {
  constructor(seed = (Math.random() * 1e9) | 0) {
    this.rng = mulberry32(seed);
    this.elapsed = 0;
    this.shiftTimer = SHIFT_EVERY;
    this.shiftNo = 0;
    this.waves = new WaveDirector({
      firstDelay: 3, interval: 2.8, size: 7, growth: 0, maxSize: 70, speed: CONFIG.ENEMY_SPEED, mix: MIX(1),
    });
    this.tweens = [];
  }

  /** Initial layout: always ENDLESS_SLOTS gate defs so gate ids stay stable. */
  initial() { return this.layout(0, false, false); }

  layout(d, withObstacles = true, withRed = true) {
    const rng = this.rng;
    const keys = Object.keys(LAYOUTS);
    const defs = LAYOUTS[pick(rng, keys)](rng, d).slice(0, ENDLESS_SLOTS - 1);
    const obstacles = decorate(rng, d, defs, { obstacles: withObstacles, red: withRed });
    // Pad unused slots with a parked, harmless gate far off to the side (hidden).
    while (defs.length < ENDLESS_SLOTS) defs.push({ op: 'add', value: 1, x: -999, y: -999, w: 1, hidden: true });
    return { gates: defs.slice(0, ENDLESS_SLOTS).map(toWorldGate), obstacles: obstacles.map(toWorldObstacle) };
  }

  get difficulty() { return this.elapsed / 25; }

  update(dt, world, spawn) {
    const gates = world.gates;
    this.elapsed += dt;
    const t = this.elapsed;
    const c = this.waves.cfg;
    c.interval = Math.max(1.1, 2.8 - t * 0.01);
    c.size = 7 + Math.floor(t / 7);
    c.speed = Math.min(95, CONFIG.ENEMY_SPEED + t * 0.15);
    c.mix = MIX(
      Math.max(0.4, 1 - t * 0.004),
      Math.min(0.32, t * 0.0025),
      t > 40 ? Math.min(0.2, (t - 40) * 0.0015) : 0,
      t > 90 ? Math.min(0.08, (t - 90) * 0.0006) : 0,
    );

    let shifted = false;
    this.shiftTimer -= dt;
    if (this.shiftTimer <= 0) {
      this.shiftTimer += SHIFT_EVERY;
      this.shiftNo++;
      this.shift(world);
      shifted = true;
    }
    for (const tw of this.tweens) {
      tw.t = Math.min(1, tw.t + dt / 1.2);
      const e = tw.t * tw.t * (3 - 2 * tw.t);
      tw.gate.baseX = tw.fromX + (tw.toX - tw.fromX) * e;
      tw.gate.y = tw.fromY + (tw.toY - tw.fromY) * e;
      tw.gate.w = tw.fromW + (tw.toW - tw.fromW) * e;
    }
    this.tweens = this.tweens.filter((tw) => tw.t < 1);

    const newWave = this.waves.update(dt, spawn);
    return { newWave, shifted };
  }

  shift(world) {
    const gates = world.gates;
    const d = Math.min(14, 1 + this.shiftNo * 1.5);
    // Obstacles arrive from the second shift, red gates from the third.
    const { gates: defs, obstacles } = this.layout(d, this.shiftNo >= 2, this.shiftNo >= 3);
    world.obstacles = buildObstacles(obstacles, 0);
    this.tweens = [];
    gates.forEach((g, i) => {
      const def = defs[i];
      const wasHidden = g.hidden;
      const target = { x: def.x, y: def.y, w: def.w };
      g.hidden = !!def.hidden;
      g.setKind(def.op, def.value);
      g.amp = def.amp ?? 0;
      g.speed = def.speed ?? 0;
      g.phase = def.phase ?? 0;
      g.flash = 1;
      if (g.hidden) { g.baseX = -999; g.y = -999; g.w = 1; return; }
      if (wasHidden) { g.baseX = target.x; g.y = target.y; g.w = target.w; return; }
      this.tweens.push({ gate: g, t: 0, fromX: g.baseX, toX: target.x, fromY: g.y, toY: target.y, fromW: g.w, toW: target.w });
    });
  }
}

/** Score for an Endless run. */
export function endlessScore(stats, seconds) {
  return stats.defeated * 10 + stats.baseHits + Math.floor(seconds) * 5;
}
