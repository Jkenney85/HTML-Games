// 2.5D renderer. World space is a flat W x L lane; we project it onto the
// screen with a foreshortened, angled-overhead perspective: the far end (enemy
// base) is narrower and compressed, the near end (cannon) full size.
//
// Units are pre-rendered into sprite frames on resize, so a crowd of hundreds
// costs one drawImage each per frame.

import { WORLD, CONFIG, COLORS, TEAM, UNIT_TYPES, BARRAGE, THEMES, DEFAULT_THEME, CANNON_TRIM } from './config.js';
import { Barrage } from './entities.js';

const W = WORLD.W, L = WORLD.L;
const FRAMES = 8;
const PARTICLE_COLORS = [];
export const PC = { PLAYER: 0, ENEMY: 1, WHITE: 2, GATE: 3, GOLD: 4, PLAYER_LIGHT: 5, ENEMY_LIGHT: 6,
  SMOKE: 7, FIRE: 8, BUMPER: 9, RED: 10, DUST: 11, SPARK: 12, BRICK: 13, SNOW: 14 };

function refreshParticleColors() {
  PARTICLE_COLORS.length = 0;
  PARTICLE_COLORS.push(COLORS.player, COLORS.enemy, '#ffffff', COLORS.gateMul, '#ffd25a', COLORS.playerLight,
    COLORS.enemyLight, 'rgba(120,110,130,0.55)', '#ff8a2a', COLORS.bumperLight, COLORS.gateBad,
    COLORS.snow ? '#ffffff' : '#d9c2a0', '#fff3b0', COLORS.brick, '#ffffff');
}
refreshParticleColors();

const shadowA = (a) => `rgba(${COLORS.shadow},${a})`;

/**
 * Switch the live palette to a theme: canvas colours (COLORS) and the UI's
 * CSS variables. Call Renderer.rebuild() afterwards to refresh cached art.
 */
export function applyTheme(id) {
  const theme = THEMES[id] || THEMES[DEFAULT_THEME];
  for (const k of Object.keys(COLORS)) delete COLORS[k];
  Object.assign(COLORS, theme.palette);
  refreshParticleColors();
  const root = document.documentElement.style;
  root.setProperty('--player', COLORS.player);
  root.setProperty('--player-dark', COLORS.playerDark);
  root.setProperty('--player-light', COLORS.playerLight);
  root.setProperty('--enemy', COLORS.enemy);
  root.setProperty('--enemy-dark', COLORS.enemyDark);
  root.setProperty('--page-bg', theme.ui.bg);
  root.setProperty('--ink', theme.ui.ink);
  root.setProperty('--ink-soft', theme.ui.inkSoft);
  root.setProperty('--card', theme.ui.card);
  document.documentElement.dataset.theme = id;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', COLORS.bgTop);
  return theme;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.dpr = 1;
    this.cssW = 0; this.cssH = 0;
    this.a = CONFIG.PERSPECTIVE_TOP_SCALE;   // scale at the far end
    this.F1 = this.a + (1 - this.a) / 2;     // integral of the scale from 0..1
    this.sprites = null;
    this.bg = document.createElement('canvas');
    this.drawList = [];
    this.insets = { top: 0, bottom: 0 };
    this.time = 0;
    this.probe = null;
    this.props = [];
    this.badges = [];   // flat [hp, maxHp, x, y, scale, team, ...] for HP badges
    this.snow = [];     // screen-space snowflakes (Arctic theme)
  }

  /** Re-render cached art after a theme change. */
  rebuild() {
    if (!this.k) return;
    this.buildSprites();
    this.buildBackground();
    this.seedSnow();
  }

  seedSnow() {
    this.snow.length = 0;
    if (!COLORS.snow) return;
    const n = Math.round(Math.min(120, (this.cssW * this.cssH) / 6000));
    for (let i = 0; i < n; i++) {
      this.snow.push({ x: Math.random() * this.cssW, y: Math.random() * this.cssH,
        r: 0.8 + Math.random() * 2, v: 14 + Math.random() * 26, sway: Math.random() * Math.PI * 2 });
    }
  }

  // ------------------------------------------------------------- Layout ----

  readSafeAreas() {
    if (!this.probe) {
      this.probe = document.createElement('div');
      this.probe.style.cssText =
        'position:fixed;visibility:hidden;pointer-events:none;' +
        'padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
      document.body.appendChild(this.probe);
    }
    const cs = getComputedStyle(this.probe);
    this.insets.top = parseFloat(cs.paddingTop) || 0;
    this.insets.bottom = parseFloat(cs.paddingBottom) || 0;
  }

  resize() {
    this.readSafeAreas();
    const cssW = Math.max(1, window.innerWidth);
    const cssH = Math.max(1, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, CONFIG.MAX_DPR);
    this.cssW = cssW; this.cssH = cssH; this.dpr = dpr;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';

    // Space for the HUD at the top, headroom for the base (it stands above
    // the far end of the lane) and a little room below the cannon.
    // The lane fills only part of the screen width so units read bigger.
    const availW = Math.max(200, cssW - 24) * CONFIG.LANE_FILL;
    let k = Math.min(availW / W, 4.8);
    const hud = 86;
    const headroom = (base) => base * this.a * 0.95 * 1.45 + 44;  // fortress + towers + HP pill
    let top = this.insets.top + hud + headroom(64 * k);
    const bottom = this.insets.bottom + 70;   // bottom HUD: Champion bar + Rocket button
    let availH = Math.max(200, cssH - top - bottom);

    // k = CSS px per world unit at the near end. Fit width first, then fill
    // the height by adjusting how strongly the lane is foreshortened.
    let fore = availH / (L * this.F1 * k);
    if (fore < 0.42) {
      // Wide screens: height is the limit, so shrink k and recompute headroom.
      fore = 0.42;
      k = availH / (L * this.F1 * fore);
      top = this.insets.top + hud + headroom(64 * k);
      availH = Math.max(200, cssH - top - bottom);
      k = availH / (L * this.F1 * fore);
    }
    if (fore > 0.95) fore = 0.95;
    this.k = k;
    this.fore = fore;
    this.trackPx = L * this.F1 * k * fore;
    this.top = top + (availH - this.trackPx) * 0.5;
    this.cx = cssW / 2;
    this.heightK = 0.95;   // vertical (standing) world units -> px factor

    this.buildSprites();
    this.buildBackground();
    this.seedSnow();
  }

  /** Scale (0.58..1) at world depth y. */
  scaleAt(y) { return this.a + (1 - this.a) * (y / L); }

  /** Screen y (CSS px) of world depth y. */
  sy(y) {
    const t = y / L;
    const F = this.a * t + (1 - this.a) * t * t * 0.5;
    return this.top + (F / this.F1) * this.trackPx;
  }

  /** Screen x (CSS px) of world point (x, y). */
  sx(x, y) { return this.cx + (x - W / 2) * this.k * this.scaleAt(y); }

  /** CSS px per world unit horizontally at depth y. */
  pxPerUnit(y) { return this.k * this.scaleAt(y); }

  // ------------------------------------------------------------ Sprites ----

  buildSprites() {
    const res = this.k * this.dpr;   // device px per world unit at scale 1
    const sprites = { units: {}, shadow: null };
    for (const typeName of Object.keys(UNIT_TYPES)) {
      const r = UNIT_TYPES[typeName].radius;
      for (const team of [TEAM.PLAYER, TEAM.ENEMY]) {
        const frames = [];
        for (let f = 0; f < FRAMES; f++) frames.push(makeBotFrame(r, res, team, typeName, f));
        sprites.units[typeName + team] = frames;
      }
    }
    // Soft shadow ellipse.
    const sh = document.createElement('canvas');
    sh.width = 64; sh.height = 32;
    const g = sh.getContext('2d');
    const grad = g.createRadialGradient(32, 16, 2, 32, 16, 30);
    grad.addColorStop(0, shadowA(0.38));
    grad.addColorStop(1, shadowA(0));
    g.fillStyle = grad;
    g.scale(1, 0.5);
    g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill();
    sprites.shadow = sh;
    sprites.brick = makeBrickIcon(Math.ceil(22 * this.dpr));
    this.sprites = sprites;
  }

  // --------------------------------------------------------- Background ----

  buildBackground() {
    const c = this.bg;
    c.width = this.canvas.width; c.height = this.canvas.height;
    const g = c.getContext('2d');
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const cw = this.cssW, ch = this.cssH;

    // Sky / ground
    const sky = g.createLinearGradient(0, 0, 0, ch);
    sky.addColorStop(0, COLORS.bgTop);
    sky.addColorStop(1, COLORS.bgBottom);
    g.fillStyle = sky;
    g.fillRect(0, 0, cw, ch);

    // Soft decorative dunes / clouds behind the lane.
    g.fillStyle = COLORS.glow ? 'rgba(255,43,214,0.08)' : 'rgba(255,255,255,0.25)';
    for (let i = 0; i < 6; i++) {
      const x = (i / 5) * cw;
      g.beginPath();
      g.ellipse(x, this.sy(-40) + 10, cw * 0.18, 30, 0, 0, Math.PI * 2);
      g.fill();
    }

    const y0 = -30, y1 = L + 30;
    const pad = 12; // wall thickness (world units)
    const quad = (xa, ya, xb, yb, lift = 0) => {
      g.beginPath();
      g.moveTo(this.sx(xa, ya), this.sy(ya) - lift * this.scaleAt(ya));
      g.lineTo(this.sx(xb, ya), this.sy(ya) - lift * this.scaleAt(ya));
      g.lineTo(this.sx(xb, yb), this.sy(yb) - lift * this.scaleAt(yb));
      g.lineTo(this.sx(xa, yb), this.sy(yb) - lift * this.scaleAt(yb));
      g.closePath();
    };

    // Ground apron
    g.fillStyle = COLORS.ground;
    quad(-W * 3, y0 - 10, W * 4, y1 + 60);
    g.fill();
    // A soft darker verge beside the walls
    g.fillStyle = shadowA(0.07);
    quad(-pad - 30, y0 - 10, -pad, y1 + 60); g.fill();
    quad(W + pad, y0 - 10, W + pad + 30, y1 + 60); g.fill();

    // Lane surface
    const lane = g.createLinearGradient(0, this.sy(0), 0, this.sy(L));
    lane.addColorStop(0, COLORS.trackFar);
    lane.addColorStop(1, COLORS.trackNear);
    g.fillStyle = lane;
    quad(0, y0, W, y1);
    g.fill();

    // Depth stripes
    g.fillStyle = COLORS.trackStripe;
    for (let y = 0; y < L; y += 100) {
      quad(0, y, W, y + 50);
      g.fill();
    }
    // Neon floor grid
    if (COLORS.grid) {
      g.strokeStyle = COLORS.grid;
      g.lineWidth = 1;
      g.beginPath();
      for (let x = 0; x <= W; x += 25) { g.moveTo(this.sx(x, y0), this.sy(y0)); g.lineTo(this.sx(x, y1), this.sy(y1)); }
      for (let y = 0; y <= L; y += 40) { g.moveTo(this.sx(0, y), this.sy(y)); g.lineTo(this.sx(W, y), this.sy(y)); }
      g.stroke();
    }
    // Ice cracks / sheen
    if (COLORS.snow) {
      g.strokeStyle = 'rgba(255,255,255,0.7)';
      g.lineWidth = 1.2;
      g.beginPath();
      for (let i = 0; i < 14; i++) {
        let x = 15 + ((i * 97) % (W - 30)), y = 60 + ((i * 173) % 860);
        g.moveTo(this.sx(x, y), this.sy(y));
        for (let j = 0; j < 3; j++) { x += ((i * 7 + j * 13) % 30) - 15; y += 14 + j * 6; g.lineTo(this.sx(x, y), this.sy(y)); }
      }
      g.stroke();
    }
    // Centre guide dots
    g.fillStyle = COLORS.glow ? 'rgba(0,240,255,0.25)' : shadowA(0.12);
    for (let y = 40; y < L - 60; y += 40) {
      const s = this.scaleAt(y);
      g.beginPath();
      g.ellipse(this.sx(W / 2, y), this.sy(y), 2.2 * s * this.k, 1.3 * s * this.k, 0, 0, Math.PI * 2);
      g.fill();
    }

    // Side walls (extruded)
    const wallH = 10 * this.k * this.heightK;
    for (const side of [-1, 1]) {
      const xa = side < 0 ? -pad : W, xb = side < 0 ? 0 : W + pad;
      g.fillStyle = COLORS.wallSide;
      quad(xa, y0, xb, y1);
      g.fill();
      g.fillStyle = COLORS.wallTop;
      quad(xa, y0, xb, y1, wallH);
      if (COLORS.glow) { g.shadowColor = COLORS.wallTop; g.shadowBlur = 14; }
      g.fill();
      g.shadowBlur = 0;
    }

    // Defense line
    const dy = this.sy(WORLD.DEFENSE_Y);
    g.strokeStyle = COLORS.defense;
    g.globalAlpha = 0.75;
    g.lineWidth = 2.5 * this.scaleAt(WORLD.DEFENSE_Y);
    g.setLineDash([10, 8]);
    g.beginPath();
    g.moveTo(this.sx(0, WORLD.DEFENSE_Y), dy);
    g.lineTo(this.sx(W, WORLD.DEFENSE_Y), dy);
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = 1;

    // Cannon rail
    const ry = WORLD.CANNON_Y + 6;
    g.fillStyle = COLORS.rail;
    quad(CONFIG.CANNON_MARGIN - 18, ry - 4, W - CONFIG.CANNON_MARGIN + 18, ry + 6);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)';
    quad(CONFIG.CANNON_MARGIN - 18, ry - 4, W - CONFIG.CANNON_MARGIN + 18, ry - 1);
    g.fill();
  }

  // -------------------------------------------------------------- Frame ----

  render(world, alpha, dt) {
    this.time += dt;
    const ctx = this.ctx;
    const dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.bg, 0, 0);

    // Screen shake (breach / win bursts)
    let ox = 0, oy = 0;
    if (world.shake > 0) {
      ox = (Math.random() - 0.5) * world.shake * 8;
      oy = (Math.random() - 0.5) * world.shake * 8;
    }
    ctx.setTransform(dpr, 0, 0, dpr, ox * dpr, oy * dpr);

    this.drawGateFloors(ctx, world.gates, alpha);
    this.drawObstacleShadows(ctx, world.obstacles);
    this.drawRings(ctx, world.rings);
    this.drawReticles(ctx, world.barrage);
    this.drawBase(ctx, world.base);
    this.drawShadows(ctx, world.units, alpha);
    this.drawCrowd(ctx, world, alpha);
    this.drawCannon(ctx, world.cannon, alpha, world.charge);
    this.drawParticles(ctx, world.particles);
    this.drawRockets(ctx, world.barrage);
    this.drawBadges(ctx);
    this.drawFloaters(ctx, world.floaters);
    this.drawBaseHp(ctx, world.base);
    if (this.snow.length) this.drawSnow(ctx, dt);
  }

  drawSnow(ctx, dt) {
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    for (const f of this.snow) {
      f.y += f.v * dt;
      f.sway += dt;
      f.x += Math.sin(f.sway) * 10 * dt;
      if (f.y > this.cssH + 4) { f.y = -4; f.x = Math.random() * this.cssW; }
      ctx.moveTo(f.x + f.r, f.y);
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  /** Screen-space brick icons flying to the counter (CSS px coordinates). */
  drawFlyers(flyers) {
    if (!flyers.length) return;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const img = this.sprites.brick;
    for (const f of flyers) {
      const t = Math.min(1, f.t);
      const e = t * t * (3 - 2 * t);
      const x = f.x0 + (f.x1 - f.x0) * e;
      const y = f.y0 + (f.y1 - f.y0) * e - Math.sin(Math.PI * t) * f.arc;
      const size = (14 + Math.min(10, f.value * 2)) * (1 - 0.35 * t);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(f.spin * t);
      ctx.drawImage(img, -size / 2, -size * 0.35, size, size * 0.7);
      ctx.restore();
    }
  }

  // ---------------------------------------------------------- Pieces ----

  drawGateFloors(ctx, gates, alpha) {
    const th = CONFIG.GATE_THICKNESS;
    for (const g of gates) {
      if (g.hidden) continue;
      const x = g.px + (g.x - g.px) * alpha;
      const ya = g.y - th / 2, yb = g.y + th / 2;
      const color = gateColor(g);
      ctx.globalAlpha = 0.22 + g.flash * 0.3;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(this.sx(x - g.w / 2, ya), this.sy(ya));
      ctx.lineTo(this.sx(x + g.w / 2, ya), this.sy(ya));
      ctx.lineTo(this.sx(x + g.w / 2, yb), this.sy(yb));
      ctx.lineTo(this.sx(x - g.w / 2, yb), this.sy(yb));
      ctx.closePath();
      ctx.fill();
      // Oscillation track hint
      if (g.amp > 0) {
        ctx.globalAlpha = 0.12;
        ctx.fillRect(this.sx(g.clampX(g.baseX - g.amp) - g.w / 2, g.y), this.sy(g.y) - 1,
          (g.amp * 2 + g.w) * this.pxPerUnit(g.y), 2);
      }
    }
    ctx.globalAlpha = 1;
  }

  drawGatePanel(ctx, g, alpha) {
    const x = g.px + (g.x - g.px) * alpha;
    const s = this.scaleAt(g.y);
    const y = this.sy(g.y);
    const xl = this.sx(x - g.w / 2, g.y), xr = this.sx(x + g.w / 2, g.y);
    const h = CONFIG.GATE_HEIGHT * this.k * s * this.heightK;
    const color = gateColor(g);
    const post = Math.max(3, 4.5 * s * this.k);
    const glow = 0.5 + 0.5 * Math.sin(g.pulse * 4);
    // A recharging '+N' gate fades, then snaps back when ready again.
    const resting = g.op === 'add' && g.recharge > 0;
    if (resting) ctx.globalAlpha = 0.4 + 0.3 * (1 - g.recharge / CONFIG.ADD_GATE_RECHARGE);

    if (COLORS.gateStyle === 'laser') {
      // Neon: faint field crossed by glowing laser beams.
      ctx.fillStyle = hexA(color, 0.12 + g.flash * 0.25);
      ctx.fillRect(xl, y - h, xr - xl, h);
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      ctx.strokeStyle = hexA(color, 0.9);
      ctx.lineWidth = Math.max(1.2, 1.6 * s * this.k);
      ctx.beginPath();
      for (let i = 1; i <= 4; i++) {
        const ly = y - h * (i / 5) + Math.sin(this.time * 6 + i) * 1.2;
        ctx.moveTo(xl, ly); ctx.lineTo(xr, ly);
      }
      ctx.stroke();
      ctx.restore();
    } else if (COLORS.gateStyle === 'crystal') {
      // Arctic: faceted ice panel.
      const grad = ctx.createLinearGradient(xl, y - h, xr, y);
      grad.addColorStop(0, hexA('#ffffff', 0.55 + g.flash * 0.3));
      grad.addColorStop(0.5, hexA(color, 0.4 + g.flash * 0.3));
      grad.addColorStop(1, hexA(color, 0.2 + g.flash * 0.2));
      ctx.fillStyle = grad;
      ctx.fillRect(xl, y - h, xr - xl, h);
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const facets = Math.max(3, Math.round((xr - xl) / 22));
      for (let i = 0; i <= facets; i++) {
        const fx = xl + ((xr - xl) * i) / facets;
        ctx.moveTo(fx, y); ctx.lineTo(fx + (xr - xl) / facets / 2, y - h);
      }
      ctx.stroke();
    } else {
      // Translucent glass panel with drifting shimmer lines.
      const grad = ctx.createLinearGradient(0, y - h, 0, y);
      grad.addColorStop(0, hexA(color, 0.55 + g.flash * 0.35));
      grad.addColorStop(1, hexA(color, 0.18 + g.flash * 0.25));
      ctx.fillStyle = grad;
      ctx.fillRect(xl, y - h, xr - xl, h);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < 4; i++) {
        const ly = y - h * (i / 4) + ((this.time * 12) % (h / 4));
        ctx.moveTo(xl, ly); ctx.lineTo(xr, ly);
      }
      ctx.stroke();
    }

    // Frame + posts
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.8 + glow * 0.2;
    ctx.fillRect(xl - post / 2, y - h - post * 0.6, xr - xl + post, post);
    ctx.globalAlpha = 1;
    ctx.fillStyle = shade(color, -0.25);
    ctx.fillRect(xl - post / 2, y - h, post, h);
    ctx.fillRect(xr - post / 2, y - h, post, h);
    if (g.bad) {
      // Hazard chevrons along the top bar.
      ctx.fillStyle = '#2a2140';
      const step = Math.max(8, 12 * s * this.k);
      ctx.save();
      ctx.beginPath();
      ctx.rect(xl - post / 2, y - h - post * 0.6, xr - xl + post, post);
      ctx.clip();
      for (let x = xl - step; x < xr + step; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, y - h - post * 0.6);
        ctx.lineTo(x + step * 0.5, y - h - post * 0.6);
        ctx.lineTo(x + step * 0.5 - post, y - h + post * 0.4);
        ctx.lineTo(x - post, y - h + post * 0.4);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Label
    const fs = Math.max(11, 22 * s * this.k * (1 + g.flash * 0.25));
    ctx.font = `900 ${fs}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(2, fs * 0.16);
    ctx.strokeStyle = shade(color, -0.45);
    ctx.lineJoin = 'round';
    ctx.strokeText(g.label, (xl + xr) / 2, y - h * 0.52);
    ctx.fillStyle = COLORS.gateText;
    ctx.fillText(g.label, (xl + xr) / 2, y - h * 0.52);    ctx.globalAlpha = 1;
  }

  drawBase(ctx, base) {
    const k = this.k, hk = this.heightK;
    const shake = base.shake * 2.5;
    const bx = base.x + (Math.random() - 0.5) * shake;
    const front = base.frontY, back = base.y - base.depth / 2;
    const halfW = base.w / 2;
    const H = 64 * (1 - 0.62 * base.ruin);   // world units tall; collapses into ruins
    const sF = this.scaleAt(front), sB = this.scaleAt(back);
    const geo = {
      fy: this.sy(front), by: this.sy(back),
      fl: this.sx(bx - halfW, front), fr: this.sx(bx + halfW, front),
      bl: this.sx(bx - halfW, back), br: this.sx(bx + halfW, back),
      hF: H * k * sF * hk, hB: H * k * sB * hk, sF,
    };
    const { fy, fl, fr, hF } = geo;

    // Ground shadow
    ctx.fillStyle = shadowA(0.18);
    ctx.beginPath();
    ctx.ellipse((fl + fr) / 2, fy + 3, (fr - fl) * 0.6, 9 * sF * k, 0, 0, Math.PI * 2);
    ctx.fill();

    if (base.ruin > 0) this.drawRuins(ctx, geo, base);
    else if (COLORS.baseStyle === 'pyramid') this.drawPyramid(ctx, geo);
    else if (COLORS.baseStyle === 'neon') this.drawNeonBase(ctx, geo);
    else this.drawFortress(ctx, geo);

    // Hit flash
    if (base.flash > 0 && base.ruin === 0) {
      ctx.globalAlpha = base.flash * 0.45;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(fl, fy - hF, fr - fl, hF);
      ctx.globalAlpha = 1;
    }
    this.baseAnchor = { x: (fl + fr) / 2, y: fy - 64 * k * sF * hk * 1.25 - (fr - fl) * 0.12 };
  }

  baseFaces(ctx, { fy, by, fl, fr, bl, br, hF, hB }, top, front, frontDark) {
    ctx.fillStyle = top;
    ctx.beginPath();
    ctx.moveTo(fl, fy - hF); ctx.lineTo(fr, fy - hF);
    ctx.lineTo(br, by - hB); ctx.lineTo(bl, by - hB);
    ctx.closePath(); ctx.fill();
    const grad = ctx.createLinearGradient(0, fy - hF, 0, fy);
    grad.addColorStop(0, front);
    grad.addColorStop(1, frontDark);
    ctx.fillStyle = grad;
    ctx.fillRect(fl, fy - hF, fr - fl, hF);
  }

  drawDoor(ctx, { fy, fl, fr, hF }, color) {
    const dw = (fr - fl) * 0.26, dh = hF * 0.62;
    const dx = (fl + fr) / 2 - dw / 2;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(dx, fy);
    ctx.lineTo(dx, fy - dh + dw / 2);
    ctx.arc(dx + dw / 2, fy - dh + dw / 2, dw / 2, Math.PI, 0);
    ctx.lineTo(dx + dw, fy);
    ctx.closePath(); ctx.fill();
  }

  drawFortress(ctx, geo) {
    const { fy, fl, fr, hF } = geo;
    this.baseFaces(ctx, geo, COLORS.baseTop, COLORS.base, COLORS.baseDark);

    // Battlements
    const n = 7, bw = (fr - fl) / (n * 2 - 1);
    ctx.fillStyle = COLORS.base;
    for (let i = 0; i < n; i++) ctx.fillRect(fl + i * bw * 2, fy - hF - bw * 0.9, bw, bw * 0.9);
    ctx.fillStyle = COLORS.baseTop;
    for (let i = 0; i < n; i++) ctx.fillRect(fl + i * bw * 2, fy - hF - bw * 0.9, bw, bw * 0.25);

    this.drawDoor(ctx, geo, '#3a1f2a');

    // Emblem: a hollow diamond
    const ex = (fl + fr) / 2, ey = fy - hF * 0.86, es = hF * 0.13;
    ctx.strokeStyle = COLORS.baseTop;
    ctx.lineWidth = Math.max(2, es * 0.35);
    ctx.beginPath();
    ctx.moveTo(ex, ey - es); ctx.lineTo(ex + es, ey); ctx.lineTo(ex, ey + es); ctx.lineTo(ex - es, ey);
    ctx.closePath(); ctx.stroke();

    // Side towers
    for (const tx of [fl, fr]) {
      const tw = (fr - fl) * 0.12;
      ctx.fillStyle = COLORS.baseDark;
      ctx.fillRect(tx - tw / 2, fy - hF * 1.25, tw, hF * 1.25);
      ctx.fillStyle = COLORS.base;
      ctx.fillRect(tx - tw / 2, fy - hF * 1.25, tw, tw * 0.5);
      ctx.fillStyle = COLORS.baseTop;
      ctx.beginPath();
      ctx.moveTo(tx - tw * 0.65, fy - hF * 1.25);
      ctx.lineTo(tx, fy - hF * 1.25 - tw * 0.9);
      ctx.lineTo(tx + tw * 0.65, fy - hF * 1.25);
      ctx.closePath(); ctx.fill();
    }
  }

  /** Desert Temple: a stepped golden pyramid. */
  drawPyramid(ctx, geo) {
    const { fy, fl, fr, hF } = geo;
    const cx = (fl + fr) / 2, full = fr - fl;
    const tiers = 4, th = (hF * 1.35) / tiers;
    for (let i = 0; i < tiers; i++) {
      const w = full * (1 - i * 0.2), y = fy - i * th;
      const lip = th * 0.28;
      const grad = ctx.createLinearGradient(0, y - th, 0, y);
      grad.addColorStop(0, COLORS.base);
      grad.addColorStop(1, COLORS.baseDark);
      ctx.fillStyle = grad;
      ctx.fillRect(cx - w / 2, y - th, w, th);
      ctx.fillStyle = COLORS.baseTop;
      ctx.fillRect(cx - w / 2, y - th, w, lip);
      // Block seams
      ctx.strokeStyle = 'rgba(90,50,10,0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = cx - w / 2 + w / 6; x < cx + w / 2; x += w / 6) { ctx.moveTo(x, y - th + lip); ctx.lineTo(x, y); }
      ctx.stroke();
    }
    // Capstone
    const capY = fy - tiers * th;
    ctx.fillStyle = '#fff3b0';
    ctx.beginPath();
    ctx.moveTo(cx - full * 0.12, capY); ctx.lineTo(cx, capY - th * 1.2); ctx.lineTo(cx + full * 0.12, capY);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath();
    ctx.moveTo(cx - full * 0.12, capY); ctx.lineTo(cx, capY - th * 1.2); ctx.lineTo(cx - full * 0.02, capY);
    ctx.closePath(); ctx.fill();
    this.drawDoor(ctx, { ...geo, hF: th * 1.4 }, '#2a1608');
  }

  /** Neon Cyber: an obsidian block outlined in glowing magenta. */
  drawNeonBase(ctx, geo) {
    const { fy, by, fl, fr, bl, br, hF, hB } = geo;
    this.baseFaces(ctx, geo, '#1d0a26', COLORS.base, COLORS.baseDark);
    ctx.save();
    ctx.shadowColor = COLORS.baseTop;
    ctx.shadowBlur = 12;
    ctx.strokeStyle = COLORS.baseTop;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.rect(fl, fy - hF, fr - fl, hF);
    ctx.moveTo(fl, fy - hF); ctx.lineTo(bl, by - hB); ctx.lineTo(br, by - hB); ctx.lineTo(fr, fy - hF);
    ctx.stroke();
    // Circuit lines on the face
    ctx.strokeStyle = 'rgba(0,240,255,0.7)';
    ctx.lineWidth = 1.2;
    ctx.shadowColor = '#00f0ff';
    ctx.beginPath();
    for (let i = 1; i < 4; i++) {
      const y = fy - hF * (i / 4);
      ctx.moveTo(fl + 6, y); ctx.lineTo(fl + (fr - fl) * 0.3, y); ctx.lineTo(fl + (fr - fl) * 0.34, y - 4);
      ctx.moveTo(fr - 6, y); ctx.lineTo(fr - (fr - fl) * 0.3, y); ctx.lineTo(fr - (fr - fl) * 0.34, y - 4);
    }
    ctx.stroke();
    ctx.restore();
    this.drawDoor(ctx, geo, '#ff2bd6');
    this.drawDoor(ctx, { ...geo, fl: geo.fl + (fr - fl) * 0.02, fr: geo.fr - (fr - fl) * 0.02, hF: hF * 0.92 }, '#05030c');
  }

  /** A defeated base: a broken, jagged stump with scattered rubble. */
  drawRuins(ctx, geo, base) {
    const { fy, fl, fr, hF } = geo;
    const w = fr - fl;
    const front = shade(COLORS.base, -0.25), dark = shade(COLORS.baseDark, -0.3);
    const grad = ctx.createLinearGradient(0, fy - hF, 0, fy);
    grad.addColorStop(0, front);
    grad.addColorStop(1, dark);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(fl, fy);
    const teeth = 9;
    for (let i = 0; i <= teeth; i++) {
      const x = fl + (w * i) / teeth;
      const jag = ((i * 37) % 7) / 7;   // deterministic jagged top
      ctx.lineTo(x, fy - hF * (0.55 + jag * 0.6));
    }
    ctx.lineTo(fr, fy);
    ctx.closePath();
    ctx.fill();
    // Cracks
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(fl + w * 0.3, fy - hF * 0.8); ctx.lineTo(fl + w * 0.34, fy - hF * 0.4); ctx.lineTo(fl + w * 0.3, fy);
    ctx.moveTo(fl + w * 0.7, fy - hF * 0.9); ctx.lineTo(fl + w * 0.66, fy - hF * 0.5); ctx.lineTo(fl + w * 0.72, fy - hF * 0.1);
    ctx.stroke();
    // Rubble
    ctx.fillStyle = COLORS.baseTop;
    for (let i = 0; i < 10; i++) {
      const rx = fl - w * 0.08 + ((i * 53) % 100) / 100 * w * 1.16;
      const rs = (3 + (i % 4)) * geo.sF * this.k;
      ctx.fillRect(rx, fy - rs * 0.6 + (i % 3), rs * 1.4, rs);
    }
    // Glow of the breach while the Victory Surge pours in
    if (base.ruin < 1 || base.flash > 0) {
      ctx.globalAlpha = 0.25 + base.flash * 0.3;
      ctx.fillStyle = COLORS.gold;
      ctx.beginPath(); ctx.ellipse((fl + fr) / 2, fy - hF * 0.3, w * 0.28, hF * 0.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  drawBaseHp(ctx, base) {
    if (!this.baseAnchor || base.ruin > 0) return;
    const { x, y } = this.baseAnchor;
    const w = Math.min(150, this.k * 120), h = 22;
    const top = y - h - 8;
    const pop = 1 + base.flash * 0.08;
    ctx.save();
    ctx.translate(x, top + h / 2);
    ctx.scale(pop, pop);
    roundRect(ctx, -w / 2, -h / 2, w, h, h / 2);
    ctx.fillStyle = 'rgba(40,24,48,0.78)';
    ctx.fill();
    if (!base.infinite) {
      const f = base.maxHp ? base.hp / base.maxHp : 0;
      roundRect(ctx, -w / 2 + 3, -h / 2 + 3, Math.max(0, (w - 6) * f), h - 6, (h - 6) / 2);
      ctx.fillStyle = COLORS.enemy;
      ctx.fill();
    }
    ctx.font = '800 13px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(base.infinite ? `\u221e  ${base.hits} hits` : `${Math.ceil(base.hp)}`, 0, 1);
    ctx.restore();
  }

  drawShadows(ctx, pool, alpha) {
    const img = this.sprites.shadow;
    const k = this.k;
    for (const u of pool.items) {
      if (!u.active) continue;
      const y = u.py + (u.y - u.py) * alpha;
      const x = u.px + (u.x - u.px) * alpha;
      const s = this.scaleAt(y);
      const w = u.radius * 3 * s * k, h = w * 0.45;
      ctx.drawImage(img, this.sx(x, y) - w / 2, this.sy(y) - h / 2, w, h);
    }
  }

  drawCrowd(ctx, world, alpha) {
    const list = this.drawList;
    list.length = 0;
    for (const u of world.units.items) {
      if (!u.active) continue;
      u._ry = u.py + (u.y - u.py) * alpha;
      list.push(u);
    }
    list.sort(byY);

    // Gates and obstacles are drawn in depth order with the crowd.
    const props = this.props;
    props.length = 0;
    for (const g of world.gates) if (!g.hidden) props.push(g);
    for (const o of world.obstacles) props.push(o);
    props.sort(byPropY);
    const drawProp = (p) => (p.kind ? this.drawObstacle(ctx, p, alpha) : this.drawGatePanel(ctx, p, alpha));
    let gi = 0;
    const res = this.k * this.dpr;
    const sprites = this.sprites.units;
    const badges = this.badges;
    badges.length = 0;
    for (let i = 0; i < list.length; i++) {
      const u = list[i];
      while (gi < props.length && props[gi].y < u._ry) drawProp(props[gi++]);
      const y = u._ry;
      const x = u.px + (u.x - u.px) * alpha;
      const s = this.scaleAt(y);
      const frames = sprites[u.type + u.team];
      const img = frames[(u.anim | 0) % FRAMES];
      const dw = (img.width / res) * s, dh = (img.height / res) * s;
      const sx = this.sx(x, y), sy = this.sy(y) - u.z * this.k * this.heightK * s;
      // Spawn pop-in
      const grow = u.age < 0.12 ? 0.5 + u.age / 0.24 : 1;
      ctx.drawImage(img, sx - (dw * grow) / 2, sy - dh * grow + dh * 0.08 * grow, dw * grow, dh * grow);
      if (u.radius > 9 || (u.hp < u.maxHp && u.maxHp > 2)) badges.push(u.hp, u.maxHp, sx, sy - dh * grow, s, u.team);
      if (u.hitFlash > 0) {
        ctx.globalAlpha = u.hitFlash * 0.6;
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(sx, sy - dh * 0.55, dw * 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    while (gi < props.length) drawProp(props[gi++]);
  }

  drawCannon(ctx, cannon, alpha, charge) {
    const x = cannon.px + (cannon.x - cannon.px) * alpha;
    const y = cannon.y;
    const s = this.scaleAt(y), k = this.k * s;
    const cx = this.sx(x, y), cy = this.sy(y);
    const r = Math.max(cannon.recoil, cannon.launch);
    const sqX = 1 + r * 0.18 + cannon.launch * 0.15, sqY = 1 - r * 0.22 - cannon.launch * 0.1;

    ctx.save();
    ctx.translate(cx, cy);
    // Gold aura when a Champion is ready.
    if (cannon.glow > 0.02) {
      const pulse = 0.75 + 0.25 * Math.sin(this.time * 7);
      const g = ctx.createRadialGradient(0, -22 * k, 4 * k, 0, -22 * k, 58 * k);
      g.addColorStop(0, `rgba(255,214,90,${0.75 * cannon.glow * pulse})`);
      g.addColorStop(1, 'rgba(255,214,90,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(0, -22 * k, 58 * k, 52 * k, 0, 0, Math.PI * 2); ctx.fill();
    }
    // Shadow
    ctx.fillStyle = shadowA(0.25);
    ctx.beginPath(); ctx.ellipse(0, 4 * k, 30 * k, 9 * k, 0, 0, Math.PI * 2); ctx.fill();

    // Carriage wheels
    ctx.fillStyle = '#1b2236';
    for (const wx of [-19, 19]) {
      ctx.beginPath(); ctx.ellipse(wx * k, 0, 7 * k, 7 * k, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#8a94b0';
      ctx.beginPath(); ctx.ellipse(wx * k, 0, 2.6 * k, 2.6 * k, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1b2236';
    }

    ctx.scale(sqX, sqY);
    // Body: rounded hopper
    roundRect(ctx, -22 * k, -26 * k, 44 * k, 26 * k, 9 * k);
    ctx.fillStyle = COLORS.cannon; ctx.fill();
    roundRect(ctx, -22 * k, -26 * k, 44 * k, 8 * k, 6 * k);
    ctx.fillStyle = '#3c4a6e'; ctx.fill();
    // Barrel
    const bl = (34 - r * 6) * k;
    roundRect(ctx, -9 * k, -26 * k - bl, 18 * k, bl + 4 * k, 6 * k);
    const bg = ctx.createLinearGradient(-9 * k, 0, 9 * k, 0);
    bg.addColorStop(0, '#3c4a6e'); bg.addColorStop(0.5, '#56658f'); bg.addColorStop(1, '#2a3550');
    ctx.fillStyle = bg; ctx.fill();
    // Barrel trim bands and muzzle ring: bronze -> silver -> gold -> neon (Cannon upgrade).
    const trim = CANNON_TRIM[cannon.trim] || COLORS.cannonAccent;
    ctx.fillStyle = trim;
    ctx.fillRect(-9 * k, -26 * k - bl * 0.45, 18 * k, 2.4 * k);
    if (cannon.trim !== 'bronze') ctx.fillRect(-9 * k, -26 * k - bl * 0.7, 18 * k, 2.4 * k);
    roundRect(ctx, -11 * k, -26 * k - bl - 2 * k, 22 * k, 7 * k, 3 * k);
    if (cannon.trim === 'neon') { ctx.shadowColor = trim; ctx.shadowBlur = 12; }
    ctx.fill();
    ctx.shadowBlur = 0;
    // Gold Champion charge strip built into the hopper.
    roundRect(ctx, -16 * k, -15 * k, 32 * k, 6 * k, 3 * k);
    ctx.fillStyle = '#1b2236'; ctx.fill();
    const f = Math.max(0, Math.min(1, charge / 100));
    if (f > 0) {
      roundRect(ctx, -15 * k, -14 * k, 30 * k * f, 4 * k, 2 * k);
      ctx.fillStyle = f >= 1 ? (Math.sin(this.time * 10) > 0 ? '#fff3b0' : COLORS.gold) : COLORS.gold;
      ctx.fill();
    }
    if (cannon.glow > 0.02) {
      // Muzzle ring turns gold too.
      ctx.globalAlpha = cannon.glow;
      const bl = (34 - r * 6) * k;
      roundRect(ctx, -11 * k, -26 * k - bl - 2 * k, 22 * k, 7 * k, 3 * k);
      ctx.fillStyle = COLORS.gold; ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // ------------------------------------------------------- Obstacles ----

  drawObstacleShadows(ctx, obstacles) {
    for (const o of obstacles) {
      const s = this.scaleAt(o.y) * o.appear;
      const rx = (o.kind === 'spinner' ? o.len : o.r * 1.3) * this.k * s;
      ctx.fillStyle = o.kind === 'spinner' ? shadowA(0.08) : shadowA(0.2);
      ctx.beginPath();
      ctx.ellipse(this.sx(o.x, o.y), this.sy(o.y) + 2, rx, rx * this.fore, 0, 0, Math.PI * 2);
      ctx.fill();
      if (o.kind === 'spinner' && o.lethal) {
        ctx.strokeStyle = 'rgba(255,61,94,0.35)';
        ctx.setLineDash([6, 5]);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  drawObstacle(ctx, o, alpha) {
    const s = this.scaleAt(o.y) * o.appear;
    if (s <= 0.01) return;
    const k = this.k;
    const cx = this.sx(o.x, o.y), cy = this.sy(o.y);
    if (o.kind === 'bumper') {
      const sq = 1 + o.bump * 0.18;
      const rx = o.r * k * s * sq, ry = rx * this.fore;
      const h = 30 * k * s * this.heightK / sq;
      // Body
      const g = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0);
      g.addColorStop(0, COLORS.bumperLight); g.addColorStop(0.45, COLORS.bumper); g.addColorStop(1, COLORS.bumperDark);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI);
      ctx.lineTo(cx - rx, cy - h);
      ctx.ellipse(cx, cy - h, rx, ry, 0, Math.PI, 0, true);
      ctx.closePath();
      ctx.fill();
      // Rubber rings
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = Math.max(1.5, 2.4 * k * s);
      for (const f of [0.35, 0.7]) {
        ctx.beginPath(); ctx.ellipse(cx, cy - h * f, rx, ry, 0, 0, Math.PI); ctx.stroke();
      }
      // Top
      ctx.fillStyle = o.bump > 0 ? '#f6e6ff' : COLORS.bumperLight;
      ctx.beginPath(); ctx.ellipse(cx, cy - h, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = COLORS.bumper;
      ctx.beginPath(); ctx.ellipse(cx, cy - h, rx * 0.45, ry * 0.45, 0, 0, Math.PI * 2); ctx.fill();
      return;
    }

    // Spinner: arms rotate in world space on the floor, raised slightly.
    const ang = o.prevAngle + (o.angle - o.prevAngle) * alpha;
    const lift = 8 * k * this.heightK;
    const armColor = o.lethal ? COLORS.saw : COLORS.paddle;
    const edge = o.lethal ? COLORS.hazard : '#5d4a86';
    for (let a = 0; a < o.arms; a++) {
      const th = ang + (a * Math.PI * 2) / o.arms;
      const ex = o.x + Math.cos(th) * o.len * o.appear, ey = o.y + Math.sin(th) * o.len * o.appear;
      const sx2 = this.sx(ex, ey), sy2 = this.sy(ey);
      const lw = o.armWidth * 2 * k * this.scaleAt((o.y + ey) / 2) * o.appear;
      // Side (extrusion) then top.
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(40,30,60,0.35)';
      ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(cx, cy - lift * s * 0.3); ctx.lineTo(sx2, sy2 - lift * 0.3 * this.scaleAt(ey)); ctx.stroke();
      ctx.strokeStyle = armColor;
      ctx.beginPath(); ctx.moveTo(cx, cy - lift * s); ctx.lineTo(sx2, sy2 - lift * this.scaleAt(ey)); ctx.stroke();
      ctx.strokeStyle = edge;
      ctx.lineWidth = Math.max(1, lw * 0.25);
      ctx.beginPath(); ctx.moveTo(cx, cy - lift * s); ctx.lineTo(sx2, sy2 - lift * this.scaleAt(ey)); ctx.stroke();
      if (o.lethal) {
        // Saw disc at the tip.
        const sr = 7 * k * this.scaleAt(ey) * o.appear;
        const tipY = sy2 - lift * this.scaleAt(ey);
        ctx.fillStyle = COLORS.sawDark;
        ctx.beginPath();
        for (let t = 0; t < 16; t++) {
          const aa = t * Math.PI / 8 + this.time * 20;
          const rr = t % 2 ? sr : sr * 1.35;
          ctx.lineTo(sx2 + Math.cos(aa) * rr, tipY + Math.sin(aa) * rr * this.fore);
        }
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = COLORS.saw;
        ctx.beginPath(); ctx.ellipse(sx2, tipY, sr * 0.55, sr * 0.55 * this.fore, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    // Hub
    const hr = o.r * k * s, hh = 16 * k * s * this.heightK;
    ctx.fillStyle = o.lethal ? '#4b2433' : '#4a3d6b';
    ctx.fillRect(cx - hr, cy - hh, hr * 2, hh);
    ctx.beginPath(); ctx.ellipse(cx, cy, hr, hr * this.fore, 0, 0, Math.PI); ctx.fill();
    ctx.fillStyle = o.lethal ? COLORS.hazard : '#b9a6d6';
    ctx.beginPath(); ctx.ellipse(cx, cy - hh, hr, hr * this.fore, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(cx, cy - hh, hr * 0.35, hr * 0.35 * this.fore, 0, 0, Math.PI * 2); ctx.fill();
  }

  // ------------------------------------------------- Barrage effects ----

  drawReticles(ctx, barrage) {
    if (!barrage.active) return;
    const k = this.k;
    for (const r of barrage.rockets) {
      if (!r.active || r.landed || barrage.time < r.delay - 0.35) continue;
      const s = this.scaleAt(r.y);
      const t = Math.max(0, r.t);
      const R = (r.radius || BARRAGE.RADIUS) * k * s * (1.5 - 0.5 * t);
      const x = this.sx(r.x, r.y), y = this.sy(r.y);
      const blink = 0.55 + 0.45 * Math.sin(this.time * 18);
      ctx.strokeStyle = COLORS.reticle;
      ctx.globalAlpha = 0.5 + 0.5 * blink;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(x, y, R, R * this.fore, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 0.18 + 0.15 * t;
      ctx.fillStyle = COLORS.reticle;
      ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.moveTo(x - R * 1.15, y); ctx.lineTo(x - R * 0.55, y);
      ctx.moveTo(x + R * 0.55, y); ctx.lineTo(x + R * 1.15, y);
      ctx.moveTo(x, y - R * this.fore * 1.15); ctx.lineTo(x, y - R * this.fore * 0.55);
      ctx.moveTo(x, y + R * this.fore * 0.55); ctx.lineTo(x, y + R * this.fore * 1.15);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  drawRockets(ctx, barrage) {
    if (!barrage.active) return;
    const k = this.k;
    for (const r of barrage.rockets) {
      if (!r.active || r.landed || barrage.time < r.delay) continue;
      const s = this.scaleAt(r.y);
      const z = Barrage.height(r.t);
      const x = this.sx(r.x, r.y), y = this.sy(r.y) - z * s * k * this.heightK;
      const L = 26 * k * s, Wd = 7 * k * s;
      ctx.save();
      ctx.translate(x, y);
      // Flame (above, since the rocket dives down)
      const fl = L * (0.6 + Math.random() * 0.4);
      const fg = ctx.createLinearGradient(0, -L * 0.5 - fl, 0, -L * 0.5);
      fg.addColorStop(0, 'rgba(255,138,42,0)'); fg.addColorStop(1, 'rgba(255,220,120,0.95)');
      ctx.fillStyle = fg;
      ctx.beginPath(); ctx.moveTo(-Wd * 0.6, -L * 0.5); ctx.lineTo(0, -L * 0.5 - fl); ctx.lineTo(Wd * 0.6, -L * 0.5); ctx.fill();
      // Fins
      ctx.fillStyle = COLORS.enemyDark;
      ctx.beginPath(); ctx.moveTo(-Wd, -L * 0.5); ctx.lineTo(-Wd * 0.5, -L * 0.15); ctx.lineTo(-Wd * 0.5, -L * 0.5); ctx.fill();
      ctx.beginPath(); ctx.moveTo(Wd, -L * 0.5); ctx.lineTo(Wd * 0.5, -L * 0.15); ctx.lineTo(Wd * 0.5, -L * 0.5); ctx.fill();
      // Body + nose
      roundRect(ctx, -Wd / 2, -L * 0.5, Wd, L * 0.8, Wd / 2);
      ctx.fillStyle = '#f4f1ff'; ctx.fill();
      ctx.fillStyle = COLORS.gold;
      ctx.fillRect(-Wd / 2, -L * 0.2, Wd, L * 0.12);
      ctx.fillStyle = COLORS.hazard;
      ctx.beginPath(); ctx.moveTo(-Wd / 2, L * 0.25); ctx.lineTo(0, L * 0.5); ctx.lineTo(Wd / 2, L * 0.25); ctx.fill();
      ctx.restore();
    }
  }

  drawRings(ctx, rings) {
    const k = this.k;
    for (const r of rings.items) {
      if (!r.active) continue;
      const s = this.scaleAt(r.y);
      const f = r.life / r.maxLife;
      const R = r.r * k * s;
      const x = this.sx(r.x, r.y), y = this.sy(r.y);
      ctx.globalAlpha = f * 0.35;
      ctx.fillStyle = r.color;
      ctx.beginPath(); ctx.ellipse(x, y, R, R * this.fore, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = f;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1.5, 5 * f * k * s);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------ HP badges ----

  drawBadges(ctx) {
    const b = this.badges;
    if (!b.length) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < b.length; i += 6) {
      const hp = Math.ceil(b[i]), max = b[i + 1], x = b[i + 2], y = b[i + 3], s = b[i + 4], team = b[i + 5];
      const champ = team === TEAM.PLAYER;
      const fs = Math.max(9, (champ ? 12 : 10) * s * Math.max(0.9, this.k));
      const w = fs * (String(hp).length * 0.62 + 1.3), h = fs * 1.35;
      const top = y - h - 2;
      roundRect(ctx, x - w / 2, top, w, h, h / 2);
      ctx.fillStyle = champ ? 'rgba(42,33,64,0.85)' : 'rgba(80,20,30,0.8)';
      ctx.fill();
      // HP fraction underline
      ctx.fillStyle = champ ? COLORS.gold : COLORS.enemyLight;
      ctx.fillRect(x - w / 2 + h * 0.4, top + h - 2.5, (w - h * 0.8) * Math.max(0, hp / max), 1.8);
      ctx.font = `900 ${fs}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      ctx.fillStyle = champ ? COLORS.goldLight : '#ffffff';
      ctx.fillText(String(hp), x, top + h * 0.47);
    }
  }

  drawParticles(ctx, p) {
    if (p.alive === 0) return;
    const k = this.k;
    let current = -1;
    for (let i = 0; i < p.size; i++) {
      const life = p.life[i];
      if (life <= 0) continue;
      if (p.color[i] !== current) { current = p.color[i]; ctx.fillStyle = PARTICLE_COLORS[current]; }
      const y = p.y[i];
      const s = this.scaleAt(y);
      const sz = p.sizeArr[i] * s * k * Math.min(1, life / p.maxLife[i] * 2);
      ctx.fillRect(this.sx(p.x[i], y) - sz / 2, this.sy(y) - p.z[i] * s * k * this.heightK - sz / 2, sz, sz);
    }
  }

  drawFloaters(ctx, pool) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const f of pool.items) {
      if (!f.active) continue;
      const s = this.scaleAt(f.y);
      const t = 1 - f.life / f.maxLife;
      const pop = t < 0.15 ? 0.6 + t / 0.15 * 0.5 : 1.1 - Math.min(0.1, (t - 0.15));
      const size = f.size * s * Math.max(0.8, this.k) * pop;
      ctx.globalAlpha = Math.min(1, f.life / f.maxLife * 2.5);
      ctx.font = `900 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      const x = this.sx(f.x, f.y), y = this.sy(f.y) - f.z * s * this.k;
      ctx.lineWidth = Math.max(2, size * 0.18);
      ctx.strokeStyle = 'rgba(30,20,40,0.75)';
      ctx.strokeText(f.text, x, y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, x, y);
    }
    ctx.globalAlpha = 1;
  }
}

// --------------------------------------------------------------- Helpers ----

function byY(a, b) { return a._ry - b._ry; }
function byPropY(a, b) { return a.y - b.y; }

function gateColor(g) {
  return g.bad ? COLORS.gateBad : g.op === 'mul' ? COLORS.gateMul : COLORS.gateAdd;
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => Math.max(0, Math.min(255, Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/**
 * One frame of the "pod" runner: a 3D-extruded capsule body with a visor,
 * stubby arms and swinging legs. Drawn once per frame index at device scale.
 */
function makeBotFrame(r, res, team, typeName, frame) {
  const pad = 2;
  const wU = r * 2.9, hU = r * 4.2;                // sprite box in world units
  const c = document.createElement('canvas');
  c.width = Math.max(4, Math.ceil(wU * res) + pad * 2);
  c.height = Math.max(4, Math.ceil(hU * res) + pad * 2);
  const g = c.getContext('2d');
  g.translate(pad, pad);
  g.scale(res, res);

  const isPlayer = team === TEAM.PLAYER;
  const champ = typeName === 'champion';
  const main = isPlayer ? COLORS.player : COLORS.enemy;
  const dark = isPlayer ? COLORS.playerDark : COLORS.enemyDark;
  const light = isPlayer ? COLORS.playerLight : COLORS.enemyLight;
  const ph = (frame / FRAMES) * Math.PI * 2;
  const swing = Math.sin(ph);
  const bob = Math.abs(Math.cos(ph)) * r * 0.22;

  const cx = wU / 2;
  const foot = hU - r * 0.15;
  const legLen = r * 0.95;
  const hip = foot - legLen;
  const bodyH = r * 2.35;
  const bodyTop = hip - bodyH + r * 0.35 - bob;
  const bw = r * 1.9;

  // Legs
  g.lineCap = 'round';
  g.strokeStyle = shade(dark, -0.25);
  g.lineWidth = r * 0.5;
  for (const side of [-1, 1]) {
    const a = swing * side * 0.55;
    g.beginPath();
    g.moveTo(cx + side * r * 0.38, hip - bob * 0.5);
    g.lineTo(cx + side * r * 0.38 + Math.sin(a) * legLen * 0.9, foot - Math.max(0, -Math.cos(a + 0.4) * r * 0.25));
    g.stroke();
  }

  // Extruded back of the body (gives the 3D feel)
  roundRect(g, cx - bw / 2 + r * 0.22, bodyTop + r * 0.18, bw, bodyH, bw / 2);
  g.fillStyle = dark;
  g.fill();

  // Body
  roundRect(g, cx - bw / 2, bodyTop, bw, bodyH, bw / 2);
  const grad = g.createLinearGradient(cx - bw / 2, 0, cx + bw / 2, 0);
  grad.addColorStop(0, light);
  grad.addColorStop(0.45, main);
  grad.addColorStop(1, dark);
  g.fillStyle = grad;
  g.fill();

  // Arms
  g.strokeStyle = dark;
  g.lineWidth = r * 0.38;
  for (const side of [-1, 1]) {
    const a = -swing * side * 0.6;
    const sx = cx + side * bw * 0.48, sy = bodyTop + bodyH * 0.5;
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(sx + side * r * 0.25 + Math.sin(a) * r * 0.3, sy + r * 0.6);
    g.stroke();
  }

  // Visor
  roundRect(g, cx - bw * 0.36, bodyTop + r * 0.45, bw * 0.72, r * 0.62, r * 0.3);
  g.fillStyle = COLORS.visor;
  g.fill();
  roundRect(g, cx - bw * 0.22, bodyTop + r * 0.6, bw * 0.3, r * 0.17, r * 0.08);
  g.fillStyle = isPlayer ? '#b8fbff' : '#ffe0a0';
  g.fill();

  // Specular highlight
  g.fillStyle = 'rgba(255,255,255,0.45)';
  g.beginPath();
  g.ellipse(cx - bw * 0.22, bodyTop + bodyH * 0.62, r * 0.14, r * 0.38, 0, 0, Math.PI * 2);
  g.fill();

  if (champ) {
    // Gold armour: shoulder plates, a helmet band over the visor and a crown.
    const gold = g.createLinearGradient(cx - bw / 2, 0, cx + bw / 2, 0);
    gold.addColorStop(0, COLORS.goldLight); gold.addColorStop(0.5, COLORS.gold); gold.addColorStop(1, COLORS.goldDark);
    g.fillStyle = gold;
    roundRect(g, cx - bw / 2 - r * 0.08, bodyTop + bodyH * 0.42, bw + r * 0.16, r * 0.34, r * 0.17);
    g.fill();
    roundRect(g, cx - bw * 0.42, bodyTop + r * 0.12, bw * 0.84, r * 0.3, r * 0.15);
    g.fill();
    g.beginPath();
    const crownBase = bodyTop + r * 0.16;
    g.moveTo(cx - bw * 0.34, crownBase);
    g.lineTo(cx - bw * 0.36, crownBase - r * 0.42);
    g.lineTo(cx - bw * 0.17, crownBase - r * 0.18);
    g.lineTo(cx, crownBase - r * 0.55);
    g.lineTo(cx + bw * 0.17, crownBase - r * 0.18);
    g.lineTo(cx + bw * 0.36, crownBase - r * 0.42);
    g.lineTo(cx + bw * 0.34, crownBase);
    g.closePath();
    g.fill();
    g.fillStyle = '#ff5ad0';
    g.beginPath(); g.arc(cx, crownBase - r * 0.12, r * 0.08, 0, Math.PI * 2); g.fill();
    // Belt buckle
    g.fillStyle = COLORS.gold;
    roundRect(g, cx - r * 0.2, bodyTop + bodyH * 0.78, r * 0.4, r * 0.22, r * 0.05);
    g.fill();
  } else if (typeName === 'armored') {
    // Steel helmet band and shoulder plates.
    const steel = g.createLinearGradient(cx - bw / 2, 0, cx + bw / 2, 0);
    steel.addColorStop(0, '#ffffff'); steel.addColorStop(0.5, '#c9d2de'); steel.addColorStop(1, '#7d8798');
    g.fillStyle = steel;
    roundRect(g, cx - bw * 0.5, bodyTop - r * 0.05, bw, r * 0.5, r * 0.25);
    g.fill();
    roundRect(g, cx - bw / 2 - r * 0.1, bodyTop + bodyH * 0.45, bw + r * 0.2, r * 0.3, r * 0.15);
    g.fill();
    g.fillStyle = '#7d8798';
    g.fillRect(cx - r * 0.06, bodyTop - r * 0.05, r * 0.12, r * 0.5);
  } else if (typeName === 'brute' || typeName === 'heavy' || typeName === 'giant') {
    // Bigger enemies: crest fins, plus a horned helmet (heavy) or spiked armour and a crown of horns (giant)
    if (typeName !== 'brute') {
      g.fillStyle = typeName === 'giant' ? '#2a2140' : '#5a4a6a';
      roundRect(g, cx - bw / 2 - r * 0.1, bodyTop + bodyH * 0.42, bw + r * 0.2, r * 0.32, r * 0.16);
      g.fill();
      g.fillStyle = '#f4ead8';
      for (const side of [-1, 1]) {
        g.beginPath();
        g.moveTo(cx + side * bw * 0.32, bodyTop + r * 0.2);
        g.quadraticCurveTo(cx + side * bw * 0.75, bodyTop - r * 0.1, cx + side * bw * 0.62, bodyTop - r * 0.62);
        g.lineTo(cx + side * bw * 0.46, bodyTop + r * 0.1);
        g.closePath();
        g.fill();
      }
    }
    if (typeName === 'giant') {
      g.fillStyle = '#ffd25a';
      for (const side of [-1, 1]) {
        g.beginPath(); g.arc(cx + side * bw * 0.52, bodyTop + bodyH * 0.58, r * 0.09, 0, Math.PI * 2); g.fill();
      }
    }
    g.fillStyle = isPlayer ? '#ffffff' : '#ffd25a';
    for (const side of (typeName === 'brute' ? [-1, 0, 1] : [0])) {
      g.beginPath();
      g.moveTo(cx + side * r * 0.45 - r * 0.18, bodyTop + r * 0.12);
      g.lineTo(cx + side * r * 0.55, bodyTop - r * (side === 0 ? 0.55 : 0.35));
      g.lineTo(cx + side * r * 0.45 + r * 0.18, bodyTop + r * 0.12);
      g.closePath();
      g.fill();
    }
  }
  return c;
}

/** A small orange brick icon (with mortar line and highlight). */
function makeBrickIcon(size) {
  const c = document.createElement('canvas');
  c.width = size; c.height = Math.ceil(size * 0.7);
  const g = c.getContext('2d');
  const w = c.width, h = c.height;
  roundRect(g, 1, 1, w - 2, h - 2, h * 0.18);
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#ffb15c'); grad.addColorStop(1, COLORS.brickDark);
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = 'rgba(90,40,0,0.55)';
  g.lineWidth = Math.max(1, size * 0.05);
  g.stroke();
  g.beginPath();
  g.moveTo(2, h * 0.5); g.lineTo(w - 2, h * 0.5);
  g.moveTo(w * 0.5, 2); g.lineTo(w * 0.5, h * 0.5);
  g.moveTo(w * 0.28, h * 0.5); g.lineTo(w * 0.28, h - 2);
  g.moveTo(w * 0.75, h * 0.5); g.lineTo(w * 0.75, h - 2);
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.45)';
  g.fillRect(w * 0.12, h * 0.16, w * 0.3, h * 0.12);
  return c;
}
