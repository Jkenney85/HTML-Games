// Crowd physics: steering, spatial-hash separation, combat (1-to-1 for normal
// units, plough-through for Champions), obstacles, gate triggers (blue and
// red), base damage, the defense line and rocket blasts. One call to step()
// advances the simulation by a fixed timestep.

import { CONFIG, WORLD, TEAM, CHAMPION, BARRAGE } from './config.js';

// ---------------------------------------------------------- Spatial hash ----
// Linked lists in typed arrays: head[cell] -> first unit id, next[id] -> next id.
// Rebuilding costs O(N) and each query only touches the neighbouring cells.

export class SpatialHash {
  constructor(width, height, cellSize, capacity) {
    this.cell = cellSize;
    this.inv = 1 / cellSize;
    // One spare row/column on each side so units slightly out of bounds still hash.
    this.cols = Math.ceil(width / cellSize) + 2;
    this.rows = Math.ceil(height / cellSize) + 2;
    this.head = new Int32Array(this.cols * this.rows);
    this.next = new Int32Array(capacity);
  }

  clear() { this.head.fill(-1); }

  cx(x) { const c = ((x * this.inv) | 0) + 1; return c < 0 ? 0 : c >= this.cols ? this.cols - 1 : c; }
  cy(y) { const r = ((y * this.inv) | 0) + 1; return r < 0 ? 0 : r >= this.rows ? this.rows - 1 : r; }

  insert(id, x, y) {
    const c = this.cy(y) * this.cols + this.cx(x);
    this.next[id] = this.head[c];
    this.head[c] = id;
  }
}

// -------------------------------------------------------------- Physics ----

const noop = () => {};
const BIG = CONFIG.CELL_SIZE * 0.5;   // radius above which a unit searches a wider window

export class Physics {
  constructor(world) {
    this.world = world;
    this.grid = new SpatialHash(WORLD.W, WORLD.L, CONFIG.CELL_SIZE, world.units.size);
    this.hooks = {
      onGatePass: noop,     // (gate, unit, clonesSpawned)   blue gates
      onGateShrink: noop,   // (gate, unit, removed)          red gates
      onClash: noop,        // (x, y, playerUnit, enemyUnit)
      onKill: noop,         // (unit, cause)  cause: 'clash' | 'blade' | 'blast' | 'gate'
      onBaseHit: noop,      // (unit, damage)
      onBreach: noop,       // (enemyUnit)
      onSpawn: noop,        // (unit) for clones
      onBump: noop,         // (obstacle, unit)
      onBlade: noop,        // (obstacle, unit, killed)
    };
    this.breachEnabled = true;
    this.surge = false;   // Victory Surge: every player unit rushes the ruined base
  }

  step(dt) {
    const w = this.world;
    const pool = w.units;
    const items = pool.items;
    const n = items.length;
    const base = w.base;
    const cannon = w.cannon;
    const response = Math.min(1, CONFIG.STEER_RESPONSE * dt);
    const minX = WORLD.TRACK_PAD;
    const maxX = WORLD.W - WORLD.TRACK_PAD;
    const obstacles = w.obstacles;

    // 1. Steering + integration ------------------------------------------
    for (let i = 0; i < n; i++) {
      const u = items[i];
      if (!u.active) continue;
      u.px = u.x; u.py = u.y;
      u.age += dt;
      if (u.hitFlash > 0) u.hitFlash -= dt * 5;
      if (u.cooldown > 0) u.cooldown -= dt;

      let dvx, dvy;
      if (u.team === TEAM.PLAYER && this.surge) {
        dvy = -u.speed * 2.6;
        const halfW = base.w * 0.3;
        const target = Math.min(base.x + halfW, Math.max(base.x - halfW, u.x));
        dvx = (target - u.x) * 2.5;
      } else if (u.team === TEAM.PLAYER) {
        dvy = -u.speed * (u.z > 0 ? CONFIG.LAUNCH_BOOST : 1);
        dvx = 0;
        if (u.y < CONFIG.BASE_HOMING_Y) {
          // Curve in toward the base the closer we get.
          const k = 1 - (u.y - base.frontY) / (CONFIG.BASE_HOMING_Y - base.frontY);
          const halfW = base.w * 0.42;
          const target = Math.min(base.x + halfW, Math.max(base.x - halfW, u.x));
          dvx = (target - u.x) * (1.2 + 3 * Math.max(0, k));
        }
      } else {
        dvy = u.speed;
        dvx = (cannon.x - u.x) * CONFIG.ENEMY_AIM;
        if (dvx > 30) dvx = 30; else if (dvx < -30) dvx = -30;
      }
      // Look ahead for bumpers and spinner hubs and veer around them, so
      // streams split smoothly instead of piling up against the pillar.
      for (let o = 0; o < obstacles.length && !this.surge; o++) {
        const ob = obstacles[o];
        const dx = u.x - ob.x;
        const ahead = u.team === TEAM.PLAYER ? u.y - ob.y : ob.y - u.y;   // >0 = obstacle is ahead
        const R = ob.r + u.radius + 3;
        if (ahead > 0 && ahead < R + 46 && Math.abs(dx) < R) {
          const side = dx !== 0 ? Math.sign(dx) : (u.id & 1 ? 1 : -1);
          dvx += side * u.speed * 0.9 * (1 - Math.abs(dx) / R);
        }
      }
      u.vx += (dvx - u.vx) * response;
      u.vy += (dvy - u.vy) * response;
      u.x += u.vx * dt;
      u.y += u.vy * dt;
      u.anim += dt * (6 + Math.abs(u.vy) * 0.06);
      // Launch arc out of the cannon (visual height only).
      if (u.z > 0 || u.vz > 0) {
        u.vz -= CONFIG.LAUNCH_GRAVITY * dt;
        u.z += u.vz * dt;
        if (u.z <= 0) { u.z = 0; u.vz = 0; }
      }
    }

    // 2. Rebuild the spatial hash ------------------------------------------
    const grid = this.grid;
    grid.clear();
    for (let i = 0; i < n; i++) {
      const u = items[i];
      if (u.active) grid.insert(i, u.x, u.y);
    }

    // 3. Separation (same team) and combat (opposite teams) ----------------
    const head = grid.head, next = grid.next, cols = grid.cols, rows = grid.rows;
    const slack = CONFIG.SEPARATION_SLACK;
    const relax = CONFIG.SEPARATION_RELAX;
    for (let i = 0; i < n; i++) {
      const a = items[i];
      if (!a.active) continue;
      const aBig = a.radius > BIG;
      const gx = grid.cx(a.x), gy = grid.cy(a.y);
      // Big units are wider than a cell, so they search a wider window and own
      // every pair they are part of; small-small pairs are owned by the lower id.
      const reach = aBig ? 3 : 1;
      const x0 = Math.max(0, gx - reach), x1 = Math.min(cols - 1, gx + reach);
      const y0 = Math.max(0, gy - reach), y1 = Math.min(rows - 1, gy + reach);
      for (let cy = y0; cy <= y1 && a.active; cy++) {
        for (let cx = x0; cx <= x1 && a.active; cx++) {
          let j = head[cy * cols + cx];
          while (j !== -1) {
            const b = items[j];
            const nj = next[j];
            const bBig = b.radius > BIG;
            if (b.active && j !== i && (aBig === bBig ? j > i : aBig)) {
              const dx = b.x - a.x, dy = b.y - a.y;
              const rr = a.radius + b.radius;
              const d2 = dx * dx + dy * dy;
              if (a.team !== b.team) {
                if (d2 < rr * rr && !(a.cooldown > 0 && b.cooldown > 0)) {
                  this.clash(a, b, dx, dy, d2, rr);
                  if (!a.active) break;
                }
              } else {
                const sep = rr * slack;
                if (d2 < sep * sep && d2 > 1e-6) {
                  const d = Math.sqrt(d2);
                  const push = (sep - d) * relax / d;
                  const inv = 1 / (a.mass + b.mass);
                  const pa = push * b.mass * inv, pb = push * a.mass * inv;
                  a.x -= dx * pa; a.y -= dy * pa;
                  b.x += dx * pb; b.y += dy * pb;
                } else if (d2 <= 1e-6) {
                  // Exactly stacked: nudge apart deterministically.
                  a.x -= 0.5; b.x += 0.5;
                }
              }
            }
            j = nj;
          }
        }
      }
    }

    // 4. Obstacles -----------------------------------------------------------
    if (obstacles.length && !this.surge) this.collideObstacles(dt);

    // 5. Walls, gates, base and the defense line ---------------------------
    const gates = w.gates;
    for (let i = 0; i < n; i++) {
      const u = items[i];
      if (!u.active) continue;
      const r = u.radius;
      if (u.x < minX + r) { u.x = minX + r; if (u.vx < 0) u.vx = 0; }
      else if (u.x > maxX - r) { u.x = maxX - r; if (u.vx > 0) u.vx = 0; }

      if (u.team === TEAM.PLAYER) {
        for (let g = 0; g < gates.length && u.active && !this.surge; g++) {
          const gate = gates[g];
          if ((u.gateMask & gate.bit) !== 0 || !gate.contains(u.x, u.y, r)) continue;
          u.gateMask |= gate.bit;
          if (gate.bad) this.passRedGate(gate, u);
          else this.passBlueGate(gate, u);
        }
        if (!u.active) continue;
        // Reaching the base deals damage and despawns the unit.
        if (u.y <= base.frontY + r * 0.5) {
          this.hooks.onBaseHit(u, u.impact);
          pool.release(u);
        }
      } else if (this.breachEnabled && u.y >= WORLD.DEFENSE_Y) {
        this.hooks.onBreach(u);
        pool.release(u);
      } else if (u.y > WORLD.L + 20) {
        pool.release(u);
      }
    }
  }

  // ---------------------------------------------------------------- Gates ----

  passBlueGate(gate, u) {
    const pool = this.world.units;
    const champ = u.type === 'champion';
    const want = champ ? gate.championClones : gate.clones;
    const fan = CONFIG.GATE_SPAWN_FAN * (champ ? 2.2 : 1);
    const half = CONFIG.GATE_THICKNESS / 2;
    let made = 0;
    for (let c = 0; c < want; c++) {
      // Clones inherit the mask (including this gate) and appear just past it.
      const ox = (Math.random() - 0.5) * fan * (want > 1 ? 1.6 : 1) + (champ ? (c % 2 ? 1 : -1) * u.radius : 0);
      const x = Math.min(gate.x + gate.w / 2 - 2, Math.max(gate.x - gate.w / 2 + 2, u.x + ox));
      const y = gate.y - half - u.radius - Math.random() * 10;
      const clone = pool.spawn(TEAM.PLAYER, u.type, x, y, u.gateMask);
      if (!clone) break;
      if (champ) clone.hp = u.hp;     // a Champion clone keeps its parent's health
      clone.vx = ox * 2;
      clone.vy = u.vy;
      made++;
      this.hooks.onSpawn(clone);
    }
    if (made > 0) gate.flash = 1;
    if (gate.op === 'add' && !champ && made > 0) gate.recharge = CONFIG.ADD_GATE_RECHARGE;
    this.hooks.onGatePass(gate, u, made);
  }

  passRedGate(gate, u) {
    const pool = this.world.units;
    gate.flash = 1;
    if (u.type === 'champion') {
      // Champions survive red gates but lose health instead.
      const before = u.hp;
      u.hp = gate.op === 'div' ? Math.max(1, Math.ceil(u.hp / gate.value)) : Math.max(1, u.hp - gate.value);
      u.hitFlash = 1;
      this.hooks.onGateShrink(gate, u, before - u.hp);
      return;
    }
    if (gate.consume()) {
      this.hooks.onGateShrink(gate, u, 1);
      this.hooks.onKill(u, 'gate');
      pool.release(u);
    }
  }

  // ------------------------------------------------------------ Obstacles ----

  collideObstacles(dt) {
    const w = this.world;
    const items = w.units.items;
    const n = items.length;
    const obstacles = w.obstacles;
    for (let o = 0; o < obstacles.length; o++) {
      const ob = obstacles[o];
      const scale = ob.appear;
      const hubR = ob.r * scale;
      const reach = ob.reach * scale;
      const cos = [], sin = [];
      if (ob.kind === 'spinner') {
        for (let k = 0; k < ob.arms; k++) {
          const a = ob.angle + (k * Math.PI * 2) / ob.arms;
          cos.push(Math.cos(a)); sin.push(Math.sin(a));
        }
      }
      for (let i = 0; i < n; i++) {
        const u = items[i];
        if (!u.active) continue;
        const dx = u.x - ob.x, dy = u.y - ob.y;
        const lim = reach + u.radius + ob.armWidth;
        if (dx > lim || dx < -lim || dy > lim || dy < -lim) continue;
        const d2 = dx * dx + dy * dy;

        // Pillar / hub: push out and slide around it.
        const R = hubR + u.radius;
        if (d2 < R * R) {
          const d = Math.sqrt(d2) || 0.001;
          const nx = dx / d, ny = dy / d;
          u.x = ob.x + nx * R;
          u.y = ob.y + ny * R;
          const vn = u.vx * nx + u.vy * ny;
          if (vn < 0) {
            u.vx -= vn * nx * 1.3;
            u.vy -= vn * ny * 1.3;
          }
          // Tangential slip so units flow around instead of sticking.
          const side = nx !== 0 ? Math.sign(nx) : 1;
          u.vx += side * 120 * dt;
          if (ob.kind === 'bumper' && ob.bump < 0.6) { ob.bump = 1; this.hooks.onBump(ob, u); }
          continue;
        }

        if (ob.kind !== 'spinner') continue;
        // Arms: capsule segments from the hub out to len.
        for (let k = 0; k < ob.arms; k++) {
          const t = dx * cos[k] + dy * sin[k];            // distance along the arm
          if (t < hubR * 0.5 || t > ob.len * scale + u.radius) continue;
          const dist = -dx * sin[k] + dy * cos[k];        // signed distance from the arm
          const lim2 = ob.armWidth + u.radius;
          if (dist >= lim2 || dist <= -lim2) continue;
          const side = dist >= 0 ? 1 : -1;
          // Arm normal (perpendicular, in the direction of positive rotation).
          const nx = -sin[k], ny = cos[k];
          const sweeping = Math.sign(ob.omega) === side;   // the arm is moving into the unit
          if (ob.lethal && u.type !== 'champion') {
            this.hooks.onBlade(ob, u, true);
            this.hooks.onKill(u, 'blade');
            w.units.release(u);
            break;
          }
          // Knock: push clear of the arm and take on the arm's tangential speed.
          u.x += nx * side * (lim2 - Math.abs(dist));
          u.y += ny * side * (lim2 - Math.abs(dist));
          if (sweeping) {
            const tip = Math.abs(ob.omega) * t * 1.25 + 40;
            u.vx = u.vx * 0.25 + nx * side * tip;
            u.vy = u.vy * 0.25 + ny * side * tip;
          }
          if (u.cooldown <= 0) {
            u.cooldown = 0.3;
            if (ob.lethal) { u.hp = Math.max(1, u.hp - CHAMPION.BLADE_DAMAGE); u.hitFlash = 1; }
            this.hooks.onBlade(ob, u, false);
          }
          break;
        }
      }
    }
  }

  // ---------------------------------------------------------------- Combat ----

  clash(a, b, dx, dy, d2, rr) {
    const player = a.team === TEAM.PLAYER ? a : b;
    const enemy = a.team === TEAM.PLAYER ? b : a;
    a.hp -= b.damage;
    b.hp -= a.damage;
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    this.hooks.onClash(x, y, player, enemy);
    const pool = this.world.units;
    const aDead = a.hp <= 0, bDead = b.hp <= 0;
    if (aDead) { this.hooks.onKill(a, 'clash'); pool.release(a); } else a.hitFlash = 1;
    if (bDead) { this.hooks.onKill(b, 'clash'); pool.release(b); } else b.hitFlash = 1;
    if (!aDead && !bDead) {
      // Both survived (big vs big): bounce apart and ignore each other briefly.
      a.cooldown = b.cooldown = CONFIG.CLASH_COOLDOWN;
      const d = Math.sqrt(d2) || 0.001;
      const overlap = rr - d;
      const inv = 1 / (a.mass + b.mass);
      const nx = dx / d, ny = dy / d;
      a.x -= nx * overlap * b.mass * inv; a.y -= ny * overlap * b.mass * inv;
      b.x += nx * overlap * a.mass * inv; b.y += ny * overlap * a.mass * inv;
      a.vy *= 0.4; b.vy *= 0.4;
    }
  }

  /** Rocket shockwave: damages enemies within radius. Returns enemies destroyed. */
  explode(x, y, radius = BARRAGE.RADIUS) {
    const pool = this.world.units;
    let kills = 0;
    for (const u of pool.items) {
      if (!u.active || u.team !== TEAM.ENEMY) continue;
      const dx = u.x - x, dy = u.y - y;
      const R = radius + u.radius;
      const d2 = dx * dx + dy * dy;
      if (d2 > R * R) continue;
      u.hp -= BARRAGE.BLAST_DAMAGE;
      if (u.hp <= 0) {
        this.hooks.onKill(u, 'blast');
        pool.release(u);
        kills++;
      } else {
        // Survivors get flung away from the blast.
        const d = Math.sqrt(d2) || 1;
        u.vx += (dx / d) * 160;
        u.vy += (dy / d) * 160;
        u.hitFlash = 1;
      }
    }
    return kills;
  }
}
