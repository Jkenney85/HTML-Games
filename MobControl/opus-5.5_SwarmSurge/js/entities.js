// Entity data structures and object pools.
// Everything that is created in bulk (units, particles, floating numbers,
// rockets, shockwave rings) is preallocated so the game never allocates during play.

import { CONFIG, WORLD, TEAM, UNIT_TYPES, CHAMPION, BARRAGE } from './config.js';

// ---------------------------------------------------------------- Units ----

export class Unit {
  constructor(id) {
    this.id = id;
    this.active = false;
    this.team = TEAM.PLAYER;
    this.type = 'normal';
    this.radius = 5;
    this.hp = 1;
    this.maxHp = 1;
    this.damage = 1;
    this.baseDamage = 1;
    this.baseDamageFromHp = false;
    this.heavy = false;
    this.mass = 1;
    this.speed = 0;
    this.x = 0; this.y = 0;     // current position
    this.px = 0; this.py = 0;   // position at the previous step (render interpolation)
    this.vx = 0; this.vy = 0;
    this.z = 0; this.vz = 0;    // launch arc height (visual)
    this.gateMask = 0;          // bit i set = already passed gate with bit i
    this.anim = 0;              // run-cycle phase
    this.stepIdx = 0;           // footstep counter (heavy units)
    this.age = 0;               // seconds alive
    this.hitFlash = 0;
    this.cooldown = 0;          // clash / blade immunity after a non-lethal hit
  }

  /** Damage dealt on reaching the enemy base. */
  get impact() {
    return this.baseDamageFromHp ? Math.max(1, Math.ceil(this.hp)) : this.baseDamage;
  }
}

export class UnitPool {
  constructor(size = CONFIG.POOL_SIZE) {
    this.items = new Array(size);
    this.free = new Int32Array(size);
    this.freeTop = size;
    for (let i = 0; i < size; i++) {
      this.items[i] = new Unit(i);
      this.free[i] = size - 1 - i;      // pop lowest ids first
    }
    this.count = [0, 0];                // alive per team
    this.champions = 0;                 // alive player Champions
    this.playerSpeedMul = 1;            // Mob upgrade
    this.championHp = CHAMPION.HP;      // Champion upgrade
  }

  get size() { return this.items.length; }

  spawn(team, typeName, x, y, gateMask = 0) {
    const cap = team === TEAM.PLAYER ? CONFIG.MAX_PLAYER_UNITS : CONFIG.MAX_ENEMY_UNITS;
    if (this.freeTop === 0 || this.count[team] >= cap) return null;
    const isChampion = typeName === 'champion' && team === TEAM.PLAYER;
    if (isChampion && this.champions >= CHAMPION.MAX_ACTIVE) return null;
    const def = UNIT_TYPES[typeName] || UNIT_TYPES.normal;
    const u = this.items[this.free[--this.freeTop]];
    u.active = true;
    u.team = team;
    u.type = typeName;
    u.radius = def.radius;
    u.hp = u.maxHp = def.hp;
    u.damage = def.damage;
    u.baseDamage = def.baseDamage;
    u.baseDamageFromHp = !!def.baseDamageFromHp;
    u.heavy = !!def.heavy;
    u.mass = def.mass;
    u.speed = team === TEAM.PLAYER
      ? CONFIG.PLAYER_SPEED * def.speedMul * this.playerSpeedMul
      : CONFIG.ENEMY_SPEED * def.speedMul;
    if (isChampion) u.hp = u.maxHp = this.championHp;
    u.x = u.px = x;
    u.y = u.py = y;
    u.vx = 0;
    u.vy = team === TEAM.PLAYER ? -u.speed : u.speed;
    u.z = 0; u.vz = 0;
    u.gateMask = gateMask;
    u.anim = Math.random() * 8;
    u.stepIdx = 0;
    u.age = 0;
    u.hitFlash = 0;
    u.cooldown = 0;
    this.count[team]++;
    if (isChampion) this.champions++;
    return u;
  }

  release(u) {
    if (!u.active) return;
    u.active = false;
    this.count[u.team]--;
    if (u.type === 'champion' && u.team === TEAM.PLAYER) this.champions--;
    this.free[this.freeTop++] = u.id;
  }

  clear() {
    for (const u of this.items) if (u.active) this.release(u);
  }
}

// ---------------------------------------------------------------- Gates ----
// Blue gates: 'mul' (xN) and 'add' (+N) clone units.
// Red gates:  'sub' (-N) swallows up to N units, refilling over time;
//             'div' (/N) lets only one in N units through.

const GATE_LABEL = {
  mul: (v) => `\u00d7${v}`,
  add: (v) => `+${v}`,
  sub: (v) => `\u2212${v}`,
  div: (v) => `\u00f7${v}`,
};

export class Gate {
  /**
   * @param {number} index  slot index (also the bit in each unit's gateMask)
   * @param {object} def    { x, y, w, op, value, amp, speed, phase, hidden }
   */
  constructor(index, def) {
    if (index >= CONFIG.MAX_GATES) throw new Error('Too many gates');
    this.index = index;
    this.bit = 1 << index;
    this.flash = 0;
    this.pulse = 0;
    this.x = this.px = 0;
    this.apply(def);
    this.x = this.px = this.hidden ? -999 : this.clampX(this.baseX);
  }

  apply(def) {
    this.setKind(def.op, def.value);
    this.hidden = !!def.hidden;   // parked slot (Endless mode)
    this.baseX = def.x ?? WORLD.W / 2;
    this.y = def.y;
    this.w = def.w ?? 140;
    this.amp = def.amp ?? 0;
    this.speed = def.speed ?? 0;
    this.phase = def.phase ?? 0;
  }

  setKind(op, value) {
    this.op = GATE_LABEL[op] ? op : 'mul';
    this.value = Math.max(1, Math.round(value));
    this.label = GATE_LABEL[this.op](this.value);
    this.bad = this.op === 'sub' || this.op === 'div';
    this.bites = this.op === 'sub' ? this.value : 0;  // remaining swallows for 'sub'
    this.biteTimer = 0;
    this.divCounter = 0;
    this.recharge = 0;   // '+N' gates pay out N units, then recharge for a moment
  }

  /** Number of clones created per normal unit passing through. */
  get clones() {
    return this.op === 'mul' ? this.value - 1 : this.op === 'add' ? (this.recharge > 0 ? 0 : this.value) : 0;
  }

  /** Number of clones created when a Champion passes through. */
  get championClones() {
    return this.op === 'mul' ? this.value - 1 : this.op === 'add' ? 1 : 0;
  }

  /** Red gates: should this passing unit be removed? */
  consume() {
    if (this.op === 'sub') {
      if (this.bites > 0) { this.bites--; return true; }
      return false;
    }
    if (this.op === 'div') {
      this.divCounter = (this.divCounter + 1) % this.value;
      return this.divCounter !== 0;
    }
    return false;
  }

  clampX(x) {
    const half = this.w / 2 + WORLD.TRACK_PAD;
    return Math.min(WORLD.W - half, Math.max(half, x));
  }

  update(time, dt) {
    this.px = this.x;
    if (this.hidden) { this.x = this.px = -999; return; }
    this.x = this.clampX(this.baseX + this.amp * Math.sin(time * this.speed + this.phase));
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 3);
    if (this.recharge > 0) this.recharge = Math.max(0, this.recharge - dt);
    this.pulse += dt;
    if (this.op === 'sub' && this.bites < this.value) {
      this.biteTimer += dt;
      while (this.biteTimer >= CONFIG.SHRINK_SUB_REFILL && this.bites < this.value) {
        this.biteTimer -= CONFIG.SHRINK_SUB_REFILL;
        this.bites++;
      }
    }
  }

  contains(x, y, r) {
    return !this.hidden &&
           Math.abs(y - this.y) < CONFIG.GATE_THICKNESS / 2 + r * 0.5 &&
           Math.abs(x - this.x) < this.w / 2;
  }
}

// ------------------------------------------------------------ Obstacles ----
// 'bumper':  a static rubber pillar that deflects units around it.
// 'spinner': a hub with 2-4 rotating arms. Paddle arms knock units sideways;
//            lethal saw arms destroy them (Champions are only knocked).

export class Obstacle {
  constructor(def) {
    this.kind = def.kind === 'spinner' ? 'spinner' : 'bumper';
    this.x = def.x;
    this.y = def.y;
    this.r = def.r ?? (this.kind === 'bumper' ? 16 : 9);   // pillar or hub radius
    this.arms = Math.max(2, Math.min(4, def.arms ?? 3));
    this.len = def.len ?? 62;          // arm length from the centre
    this.armWidth = def.armWidth ?? 4; // half thickness of an arm
    this.omega = def.omega ?? 1.6;     // radians / second
    this.lethal = !!def.lethal;
    this.angle = this.prevAngle = def.angle ?? 0;
    this.bump = 0;                     // squash animation after contact
    this.appear = def.appear ?? 1;     // 0..1 scale-in (Endless reshuffles)
  }

  /** Bounding radius used for quick rejection. */
  get reach() { return this.kind === 'spinner' ? this.len : this.r; }

  update(dt) {
    this.prevAngle = this.angle;
    if (this.kind === 'spinner') this.angle += this.omega * dt;
    if (this.bump > 0) this.bump = Math.max(0, this.bump - dt * 5);
    if (this.appear < 1) this.appear = Math.min(1, this.appear + dt * 2.5);
  }
}

// --------------------------------------------------------- Base & Cannon ----

export class Base {
  constructor(hp, infinite = false) {
    this.x = WORLD.W / 2;
    this.y = WORLD.BASE_Y;
    this.w = WORLD.BASE_W;
    this.depth = WORLD.BASE_DEPTH;
    this.hp = this.maxHp = hp;
    this.infinite = infinite;
    this.flash = 0;
    this.shake = 0;
    this.hits = 0;
    this.ruin = 0;      // 0..1 collapse animation after defeat
  }

  get frontY() { return this.y + this.depth / 2; }

  damage(amount) {
    this.hits += amount;
    this.flash = 1;
    this.shake = Math.min(1, this.shake + 0.15 + Math.min(0.6, amount * 0.03));
    if (!this.infinite) this.hp = Math.max(0, this.hp - amount);
  }

  update(dt) {
    this.flash = Math.max(0, this.flash - dt * 6);
    this.shake = Math.max(0, this.shake - dt * 3);
    if (!this.infinite && this.hp <= 0 && this.ruin < 1) this.ruin = Math.min(1, this.ruin + dt * 2.2);
  }
}

export class Cannon {
  constructor() {
    this.x = this.px = WORLD.W / 2;
    this.y = WORLD.CANNON_Y;
    this.recoil = 0;      // 0..1 squash-and-stretch amount
    this.fireTimer = 0;
    this.firing = false;
    this.glow = 0;        // gold glow when the Champion bar is full
    this.launch = 0;      // big recoil after a Champion launch
    this.trim = 'bronze'; // barrel trim tier from the Cannon upgrade
  }

  get minX() { return CONFIG.CANNON_MARGIN; }
  get maxX() { return WORLD.W - CONFIG.CANNON_MARGIN; }

  moveBy(dx) {
    this.x = Math.min(this.maxX, Math.max(this.minX, this.x + dx));
  }

  update(dt, charged) {
    this.recoil = Math.max(0, this.recoil - dt * 9);
    this.launch = Math.max(0, this.launch - dt * 2.5);
    this.glow += ((charged ? 1 : 0) - this.glow) * Math.min(1, dt * 6);
  }
}

// ------------------------------------------------------- Rocket Barrage ----

export class Barrage {
  constructor() {
    this.rockets = [];
    for (let i = 0; i < BARRAGE.MAX_ROCKETS + 12; i++) {   // room for Ultimate upgrades
      this.rockets.push({ active: false, landed: false, x: 0, y: 0, delay: 0, t: 0, onBase: false, radius: BARRAGE.RADIUS });
    }
    this.active = false;
    this.time = 0;
  }

  /** targets: [{x, y, onBase, radius}] - one rocket each, staggered over the duration. */
  start(targets) {
    this.active = true;
    this.time = 0;
    const n = Math.min(targets.length, this.rockets.length);
    const span = BARRAGE.DURATION - BARRAGE.FALL_TIME;
    for (let i = 0; i < this.rockets.length; i++) {
      const r = this.rockets[i];
      r.active = i < n;
      r.landed = false;
      if (!r.active) continue;
      r.x = targets[i].x;
      r.y = targets[i].y;
      r.onBase = !!targets[i].onBase;
      r.radius = targets[i].radius ?? BARRAGE.RADIUS;
      r.delay = (i / Math.max(1, n - 1)) * span + Math.random() * 0.08;
      r.t = 0;
    }
  }

  /** Advances rockets; calls land(rocket) for each impact. */
  update(dt, land) {
    if (!this.active) return;
    this.time += dt;
    let live = 0;
    for (const r of this.rockets) {
      if (!r.active || r.landed) continue;
      live++;
      if (this.time < r.delay) continue;
      r.t += dt / BARRAGE.FALL_TIME;
      if (r.t >= 1) { r.t = 1; r.landed = true; land(r); }
    }
    if (live === 0) this.active = false;
  }

  /** Rocket height above the floor (world units), accelerating as it falls. */
  static height(t) { return 560 * (1 - t) * (1 - t); }

  clear() {
    this.active = false;
    for (const r of this.rockets) r.active = false;
  }
}

// ------------------------------------------------------------ Particles ----
// Struct-of-arrays so a thousand particles cost almost nothing.

export class ParticlePool {
  constructor(size = CONFIG.MAX_PARTICLES) {
    this.size = size;
    this.x = new Float32Array(size);
    this.y = new Float32Array(size);
    this.z = new Float32Array(size);   // height above the floor
    this.vx = new Float32Array(size);
    this.vy = new Float32Array(size);
    this.vz = new Float32Array(size);
    this.life = new Float32Array(size);
    this.maxLife = new Float32Array(size);
    this.sizeArr = new Float32Array(size);
    this.grav = new Float32Array(size);
    this.color = new Uint8Array(size); // index into PARTICLE_COLORS
    this.cursor = 0;
    this.alive = 0;
  }

  emit(x, y, color, count, speed = 60, up = 80, life = 0.5, size = 2.4, z = -1, gravity = 420) {
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.size;   // ring buffer: oldest is recycled
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.35 + Math.random() * 0.65);
      this.x[i] = x;
      this.y[i] = y;
      this.z[i] = z >= 0 ? z : 4 + Math.random() * 6;
      this.vx[i] = Math.cos(a) * s;
      this.vy[i] = Math.sin(a) * s * 0.6;
      this.vz[i] = up * (0.5 + Math.random() * 0.8);
      this.maxLife[i] = this.life[i] = life * (0.6 + Math.random() * 0.6);
      this.sizeArr[i] = size * (0.6 + Math.random() * 0.8);
      this.grav[i] = gravity;
      this.color[i] = color;
    }
  }

  update(dt) {
    let alive = 0;
    for (let i = 0; i < this.size; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      this.x[i] += this.vx[i] * dt;
      this.y[i] += this.vy[i] * dt;
      this.vz[i] -= this.grav[i] * dt;
      this.z[i] += this.vz[i] * dt;
      if (this.z[i] < 0) { this.z[i] = 0; this.vz[i] *= -0.35; this.vx[i] *= 0.7; this.vy[i] *= 0.7; }
      alive++;
    }
    this.alive = alive;
  }

  clear() { this.life.fill(0); this.alive = 0; }
}

// ------------------------------------------------------- Shockwave rings ----

export class RingPool {
  constructor(size = CONFIG.MAX_RINGS) {
    this.items = [];
    for (let i = 0; i < size; i++) this.items.push({ active: false, x: 0, y: 0, r: 0, maxR: 0, life: 0, maxLife: 1, color: '#fff' });
    this.cursor = 0;
  }

  spawn(x, y, maxR, color = '#ffffff', life = 0.45) {
    const r = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.items.length;
    Object.assign(r, { active: true, x, y, r: maxR * 0.15, maxR, life, maxLife: life, color });
  }

  update(dt) {
    for (const r of this.items) {
      if (!r.active) continue;
      r.life -= dt;
      const t = 1 - r.life / r.maxLife;
      r.r = r.maxR * (0.15 + 0.85 * (1 - (1 - t) * (1 - t)));
      if (r.life <= 0) r.active = false;
    }
  }

  clear() { for (const r of this.items) r.active = false; }
}

// ------------------------------------------------------ Floating numbers ----

export class FloaterPool {
  constructor(size = CONFIG.MAX_FLOATERS) {
    this.items = [];
    for (let i = 0; i < size; i++) {
      this.items.push({ active: false, x: 0, y: 0, z: 0, text: '', color: '#fff', life: 0, maxLife: 1, size: 16 });
    }
    this.cursor = 0;
  }

  spawn(x, y, text, color = '#fff', size = 16, life = 0.9) {
    const f = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.items.length;
    f.active = true;
    f.x = x; f.y = y; f.z = 30;
    f.text = text; f.color = color; f.size = size;
    f.life = f.maxLife = life;
    return f;
  }

  update(dt) {
    for (const f of this.items) {
      if (!f.active) continue;
      f.life -= dt;
      f.z += 38 * dt;
      if (f.life <= 0) f.active = false;
    }
  }

  clear() { for (const f of this.items) f.active = false; }
}

// ------------------------------------------------------------- The world ----

function freshStats() {
  return { spawned: 0, fired: 0, defeated: 0, baseHits: 0, lost: 0, champions: 0, barrages: 0, bricks: 0 };
}

export function createWorld() {
  return {
    time: 0,
    units: new UnitPool(),
    gates: [],
    obstacles: [],
    base: new Base(100),
    cannon: new Cannon(),
    barrage: new Barrage(),
    particles: new ParticlePool(),
    rings: new RingPool(),
    floaters: new FloaterPool(),
    charge: 0,               // 0..100 gold Champion bar
    ult: 0,                  // 0..100 Rocket Barrage
    stats: freshStats(),
    shake: 0,
  };
}

export function resetWorld(world, baseHp, infinite = false) {
  world.time = 0;
  world.units.clear();
  world.gates = [];
  world.obstacles = [];
  world.base = new Base(baseHp, infinite);
  world.cannon = new Cannon();
  world.barrage.clear();
  world.particles.clear();
  world.rings.clear();
  world.floaters.clear();
  world.charge = 0;
  world.ult = 0;
  world.stats = freshStats();
  world.shake = 0;
}
