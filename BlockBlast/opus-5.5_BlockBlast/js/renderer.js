/**
 * renderer.js — everything visual.
 *   • Board: one HiDPI <canvas>, redrawn only when dirty or animating.
 *   • Tray: one small <canvas> per slot.
 *   • Drag piece: a fixed <canvas> moved with GPU transforms.
 *   • FX: full-viewport particle <canvas> + DOM text popups + flying gems.
 *   • HUD, power-up toolbar, toasts and the rescue banner.
 *   • Themes: each theme has its own block style, board and palette. The
 *     engine always stores CONFIG.COLORS values; they're mapped on screen.
 * It reads engine state but never mutates it.
 */

import { CONFIG } from './config.js';
import { OBSTACLE, ITEM, OBJECTIVE, MODE } from './engine.js';
import { mulberry32, hashString } from './shapes.js';

/* ---------- Small helpers ---------- */

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInCubic = (t) => t * t * t;
const easeOutBack = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

function hexToRgb(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = [...h].map((x) => x + x).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Mix a hex colour toward white (amt > 0) or black (amt < 0). Returns rgb(). */
function shade(hex, amt) {
  const t = amt > 0 ? 255 : 0;
  const a = Math.abs(amt);
  const [r, g, b] = hexToRgb(hex);
  return `rgb(${Math.round(r + (t - r) * a)},${Math.round(g + (t - g) * a)},${Math.round(b + (t - b) * a)})`;
}

/** Same as shade() but returns #hex (so results can be shaded again). */
function shadeHex(hex, amt) {
  const t = amt > 0 ? 255 : 0;
  const a = Math.abs(amt);
  return '#' + hexToRgb(hex).map((v) => Math.round(v + (t - v) * a).toString(16).padStart(2, '0')).join('');
}

function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function poly(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.closePath();
  ctx.fill();
}

function makeCanvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

const fmt = (n) => Math.round(n).toLocaleString();

/* =================================================================
 * Block sprite factories — one per theme style.
 * Each returns { canvas, pad }: `pad` is how far (as a fraction of the
 * block size) the art spills outside the cell, e.g. for glow or shadow.
 * ================================================================= */

function makeJewelBlock(color, px) {
  const c = makeCanvas(px);
  const g = c.getContext('2d');
  const r = px * 0.16;
  const b = Math.max(1, px * 0.13);

  g.save();
  roundRect(g, 0, 0, px, px, r);
  g.clip();
  g.fillStyle = color;
  g.fillRect(0, 0, px, px);

  g.fillStyle = shade(color, 0.42);
  poly(g, [0, 0, px, 0, px - b, b, b, b]);
  g.fillStyle = shade(color, 0.2);
  poly(g, [0, 0, b, b, b, px - b, 0, px]);
  g.fillStyle = shade(color, -0.22);
  poly(g, [px, 0, px, px, px - b, px - b, px - b, b]);
  g.fillStyle = shade(color, -0.4);
  poly(g, [0, px, b, px - b, px - b, px - b, px, px]);

  const face = g.createLinearGradient(0, b, 0, px - b);
  face.addColorStop(0, shade(color, 0.14));
  face.addColorStop(1, shade(color, -0.1));
  g.fillStyle = face;
  g.fillRect(b, b, px - 2 * b, px - 2 * b);

  const gloss = g.createLinearGradient(0, b, 0, px * 0.55);
  gloss.addColorStop(0, 'rgba(255,255,255,0.38)');
  gloss.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gloss;
  roundRect(g, b * 1.15, b * 1.1, px - b * 2.3, px * 0.36, r * 0.45);
  g.fill();

  g.fillStyle = 'rgba(255,255,255,0.7)';
  roundRect(g, b * 1.35, b * 1.3, px * 0.14, px * 0.09, px * 0.045);
  g.fill();
  g.restore();

  g.strokeStyle = 'rgba(0,0,0,0.28)';
  g.lineWidth = Math.max(1, px * 0.025);
  roundRect(g, g.lineWidth / 2, g.lineWidth / 2, px - g.lineWidth, px - g.lineWidth, r);
  g.stroke();
  return { canvas: c, pad: 0 };
}

/** Carved wood: warm gradient, wavy grain, soft carved bevel. */
function makeWoodBlock(color, px) {
  const c = makeCanvas(px);
  const g = c.getContext('2d');
  const r = px * 0.14;
  const b = Math.max(1, px * 0.1);
  const rng = mulberry32(hashString(color));

  g.save();
  roundRect(g, 0, 0, px, px, r);
  g.clip();
  const base = g.createLinearGradient(0, 0, px, px);
  base.addColorStop(0, shade(color, 0.16));
  base.addColorStop(1, shade(color, -0.16));
  g.fillStyle = base;
  g.fillRect(0, 0, px, px);

  // Grain
  for (let i = 0; i < 8; i++) {
    const y0 = ((i + 0.3 + rng() * 0.4) / 8) * px;
    const amp = px * (0.012 + rng() * 0.03);
    const freq = 1.2 + rng() * 2;
    const ph = rng() * Math.PI * 2;
    g.strokeStyle = `rgba(55,25,6,${0.12 + rng() * 0.16})`;
    g.lineWidth = Math.max(0.6, px * (0.01 + rng() * 0.02));
    g.beginPath();
    for (let x = 0; x <= px; x += px / 16) {
      const y = y0 + Math.sin((x / px) * freq * Math.PI * 2 + ph) * amp;
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  if (rng() < 0.55) {
    g.strokeStyle = 'rgba(55,25,6,0.3)';
    g.lineWidth = Math.max(0.6, px * 0.02);
    g.beginPath();
    g.ellipse(px * (0.25 + rng() * 0.5), px * (0.3 + rng() * 0.4), px * 0.09, px * 0.05, 0, 0, Math.PI * 2);
    g.stroke();
  }

  // Carved bevel
  g.fillStyle = 'rgba(255,236,200,0.34)';
  g.fillRect(0, 0, px, b * 0.75);
  g.fillStyle = 'rgba(255,236,200,0.16)';
  g.fillRect(0, 0, b * 0.6, px);
  g.fillStyle = 'rgba(40,18,4,0.34)';
  g.fillRect(0, px - b, px, b);
  g.fillStyle = 'rgba(40,18,4,0.2)';
  g.fillRect(px - b * 0.7, 0, b * 0.7, px);
  g.strokeStyle = 'rgba(40,18,4,0.22)';
  g.lineWidth = Math.max(1, px * 0.025);
  roundRect(g, b, b, px - 2 * b, px - 2 * b, r * 0.5);
  g.stroke();
  g.restore();

  g.strokeStyle = 'rgba(35,16,4,0.55)';
  g.lineWidth = Math.max(1, px * 0.028);
  roundRect(g, g.lineWidth / 2, g.lineWidth / 2, px - g.lineWidth, px - g.lineWidth, r);
  g.stroke();
  return { canvas: c, pad: 0 };
}

/** Neon: dark glass body, luminous outline with outer bloom and a hot core line. */
function makeNeonBlock(color, px) {
  const pad = 0.26;
  const total = Math.round(px * (1 + 2 * pad));
  const o = (total - px) / 2;
  const c = makeCanvas(total);
  const g = c.getContext('2d');
  const r = px * 0.18;
  g.translate(o, o);

  g.fillStyle = rgba(color, 0.14);
  roundRect(g, 0, 0, px, px, r);
  g.fill();
  const inner = g.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px * 0.75);
  inner.addColorStop(0, rgba(color, 0.38));
  inner.addColorStop(1, rgba(color, 0));
  g.fillStyle = inner;
  g.fill();

  const lw = px * 0.085;
  g.shadowColor = color;
  g.shadowBlur = px * 0.35;
  g.strokeStyle = color;
  g.lineWidth = lw;
  roundRect(g, lw / 2, lw / 2, px - lw, px - lw, r);
  g.stroke();
  g.stroke();
  g.shadowBlur = 0;

  g.strokeStyle = 'rgba(255,255,255,0.82)';
  g.lineWidth = Math.max(1, px * 0.025);
  roundRect(g, lw, lw, px - 2 * lw, px - 2 * lw, r * 0.6);
  g.stroke();
  return { canvas: c, pad };
}

/** Matte ceramic: flat glaze, soft highlight, baked soft shadow, light speckle. */
function makeMatteBlock(color, px) {
  const pad = 0.16;
  const total = Math.round(px * (1 + 2 * pad));
  const o = (total - px) / 2;
  const c = makeCanvas(total);
  const g = c.getContext('2d');
  const r = px * 0.24;
  const rng = mulberry32(hashString(color) ^ 0x9e3779b9);
  g.translate(o, o);

  g.shadowColor = 'rgba(95,85,60,0.32)';
  g.shadowBlur = px * 0.14;
  g.shadowOffsetY = px * 0.06;
  g.fillStyle = color;
  roundRect(g, 0, 0, px, px, r);
  g.fill();
  g.shadowColor = 'transparent';

  g.save();
  roundRect(g, 0, 0, px, px, r);
  g.clip();
  const hi = g.createLinearGradient(0, 0, 0, px * 0.55);
  hi.addColorStop(0, 'rgba(255,255,255,0.34)');
  hi.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = hi;
  g.fillRect(0, 0, px, px);
  const lo = g.createLinearGradient(0, px * 0.6, 0, px);
  lo.addColorStop(0, 'rgba(60,50,30,0)');
  lo.addColorStop(1, 'rgba(60,50,30,0.14)');
  g.fillStyle = lo;
  g.fillRect(0, 0, px, px);
  g.fillStyle = 'rgba(255,255,255,0.22)';
  for (let i = 0; i < 9; i++) {
    g.beginPath();
    g.arc(rng() * px, rng() * px, Math.max(0.5, px * 0.012), 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  g.strokeStyle = 'rgba(255,255,255,0.4)';
  g.lineWidth = Math.max(1, px * 0.03);
  roundRect(g, px * 0.04, px * 0.04, px * 0.92, px * 0.92, r * 0.85);
  g.stroke();
  return { canvas: c, pad };
}

const BLOCK_FACTORIES = { jewel: makeJewelBlock, wood: makeWoodBlock, neon: makeNeonBlock, matte: makeMatteBlock };
const STYLE_PAD = { jewel: 0, wood: 0, neon: 0.26, matte: 0.16 };

/* ---------- Obstacle & gem sprites (shared by all themes) ---------- */

function makeIceSprite(px, thick) {
  const c = makeCanvas(px);
  const g = c.getContext('2d');
  const r = px * 0.16;

  g.save();
  roundRect(g, 0, 0, px, px, r);
  g.clip();
  const frost = g.createLinearGradient(0, 0, px, px);
  frost.addColorStop(0, `rgba(235,250,255,${thick ? 0.82 : 0.68})`);
  frost.addColorStop(0.55, `rgba(190,232,255,${thick ? 0.6 : 0.45})`);
  frost.addColorStop(1, `rgba(140,205,245,${thick ? 0.55 : 0.38})`);
  g.fillStyle = frost;
  g.fillRect(0, 0, px, px);

  g.strokeStyle = 'rgba(255,255,255,0.75)';
  g.lineCap = 'round';
  g.lineWidth = px * 0.07;
  g.beginPath();
  g.moveTo(px * 0.18, px * 0.5);
  g.lineTo(px * 0.5, px * 0.18);
  g.stroke();
  g.lineWidth = px * 0.045;
  g.beginPath();
  g.moveTo(px * 0.3, px * 0.68);
  g.lineTo(px * 0.68, px * 0.3);
  g.stroke();

  g.fillStyle = 'rgba(255,255,255,0.85)';
  for (const [x, y, s] of [[0.78, 0.78, 0.05], [0.84, 0.66, 0.03], [0.66, 0.86, 0.03], [0.2, 0.2, 0.035]]) {
    g.beginPath();
    g.arc(px * x, px * y, px * s, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = Math.max(1, px * (thick ? 0.07 : 0.05));
  roundRect(g, g.lineWidth / 2, g.lineWidth / 2, px - g.lineWidth, px - g.lineWidth, r);
  g.stroke();
  return c;
}

function makeCrateSprite(px) {
  const c = makeCanvas(px);
  const g = c.getContext('2d');
  const r = px * 0.12;
  const f = px * 0.15;

  g.save();
  roundRect(g, 0, 0, px, px, r);
  g.clip();
  g.fillStyle = '#7d4b1f';
  g.fillRect(0, 0, px, px);

  const inner = px - 2 * f;
  for (let i = 0; i < 3; i++) {
    const y = f + (inner / 3) * i;
    const grad = g.createLinearGradient(0, y, 0, y + inner / 3);
    grad.addColorStop(0, i % 2 ? '#c98d4e' : '#d39a58');
    grad.addColorStop(1, i % 2 ? '#b27739' : '#bb8042');
    g.fillStyle = grad;
    g.fillRect(f, y, inner, inner / 3);
    g.fillStyle = 'rgba(70,35,10,0.45)';
    g.fillRect(f, y + inner / 3 - px * 0.015, inner, px * 0.03);
  }

  g.save();
  g.translate(px / 2, px / 2);
  g.rotate(-Math.PI / 4);
  g.fillStyle = '#a5672c';
  g.fillRect(-px * 0.6, -px * 0.085, px * 1.2, px * 0.17);
  g.fillStyle = 'rgba(255,220,170,0.35)';
  g.fillRect(-px * 0.6, -px * 0.085, px * 1.2, px * 0.035);
  g.fillStyle = 'rgba(60,30,8,0.4)';
  g.fillRect(-px * 0.6, px * 0.05, px * 1.2, px * 0.035);
  g.restore();

  g.fillStyle = 'rgba(255,215,160,0.35)';
  g.fillRect(0, 0, px, px * 0.05);
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.fillRect(0, px * 0.95, px, px * 0.05);

  g.fillStyle = '#3a220d';
  const n = f * 0.5;
  for (const [x, y] of [[px / 2, px / 2], [n, n], [px - n, n], [n, px - n], [px - n, px - n]]) {
    g.beginPath();
    g.arc(x, y, px * 0.035, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  g.strokeStyle = 'rgba(0,0,0,0.4)';
  g.lineWidth = Math.max(1, px * 0.03);
  roundRect(g, g.lineWidth / 2, g.lineWidth / 2, px - g.lineWidth, px - g.lineWidth, r);
  g.stroke();
  return c;
}

/* Gem geometry (unit square). Shared by canvas sprite and HUD SVG. */
const GEM_PTS = {
  T1: [0.24, 0.14], T2: [0.76, 0.14], L: [0.05, 0.38], R: [0.95, 0.38],
  M1: [0.36, 0.38], M2: [0.64, 0.38], B: [0.5, 0.92],
};
const GEM_FACETS = [
  ['T1', 'L', 'M1', '#ffb3d9'],
  ['T1', 'T2', 'M2', 'M1', '#ffd9ec'],
  ['T2', 'R', 'M2', '#ff8cc6'],
  ['L', 'M1', 'B', '#f0479a'],
  ['M1', 'M2', 'B', '#ff63ad'],
  ['M2', 'R', 'B', '#c21f73'],
];

function makeGemSprite(px) {
  const c = makeCanvas(px);
  const g = c.getContext('2d');
  const P = (k) => [GEM_PTS[k][0] * px, GEM_PTS[k][1] * px];
  const outline = () => {
    g.beginPath();
    ['T1', 'T2', 'R', 'B', 'L'].forEach((k, i) => (i ? g.lineTo(...P(k)) : g.moveTo(...P(k))));
    g.closePath();
  };

  g.shadowColor = 'rgba(255,120,200,0.8)';
  g.shadowBlur = px * 0.12;
  g.fillStyle = '#ff4fa3';
  outline();
  g.fill();
  g.shadowBlur = 0;

  for (const facet of GEM_FACETS) {
    g.fillStyle = facet[facet.length - 1];
    g.beginPath();
    facet.slice(0, -1).forEach((k, i) => (i ? g.lineTo(...P(k)) : g.moveTo(...P(k))));
    g.closePath();
    g.fill();
  }

  g.strokeStyle = '#7a0d45';
  g.lineJoin = 'round';
  g.lineWidth = Math.max(1, px * 0.045);
  outline();
  g.stroke();

  g.fillStyle = '#ffffff';
  const sx = px * 0.32;
  const sy = px * 0.24;
  const s = px * 0.1;
  g.beginPath();
  g.moveTo(sx, sy - s);
  g.quadraticCurveTo(sx, sy, sx + s, sy);
  g.quadraticCurveTo(sx, sy, sx, sy + s);
  g.quadraticCurveTo(sx, sy, sx - s, sy);
  g.quadraticCurveTo(sx, sy, sx, sy - s);
  g.fill();
  return c;
}

function gemSvg() {
  const pt = (k) => GEM_PTS[k].map((v) => (v * 100).toFixed(1)).join(',');
  const outline = ['T1', 'T2', 'R', 'B', 'L'].map(pt).join(' ');
  const facets = GEM_FACETS.map((f) => `<polygon points="${f.slice(0, -1).map(pt).join(' ')}" fill="${f[f.length - 1]}"/>`).join('');
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><polygon points="${outline}" fill="#ff4fa3"/>${facets}<polygon points="${outline}" fill="none" stroke="#7a0d45" stroke-width="4.5" stroke-linejoin="round"/><path d="M32 14Q32 24 42 24Q32 24 32 34Q32 24 22 24Q32 24 32 14Z" fill="#fff"/></svg>`;
}
export const GEM_SVG = gemSvg();

/* =================================================================
 * Board backgrounds — one per theme style.
 * ================================================================= */

function drawBoardBackground(g, style, S, N, pad, cell, inset) {
  const cellRect = (r, c) => ({ x: pad + c * cell + inset, y: pad + r * cell + inset, s: cell - inset * 2 });
  const radius = S * 0.035;

  if (style === 'wood') {
    const frame = g.createLinearGradient(0, 0, S, S);
    frame.addColorStop(0, '#80502c');
    frame.addColorStop(1, '#55301a');
    g.fillStyle = frame;
    roundRect(g, 0, 0, S, S, radius);
    g.fill();
    const rng = mulberry32(0x5eed);
    g.save();
    roundRect(g, 0, 0, S, S, radius);
    g.clip();
    for (let i = 0; i < 26; i++) {
      const y0 = (i / 26) * S + rng() * 6;
      g.strokeStyle = `rgba(40,18,6,${0.08 + rng() * 0.1})`;
      g.lineWidth = 1 + rng() * 1.5;
      g.beginPath();
      for (let x = 0; x <= S; x += S / 24) {
        const y = y0 + Math.sin(x / S * (2 + rng()) * Math.PI + i) * 3;
        if (x === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    g.restore();
    g.fillStyle = '#3a2213';
    roundRect(g, pad * 0.55, pad * 0.55, S - pad * 1.1, S - pad * 1.1, radius * 0.7);
    g.fill();
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const { x, y, s } = cellRect(r, c);
        g.fillStyle = '#2d190c';
        roundRect(g, x, y, s, s, s * 0.14);
        g.fill();
        const sh = g.createLinearGradient(0, y, 0, y + s);
        sh.addColorStop(0, 'rgba(0,0,0,0.4)');
        sh.addColorStop(0.25, 'rgba(0,0,0,0)');
        sh.addColorStop(1, 'rgba(255,200,150,0.07)');
        g.fillStyle = sh;
        roundRect(g, x, y, s, s, s * 0.14);
        g.fill();
      }
    }
    return;
  }

  if (style === 'neon') {
    g.fillStyle = '#030407';
    roundRect(g, 0, 0, S, S, radius);
    g.fill();
    g.save();
    g.shadowColor = '#00f0ff';
    g.shadowBlur = 10;
    g.strokeStyle = 'rgba(0,240,255,0.6)';
    g.lineWidth = 2;
    roundRect(g, 1.5, 1.5, S - 3, S - 3, radius);
    g.stroke();
    g.shadowBlur = 6;
    g.strokeStyle = 'rgba(0,240,255,0.22)';
    g.lineWidth = 1;
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const { x, y, s } = cellRect(r, c);
        g.fillStyle = '#060912';
        roundRect(g, x, y, s, s, s * 0.16);
        g.fill();
        g.stroke();
      }
    }
    g.restore();
    return;
  }

  if (style === 'matte') {
    const bg = g.createLinearGradient(0, 0, 0, S);
    bg.addColorStop(0, '#f6f1e5');
    bg.addColorStop(1, '#ebe4d2');
    g.fillStyle = bg;
    roundRect(g, 0, 0, S, S, radius);
    g.fill();
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const { x, y, s } = cellRect(r, c);
        g.fillStyle = '#dde4d0';
        roundRect(g, x, y, s, s, s * 0.24);
        g.fill();
        const sh = g.createLinearGradient(0, y, 0, y + s);
        sh.addColorStop(0, 'rgba(80,90,60,0.14)');
        sh.addColorStop(0.3, 'rgba(80,90,60,0)');
        sh.addColorStop(0.9, 'rgba(255,255,255,0)');
        sh.addColorStop(1, 'rgba(255,255,255,0.6)');
        g.fillStyle = sh;
        roundRect(g, x, y, s, s, s * 0.24);
        g.fill();
      }
    }
    return;
  }

  // jewel (default)
  const bg = g.createLinearGradient(0, 0, 0, S);
  bg.addColorStop(0, '#202a40');
  bg.addColorStop(1, '#171e2f');
  g.fillStyle = bg;
  roundRect(g, 0, 0, S, S, radius);
  g.fill();
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const { x, y, s } = cellRect(r, c);
      const rad = s * 0.16;
      g.fillStyle = '#0e1421';
      roundRect(g, x, y, s, s, rad);
      g.fill();
      g.save();
      roundRect(g, x, y, s, s, rad);
      g.clip();
      const inner = g.createLinearGradient(0, y, 0, y + s);
      inner.addColorStop(0, 'rgba(0,0,0,0.45)');
      inner.addColorStop(0.22, 'rgba(0,0,0,0)');
      inner.addColorStop(0.85, 'rgba(255,255,255,0)');
      inner.addColorStop(1, 'rgba(255,255,255,0.06)');
      g.fillStyle = inner;
      g.fillRect(x, y, s, s);
      g.restore();
    }
  }
}

/* =============================================================== */

export class Renderer {
  /**
   * @param {object} opts
   * @param {import('./engine.js').GameEngine} opts.engine
   * @param {object} opts.els  DOM references (see main.js)
   */
  constructor({ engine, els, config = CONFIG }) {
    this.engine = engine;
    this.els = els;
    this.cfg = config;
    this.N = config.GRID_SIZE;
    this.theme = config.THEMES[0];

    this.bctx = els.board.getContext('2d');
    this.fctx = els.fx.getContext('2d');
    this.slots = [...els.tray.querySelectorAll('.tray-slot')];
    this.slotUid = this.slots.map(() => null);
    this.slotDrawKey = this.slots.map(() => '');

    this.sprites = new Map();
    this.ghost = null;
    this.reticle = null;
    this.clearing = [];
    this.cellFx = [];
    this.shocks = [];
    this.placing = new Map();
    this.particles = [];
    this.fxHasContent = false;
    this.gameOverStart = 0;
    this.dirty = true;
    this.drag = null;
    this.dragAnim = null;
    this.scoreAnim = { shown: 0, from: 0, to: 0, start: 0 };
    this.gemsInFlight = 0;
    this.objectiveEls = new Map();
    this.lastObjectives = [];
    this.toastTimer = 0;
    this.lastFrame = performance.now();

    this.layout();
    this._frame = this._frame.bind(this);
    requestAnimationFrame(this._frame);
  }

  /* ================= Theme ================= */

  setTheme(theme) {
    if (!theme) return;
    this.theme = theme;
    this.sprites.clear();
    this._buildBackground();
    this.invalidateTray();
    this.dirty = true;
  }

  /** Map a stored (Classic Jewel) colour to the active theme's palette. */
  _themeColor(hex, theme = this.theme) {
    const i = this.cfg.COLORS.indexOf(hex);
    return i >= 0 ? theme.palette[i] : hex;
  }

  /** Draw a small static preview of `theme` (used by the Themes drawer). */
  renderThemePreview(canvas, theme, cssW, cssH) {
    const dpr = this.dpr;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cols = 5;
    const rows = 3;
    const pad = cssH * 0.08;
    const cell = (cssH - pad * 2) / rows;
    const inset = cell * this.cfg.LAYOUT.CELL_INSET_RATIO;
    const boardW = cell * cols + pad * 2;
    g.save();
    g.translate((cssW - boardW) / 2, 0);
    // Background: reuse the full-board painter on a 5×3 slice.
    g.save();
    roundRect(g, 0, 0, boardW, cssH, cssH * 0.08);
    g.clip();
    drawBoardBackground(g, theme.style, Math.max(boardW, cssH), Math.max(cols, rows), pad, cell, inset);
    g.restore();
    const layout = [
      [0, 1, -1, 5, 6],
      [2, 2, 3, -1, 6],
      [-1, 4, 3, 3, 1],
    ];
    const factory = BLOCK_FACTORIES[theme.style];
    const s = cell - inset * 2;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const k = layout[r][c];
        if (k < 0) continue;
        const spr = factory(theme.palette[k], Math.round(s * dpr));
        const p = spr.pad * s;
        g.drawImage(spr.canvas, pad + c * cell + inset - p, pad + r * cell + inset - p, s + 2 * p, s + 2 * p);
      }
    }
    const gem = makeGemSprite(Math.round(s * 0.62 * dpr));
    g.drawImage(gem, pad + 1 * cell + inset + s * 0.19, pad + 0 * cell + inset + s * 0.19, s * 0.62, s * 0.62);
    g.restore();
  }

  /* ================= Layout ================= */

  layout() {
    const { app, hud, toolbar } = this.els;
    const L = this.cfg.LAYOUT;
    const cs = getComputedStyle(app);
    const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const availW = app.clientWidth - padX;
    const toolbarH = toolbar ? toolbar.offsetHeight : 0;
    const availH = app.clientHeight - padY - hud.offsetHeight - toolbarH - L.STAGE_GAP_PX * 3;

    let size = Math.min(availW, availH / (1 + L.TRAY_HEIGHT_RATIO), L.MAX_BOARD_PX);
    size = Math.max(L.MIN_BOARD_PX, Math.floor(size));
    const trayH = Math.floor(size * L.TRAY_HEIGHT_RATIO);

    const root = document.documentElement.style;
    root.setProperty('--board-size', `${size}px`);
    root.setProperty('--tray-height', `${trayH}px`);
    root.setProperty('--stage-gap', `${L.STAGE_GAP_PX}px`);

    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.boardSize = size;
    this.pad = Math.round(size * L.BOARD_PADDING_RATIO);
    this.cell = (size - 2 * this.pad) / this.N;
    this.inset = this.cell * L.CELL_INSET_RATIO;

    const slotW = size / this.cfg.TRAY_SIZE;
    this.trayCell = Math.floor(
      Math.min(this.cell * L.TRAY_CELL_MAX_SCALE, (slotW * 0.86) / 5, (trayH * 0.84) / 5)
    );

    const board = this.els.board;
    board.width = Math.round(size * this.dpr);
    board.height = Math.round(size * this.dpr);
    board.style.width = board.style.height = `${size}px`;

    const fx = this.els.fx;
    fx.width = Math.round(window.innerWidth * this.dpr);
    fx.height = Math.round(window.innerHeight * this.dpr);
    fx.style.width = `${window.innerWidth}px`;
    fx.style.height = `${window.innerHeight}px`;

    this.sprites.clear();
    this._buildBackground();
    this.refreshGridRect();
    this.dirty = true;
  }

  refreshGridRect() {
    const rect = this.els.board.getBoundingClientRect();
    this.gridRect = { left: rect.left + this.pad, top: rect.top + this.pad, cell: this.cell };
    return this.gridRect;
  }

  getGridGeometry() {
    return this.gridRect;
  }

  /** Board cell under a viewport point, or null. */
  cellAt(x, y) {
    const g = this.gridRect;
    const c = Math.floor((x - g.left) / g.cell);
    const r = Math.floor((y - g.top) / g.cell);
    return r >= 0 && c >= 0 && r < this.N && c < this.N ? { r, c } : null;
  }

  _cached(key, cssSize, factory) {
    const px = Math.max(2, Math.round(cssSize * this.dpr));
    const k = `${key}|${px}`;
    let s = this.sprites.get(k);
    if (!s) {
      s = factory(px);
      this.sprites.set(k, s);
    }
    return s;
  }

  /** Themed block sprite ({canvas, pad}) for a stored colour. */
  _sprite(color, cssSize) {
    const display = this._themeColor(color);
    const style = this.theme.style;
    return this._cached(`blk|${style}|${display}`, cssSize, (px) => BLOCK_FACTORIES[style](display, px));
  }

  _buildBackground() {
    const S = this.boardSize;
    const c = makeCanvas(S * this.dpr);
    const g = c.getContext('2d');
    g.scale(this.dpr, this.dpr);
    drawBoardBackground(g, this.theme.style, S, this.N, this.pad, this.cell, this.inset);
    this.bg = c;
  }

  _cellRect(r, c) {
    return {
      x: this.pad + c * this.cell + this.inset,
      y: this.pad + r * this.cell + this.inset,
      s: this.cell - this.inset * 2,
    };
  }

  /* ================= Frame loop ================= */

  _frame(now) {
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;

    const animating =
      this.clearing.length > 0 ||
      this.cellFx.length > 0 ||
      this.shocks.length > 0 ||
      this.placing.size > 0 ||
      this.boardHasGems ||
      !!this.reticle ||
      (this.ghost && this.ghost.lineSet) ||
      (this.gameOverStart && now - this.gameOverStart < this._gameOverDuration());

    if (this.dirty || animating) {
      this._drawBoard(now);
      this.dirty = false;
    }
    if (this.particles.length || this.fxHasContent) this._drawFx(dt);
    this._tickScore(now);

    requestAnimationFrame(this._frame);
  }

  markDirty() {
    this.dirty = true;
  }

  _gameOverDuration() {
    return this.N * this.cfg.ANIM.GAME_OVER_ROW_DELAY_MS + 300;
  }

  /* ================= Board ================= */

  _drawBoard(now) {
    const ctx = this.bctx;
    const grid = this.engine.grid;
    const A = this.cfg.ANIM;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.boardSize, this.boardSize);
    ctx.drawImage(this.bg, 0, 0, this.boardSize, this.boardSize);

    const ghost = this.ghost;
    const hl = ghost && ghost.lineSet ? ghost : null;
    const pulse = 0.5 + 0.5 * Math.sin(now / 110);
    let hasGems = false;

    // 1. Blocks, ice and crates
    for (let r = 0; r < this.N; r++) {
      for (let c = 0; c < this.N; c++) {
        const cell = grid[r][c];
        if (cell.item === ITEM.GEM) hasGems = true;
        if (!cell.filled && !cell.obstacle) continue;
        const { x, y, s } = this._cellRect(r, c);
        const key = r * this.N + c;
        const grey = this.gameOverStart && now - this.gameOverStart > r * A.GAME_OVER_ROW_DELAY_MS;

        if (cell.obstacle?.type === OBSTACLE.CRATE) {
          ctx.drawImage(this._cached('crate', s, makeCrateSprite), x, y, s, s);
          if (hl && hl.crateKeys.has(key)) this._glow(ctx, x, y, s, pulse, '#ffd27a');
          continue;
        }

        let color = cell.color;
        if (hl && (hl.rows.has(r) || hl.cols.has(c))) color = hl.piece.color;
        if (grey) color = this.theme.gameOver;

        const popStart = this.placing.get(key);
        let scale = 1;
        if (popStart !== undefined) {
          const t = clamp((now - popStart) / A.PLACE_POP_MS);
          scale = 1 + 0.14 * Math.sin(t * Math.PI) * (1 - t);
          if (t >= 1) this.placing.delete(key);
        }
        this._blit(ctx, color, x, y, s, scale);

        if (cell.obstacle?.type === OBSTACLE.ICE) {
          const thick = cell.obstacle.hp >= 3;
          ctx.drawImage(this._cached(thick ? 'ice3' : 'ice', s, (px) => makeIceSprite(px, thick)), x, y, s, s);
        }
      }
    }
    this.boardHasGems = hasGems;
    for (const key of this.placing.keys()) {
      const r = Math.floor(key / this.N);
      if (!grid[r][key % this.N].filled) this.placing.delete(key);
    }

    // 2. Ghost preview
    if (ghost) {
      const { piece, row, col } = ghost;
      for (const [dr, dc] of piece.cells) {
        const r = row + dr;
        const c = col + dc;
        const { x, y, s } = this._cellRect(r, c);
        const inLine = hl && (hl.rows.has(r) || hl.cols.has(c));
        ctx.globalAlpha = inLine ? 0.9 : 0.42;
        this._blit(ctx, piece.color, x, y, s, 1);
      }
      ctx.globalAlpha = 1;
    }

    // 3. Gems
    if (hasGems) {
      for (let r = 0; r < this.N; r++) {
        for (let c = 0; c < this.N; c++) {
          const cell = grid[r][c];
          if (cell.item !== ITEM.GEM) continue;
          const { x, y, s } = this._cellRect(r, c);
          const key = r * this.N + c;
          const resting = !cell.filled;
          const willCollect = (hl && hl.gemKeys.has(key)) || this._inReticle(r, c);
          let k = resting ? 0.72 : 0.6;
          const dy = resting ? Math.sin(now / 420 + r * 0.9 + c * 0.6) * s * 0.035 : 0;
          if (willCollect) k *= 1 + 0.14 * pulse;
          const gs = s * k;
          ctx.drawImage(this._cached('gem', gs, makeGemSprite), x + (s - gs) / 2, y + (s - gs) / 2 + dy, gs, gs);
          const tw = Math.sin(now / 260 + key * 1.7);
          if (tw > 0.92) {
            ctx.globalAlpha = (tw - 0.92) / 0.08;
            this._sparkle(ctx, x + s * 0.68, y + s * 0.3 + dy, s * 0.16);
            ctx.globalAlpha = 1;
          }
        }
      }
    }

    // 4. Line-clear preview outline
    if (hl) {
      ctx.save();
      ctx.lineWidth = Math.max(2, this.cell * 0.06);
      ctx.strokeStyle = rgba(this.theme.highlight, 0.35 + 0.35 * pulse);
      ctx.shadowColor = this._themeColor(hl.piece.color);
      ctx.shadowBlur = 10 + 8 * pulse;
      const span = this.N * this.cell;
      for (const r of hl.rows) {
        roundRect(ctx, this.pad + 1, this.pad + r * this.cell + 1, span - 2, this.cell - 2, this.cell * 0.2);
        ctx.stroke();
      }
      for (const c of hl.cols) {
        roundRect(ctx, this.pad + c * this.cell + 1, this.pad + 1, this.cell - 2, span - 2, this.cell * 0.2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 5. Hammer reticle
    if (this.reticle) this._drawReticle(ctx, pulse);

    // 6. Clearing animation
    if (this.clearing.length) {
      const still = [];
      for (const item of this.clearing) {
        const local = now - item.start - item.delay;
        const { x, y, s } = this._cellRect(item.r, item.c);
        if (local < 0) {
          this._drawClearingItem(ctx, item, x, y, s, 1, 0);
          still.push(item);
          continue;
        }
        if (!item.spawned) {
          item.spawned = true;
          this._spawnParticles(item);
        }
        const t = clamp(local / A.CLEAR_DURATION_MS);
        if (t < 1) still.push(item);
        const scale = t < 0.25 ? 1 + 0.12 * (t / 0.25) : 1.12 * (1 - easeInCubic((t - 0.25) / 0.75));
        ctx.globalAlpha = 1 - clamp((t - 0.5) / 0.5);
        this._drawClearingItem(ctx, item, x, y, s, scale, item.kind === 'crate' ? t * 0.9 : 0);
        if (t < 0.35 && item.kind !== 'crate') {
          ctx.globalAlpha = 0.85 * (1 - t / 0.35);
          ctx.fillStyle = '#ffffff';
          const ss = s * scale;
          roundRect(ctx, x + (s - ss) / 2, y + (s - ss) / 2, ss, ss, ss * 0.16);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      this.clearing = still;
    }

    // 7. Ice crack effects
    if (this.cellFx.length) {
      const still = [];
      for (const fx of this.cellFx) {
        const t = clamp((now - fx.start) / A.ICE_CRACK_MS);
        if (now < fx.start) {
          still.push(fx);
          continue;
        }
        if (t < 1) still.push(fx);
        const { x, y, s } = this._cellRect(fx.r, fx.c);
        if (!fx.spawned) {
          fx.spawned = true;
          this._spawnParticles({ r: fx.r, c: fx.c, kind: 'ice' });
        }
        const grow = 1 + 0.25 * easeOutCubic(t);
        const ss = s * grow;
        ctx.globalAlpha = (1 - t) * 0.9;
        ctx.drawImage(this._cached('ice', s, (px) => makeIceSprite(px, false)), x + (s - ss) / 2, y + (s - ss) / 2, ss, ss);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1, s * 0.05);
        ctx.lineCap = 'round';
        ctx.beginPath();
        const cx = x + s / 2;
        const cy = y + s / 2;
        for (let i = 0; i < 5; i++) {
          const a = i * 1.26 + 0.4;
          const len = s * 0.5 * easeOutCubic(Math.min(1, t * 2.5));
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(a) * len * 0.55, cy + Math.sin(a) * len * 0.55);
          ctx.lineTo(cx + Math.cos(a + 0.3) * len, cy + Math.sin(a + 0.3) * len);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      this.cellFx = still;
    }

    // 8. Hammer shockwaves
    if (this.shocks.length) {
      const still = [];
      for (const sh of this.shocks) {
        const t = clamp((now - sh.start) / 480);
        if (t < 1) still.push(sh);
        const cx = this.pad + (sh.c + 0.5) * this.cell;
        const cy = this.pad + (sh.r + 0.5) * this.cell;
        const rad = this.cell * (0.4 + 2.4 * easeOutCubic(t));
        ctx.save();
        ctx.globalAlpha = 1 - t;
        ctx.strokeStyle = '#ffd27a';
        ctx.shadowColor = '#ff8a3d';
        ctx.shadowBlur = 18;
        ctx.lineWidth = Math.max(1, this.cell * 0.16 * (1 - t));
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.stroke();
        if (t < 0.25) {
          ctx.globalAlpha = 0.5 * (1 - t / 0.25);
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(cx, cy, this.cell * 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      this.shocks = still;
    }
  }

  _inReticle(r, c) {
    const t = this.reticle;
    return !!t && Math.abs(r - t.r) <= 1 && Math.abs(c - t.c) <= 1;
  }

  _drawReticle(ctx, pulse) {
    const { r, c } = this.reticle;
    const r0 = Math.max(0, r - 1);
    const c0 = Math.max(0, c - 1);
    const r1 = Math.min(this.N - 1, r + 1);
    const c1 = Math.min(this.N - 1, c + 1);
    const x = this.pad + c0 * this.cell;
    const y = this.pad + r0 * this.cell;
    const w = (c1 - c0 + 1) * this.cell;
    const h = (r1 - r0 + 1) * this.cell;
    ctx.save();
    ctx.fillStyle = `rgba(255,96,60,${0.16 + 0.1 * pulse})`;
    roundRect(ctx, x + 1, y + 1, w - 2, h - 2, this.cell * 0.22);
    ctx.fill();
    ctx.strokeStyle = '#ff7a45';
    ctx.shadowColor = '#ff5a2a';
    ctx.shadowBlur = 12 + 10 * pulse;
    ctx.lineWidth = Math.max(2, this.cell * 0.07);
    ctx.setLineDash([this.cell * 0.28, this.cell * 0.14]);
    ctx.lineDashOffset = -performance.now() / 40;
    roundRect(ctx, x + 1, y + 1, w - 2, h - 2, this.cell * 0.22);
    ctx.stroke();
    ctx.setLineDash([]);
    const cx = this.pad + (c + 0.5) * this.cell;
    const cy = this.pad + (r + 0.5) * this.cell;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.5, this.cell * 0.05);
    ctx.beginPath();
    ctx.arc(cx, cy, this.cell * (0.28 + 0.04 * pulse), 0, Math.PI * 2);
    const arm = this.cell * 0.46;
    ctx.moveTo(cx - arm, cy);
    ctx.lineTo(cx - arm * 0.45, cy);
    ctx.moveTo(cx + arm * 0.45, cy);
    ctx.lineTo(cx + arm, cy);
    ctx.moveTo(cx, cy - arm);
    ctx.lineTo(cx, cy - arm * 0.45);
    ctx.moveTo(cx, cy + arm * 0.45);
    ctx.lineTo(cx, cy + arm);
    ctx.stroke();
    ctx.restore();
  }

  _drawClearingItem(ctx, item, x, y, s, scale, rot) {
    if (item.kind === 'crate') {
      const ss = s * scale;
      ctx.save();
      ctx.translate(x + s / 2, y + s / 2);
      ctx.rotate(rot);
      ctx.drawImage(this._cached('crate', s, makeCrateSprite), -ss / 2, -ss / 2, ss, ss);
      ctx.restore();
    } else {
      this._blit(ctx, item.color, x, y, s, scale);
    }
  }

  _glow(ctx, x, y, s, pulse, color) {
    ctx.save();
    ctx.strokeStyle = rgba('#ffffff', 0.5 + 0.4 * pulse);
    ctx.shadowColor = color;
    ctx.shadowBlur = 8 + 8 * pulse;
    ctx.lineWidth = Math.max(2, s * 0.07);
    roundRect(ctx, x + 1, y + 1, s - 2, s - 2, s * 0.14);
    ctx.stroke();
    ctx.restore();
  }

  _sparkle(ctx, x, y, s) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(x, y - s);
    ctx.quadraticCurveTo(x, y, x + s, y);
    ctx.quadraticCurveTo(x, y, x, y + s);
    ctx.quadraticCurveTo(x, y, x - s, y);
    ctx.quadraticCurveTo(x, y, x, y - s);
    ctx.fill();
  }

  /** Draw a themed block for stored colour `color` into box (x, y, s). */
  _blit(ctx, color, x, y, s, scale = 1) {
    const spr = this._sprite(color, s);
    const ss = s * scale;
    const p = spr.pad * ss;
    ctx.drawImage(spr.canvas, x + (s - ss) / 2 - p, y + (s - ss) / 2 - p, ss + 2 * p, ss + 2 * p);
  }

  setGhost(g) {
    if (!g) {
      if (this.ghost) {
        this.ghost = null;
        this.dirty = true;
      }
      return;
    }
    const lines = (g.rows?.length || 0) + (g.cols?.length || 0);
    const toKeys = (list) => new Set((list || []).map(([r, c]) => r * this.N + c));
    this.ghost = {
      piece: g.piece,
      row: g.row,
      col: g.col,
      rows: new Set(g.rows || []),
      cols: new Set(g.cols || []),
      crateKeys: toKeys(g.crates),
      gemKeys: toKeys(g.gems),
      lineSet: lines > 0,
    };
    this.dirty = true;
  }

  setReticle(cell) {
    const same = (!cell && !this.reticle) || (cell && this.reticle && cell.r === this.reticle.r && cell.c === this.reticle.c);
    if (same) return;
    this.reticle = cell ? { r: cell.r, c: cell.c } : null;
    this.dirty = true;
  }

  /* ================= Tray ================= */

  renderTray(tray, playable, { animate = true } = {}) {
    const A = this.cfg.ANIM;
    let spawnIndex = 0;
    tray.forEach((piece, i) => {
      const slot = this.slots[i];
      const canvas = slot.querySelector('canvas');
      slot.classList.toggle('empty', !piece);
      slot.classList.toggle('unplaceable', !!piece && !playable[i]);
      slot.setAttribute('aria-label', piece ? `Piece ${i + 1}: ${piece.size} blocks` : `Slot ${i + 1}: empty`);

      if (!piece) {
        this.slotUid[i] = null;
        this.slotDrawKey[i] = '';
        canvas.width = canvas.height = 0;
        canvas.style.width = canvas.style.height = '0px';
        return;
      }

      const drawKey = `${piece.uid}|${piece.shapeId}|${this.trayCell}|${this.dpr}|${this.theme.id}`;
      if (this.slotDrawKey[i] !== drawKey) {
        this._drawPiece(canvas, piece, this.trayCell);
        this.slotDrawKey[i] = drawKey;
      }
      if (this.slotUid[i] !== piece.uid) {
        this.slotUid[i] = piece.uid;
        if (animate) {
          slot.classList.remove('spawn');
          void slot.offsetWidth;
          slot.style.setProperty('--spawn-delay', `${spawnIndex++ * A.TRAY_SPAWN_STAGGER_MS}ms`);
          slot.classList.add('spawn');
        }
      }
    });
  }

  invalidateTray() {
    this.slotDrawKey = this.slots.map(() => '');
  }

  /** Spring-rotate the tray piece that was just turned. */
  animateRotate(index) {
    const slot = this.slots[index];
    slot.classList.remove('spawn');
    this._restartClass(slot, 'rotating');
  }

  /** Little "no" wiggle on a tray slot. */
  nudgeSlot(index) {
    this._restartClass(this.slots[index], 'nope');
  }

  /**
   * Draw a piece into a canvas. Leaves a margin around it so glows and
   * shadows from themed blocks aren't clipped. Returns the logical size.
   */
  _drawPiece(canvas, piece, cell) {
    const w = piece.w * cell;
    const h = piece.h * cell;
    const m = Math.ceil(cell * (STYLE_PAD[this.theme.style] || 0));
    canvas.width = Math.round((w + 2 * m) * this.dpr);
    canvas.height = Math.round((h + 2 * m) * this.dpr);
    canvas.style.width = `${w + 2 * m}px`;
    canvas.style.height = `${h + 2 * m}px`;
    canvas.style.margin = `${-m}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w + 2 * m, h + 2 * m);
    const inset = cell * this.cfg.LAYOUT.CELL_INSET_RATIO;
    const s = cell - inset * 2;
    for (const [r, c] of piece.cells) {
      this._blit(ctx, piece.color, m + c * cell + inset, m + r * cell + inset, s, 1);
    }
    return { w, h, m };
  }

  /* ================= Drag piece ================= */

  beginDrag(index, piece) {
    if (this.dragAnim) {
      const old = this.dragAnim;
      this.dragAnim = null;
      old.cancel();
    }
    const el = this.els.drag;
    const slot = this.slots[index];
    const rect = slot.querySelector('canvas').getBoundingClientRect();
    const { w, h, m } = this._drawPiece(el, piece, this.cell);
    el.style.margin = '0';
    this.refreshGridRect();

    this.drag = {
      index,
      w,
      h,
      m,
      startScale: this.trayCell / this.cell,
      slotCx: rect.left + rect.width / 2,
      slotCy: rect.top + rect.height / 2,
      cx: rect.left + rect.width / 2,
      cy: rect.top + rect.height / 2,
      scale: this.trayCell / this.cell,
    };
    slot.classList.add('dragging');
    el.style.display = 'block';
    this.positionDrag(this.drag.slotCx, this.drag.slotCy, this.drag.startScale);
    return this.drag;
  }

  /** The dragged piece was rotated mid-drag: redraw it in place. */
  redrawDrag(piece) {
    const d = this.drag;
    if (!d) return null;
    const { w, h, m } = this._drawPiece(this.els.drag, piece, this.cell);
    this.els.drag.style.margin = '0';
    Object.assign(d, { w, h, m });
    this.positionDrag(d.cx, d.cy, d.scale);
    this._restartClass(this.els.drag, 'drag-rotate');
    return d;
  }

  _dragTransform(cx, cy, scale) {
    const d = this.drag;
    return `translate3d(${cx - d.w / 2 - d.m}px, ${cy - d.h / 2 - d.m}px, 0) scale(${scale})`;
  }

  positionDrag(cx, cy, scale) {
    const d = this.drag;
    if (!d) return;
    d.cx = cx;
    d.cy = cy;
    d.scale = scale;
    this.els.drag.style.transform = this._dragTransform(cx, cy, scale);
  }

  endDrag() {
    const d = this.drag;
    if (!d) return;
    this.els.drag.style.display = 'none';
    this.slots[d.index].classList.remove('dragging');
    this.drag = null;
  }

  returnDrag() {
    const d = this.drag;
    if (!d) return;
    const el = this.els.drag;
    const idx = d.index;
    const from = el.style.transform;
    const to = this._dragTransform(d.slotCx, d.slotCy, d.startScale);
    this.drag = null;
    el.style.transform = to;

    let anim = null;
    const finish = () => {
      if (!this.drag || this.drag.index !== idx) this.slots[idx].classList.remove('dragging');
      if (this.dragAnim === anim) {
        this.dragAnim = null;
        el.style.display = 'none';
      }
    };
    if (typeof el.animate === 'function') {
      anim = el.animate([{ transform: from }, { transform: to }], {
        duration: this.cfg.INPUT.RETURN_DURATION_MS,
        easing: 'cubic-bezier(.2,.9,.25,1)',
      });
      this.dragAnim = anim;
      anim.onfinish = finish;
      anim.oncancel = finish;
    } else {
      finish();
      el.style.display = 'none';
    }
  }

  /* ================= Placement / clear / smash feedback ================= */

  onPlaced(res) {
    const now = performance.now();
    res.placedCells.forEach(([r, c]) => this.placing.set(r * this.N + c, now));

    const pr = res.row + res.piece.h / 2 - 0.5;
    const pc = res.col + res.piece.w / 2 - 0.5;
    const delayFor = (cell) => (Math.abs(cell.r - pr) + Math.abs(cell.c - pc)) * this.cfg.ANIM.CLEAR_STAGGER_MS;

    for (const cell of res.clearedCells) {
      this.clearing.push({ r: cell.r, c: cell.c, color: res.piece.color, kind: 'block', start: now, delay: delayFor(cell), spawned: false });
    }
    for (const cell of res.cratesSmashed || []) {
      this.clearing.push({ r: cell.r, c: cell.c, kind: 'crate', start: now, delay: delayFor(cell), spawned: false });
    }
    for (const cell of res.iceHits || []) {
      this.cellFx.push({ r: cell.r, c: cell.c, start: now + delayFor(cell), spawned: false });
    }
    if (res.lines > 0) this._celebrate(res);
    this.dirty = true;
  }

  /** Hammer smash: shockwave, shattering cells, big shake. */
  onSmash(res) {
    const now = performance.now();
    const { r: cr, c: cc } = res.center;
    const delayFor = (cell) => Math.max(Math.abs(cell.r - cr), Math.abs(cell.c - cc)) * 55;
    for (const cell of res.clearedCells) {
      this.clearing.push({ r: cell.r, c: cell.c, color: cell.color, kind: 'block', start: now, delay: delayFor(cell), spawned: false });
    }
    for (const cell of res.cratesSmashed) {
      this.clearing.push({ r: cell.r, c: cell.c, kind: 'crate', start: now, delay: delayFor(cell), spawned: false });
    }
    for (const cell of res.iceHits) {
      this.cellFx.push({ r: cell.r, c: cell.c, start: now + delayFor(cell), spawned: false });
    }
    this.shocks.push({ r: cr, c: cc, start: now });
    const g = this.refreshGridRect();
    if (res.points.total > 0) {
      this.popup(`+${res.points.total}`, g.left + (cc + 0.5) * g.cell, g.top + (cr + 0.5) * g.cell, 'pop-score');
    }
    this.shake('shake-big');
    this.dirty = true;
  }

  _celebrate(res) {
    const g = this.refreshGridRect();
    const px = g.left + (res.col + res.piece.w / 2) * g.cell;
    const py = g.top + (res.row + res.piece.h / 2) * g.cell;
    const boardCx = g.left + (this.N * g.cell) / 2;
    const boardCy = g.top + (this.N * g.cell) / 2;

    this.popup(`+${res.points.total}`, px, py, 'pop-score');

    const praise = [...this.cfg.PRAISE].reverse().find((p) => res.lines >= p.lines);
    if (praise) this.popup(praise.text, boardCx, boardCy - g.cell * 0.6, 'pop-praise');
    if (res.comboCount >= 2) {
      this.popup(`Combo ×${res.comboCount}!`, boardCx, boardCy + (praise ? g.cell * 0.55 : 0), 'pop-combo');
    }
    if (res.allClear) {
      this.popup(`Board Clear! +${res.points.allClear}`, boardCx, boardCy + g.cell * 1.6, 'pop-allclear');
    }
    this.shake(res.lines >= 3 ? 'shake-big' : res.lines === 2 ? 'shake' : 'pulse');
  }

  shake(cls) {
    const wrap = this.els.boardWrap;
    wrap.classList.remove('shake', 'shake-big', 'pulse');
    void wrap.offsetWidth;
    wrap.classList.add(cls);
  }

  popup(text, x, y, cls) {
    const el = document.createElement('div');
    el.className = `popup ${cls}`;
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.addEventListener('animationend', () => el.remove(), { once: true });
    this.els.popups.appendChild(el);
    setTimeout(() => el.remove(), 2500);
  }

  /* ================= Gem flights ================= */

  flyGems(cells, onArrive) {
    if (!cells.length) return;
    const A = this.cfg.ANIM;
    const g = this.refreshGridRect();
    const target = this.objectiveEls.get(OBJECTIVE.GEMS)?.icon || this.els.score;
    const size = g.cell * 0.62;

    this.gemsInFlight += cells.length;
    this._renderObjectiveValues();

    cells.forEach((cell, i) => {
      const x0 = g.left + (cell.c + 0.5) * g.cell;
      const y0 = g.top + (cell.r + 0.5) * g.cell;
      const el = document.createElement('div');
      el.className = 'gem-fly';
      el.innerHTML = GEM_SVG;
      el.style.width = el.style.height = `${size}px`;
      el.style.left = `${-size / 2}px`;
      el.style.top = `${-size / 2}px`;
      el.style.transform = `translate(${x0}px, ${y0}px)`;
      this.els.popups.appendChild(el);

      let landed = false;
      const land = () => {
        if (landed) return;
        landed = true;
        el.remove();
        this.gemsInFlight = Math.max(0, this.gemsInFlight - 1);
        this._renderObjectiveValues();
        const chip = this.objectiveEls.get(OBJECTIVE.GEMS)?.chip;
        if (chip) this._restartClass(chip, 'bump');
        onArrive?.(i);
      };

      const tr = target.getBoundingClientRect();
      const x1 = tr.left + tr.width / 2;
      const y1 = tr.top + tr.height / 2;
      const mx = (x0 + x1) / 2 + (x0 < x1 ? -1 : 1) * g.cell * 1.2;
      const my = Math.min(y0, y1) - g.cell * 0.8;
      const endScale = Math.max(0.4, tr.height / size);
      if (typeof el.animate !== 'function') {
        setTimeout(land, A.GEM_FLIGHT_MS);
        return;
      }
      const anim = el.animate(
        [
          { transform: `translate(${x0}px, ${y0}px) scale(1) rotate(0deg)`, opacity: 1 },
          { transform: `translate(${x0}px, ${y0 - g.cell * 0.5}px) scale(1.35) rotate(-12deg)`, opacity: 1, offset: 0.18 },
          { transform: `translate(${mx}px, ${my}px) scale(1.1) rotate(8deg)`, opacity: 1, offset: 0.55 },
          { transform: `translate(${x1}px, ${y1}px) scale(${endScale}) rotate(0deg)`, opacity: 0.9 },
        ],
        { duration: A.GEM_FLIGHT_MS, delay: i * A.GEM_FLIGHT_STAGGER_MS, easing: 'cubic-bezier(.45,0,.55,1)', fill: 'both' }
      );
      anim.onfinish = land;
      anim.oncancel = land;
    });
  }

  /* ================= Particles ================= */

  _spawnParticles(item) {
    const F = this.cfg.FX;
    if (this.particles.length >= F.MAX_PARTICLES) return;
    const g = this.gridRect;
    const cx = g.left + (item.c + 0.5) * g.cell;
    const cy = g.top + (item.r + 0.5) * g.cell;
    let colors;
    let count = F.PARTICLES_PER_CELL;
    if (item.kind === 'crate') {
      colors = ['#c98d4e', '#8a5426', '#e6b47a', '#5a3312'];
      count += 3;
    } else if (item.kind === 'ice') {
      colors = ['#ffffff', '#d8f3ff', '#9fdcff'];
      count += 2;
    } else {
      const base = this._themeColor(item.color);
      colors = [base, shadeHex(base, 0.45), '#ffffff'];
    }
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 80 + Math.random() * 260;
      this.particles.push({
        x: cx + (Math.random() - 0.5) * g.cell * 0.6,
        y: cy + (Math.random() - 0.5) * g.cell * 0.6,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 200,
        size: g.cell * (0.08 + Math.random() * 0.14) * (item.kind === 'crate' ? 1.3 : 1),
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 12,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.45,
        color: colors[(Math.random() * colors.length) | 0],
        stretch: item.kind === 'crate' ? 2.2 : 1,
      });
    }
  }

  celebrateWin() {
    const g = this.refreshGridRect();
    const span = this.N * g.cell;
    const colors = [...this.theme.palette, '#ffffff', this.cfg.GEM_COLOR];
    for (let i = 0; i < this.cfg.FX.CONFETTI; i++) {
      const fromLeft = i % 2 === 0;
      this.particles.push({
        x: g.left + (fromLeft ? 0 : span),
        y: g.top + span * (0.6 + Math.random() * 0.4),
        vx: (fromLeft ? 1 : -1) * (180 + Math.random() * 420),
        vy: -(700 + Math.random() * 700),
        size: g.cell * (0.12 + Math.random() * 0.12),
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 16,
        life: 0,
        maxLife: 1.4 + Math.random() * 0.9,
        color: colors[(Math.random() * colors.length) | 0],
        stretch: 1.8,
      });
    }
    this.shake('pulse');
  }

  _drawFx(dt) {
    const ctx = this.fctx;
    const G = this.cfg.FX.GRAVITY;
    const neon = this.theme.style === 'neon';
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    if (neon) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
    }
    const alive = [];
    for (const p of this.particles) {
      p.life += dt;
      if (p.life >= p.maxLife) continue;
      p.vy += G * dt;
      p.vx *= 1 - 0.6 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      const k = 1 - p.life / p.maxLife;
      ctx.globalAlpha = Math.min(1, k * 1.5);
      if (neon) {
        // Electric streak along the velocity: a wide soft halo plus a bright core,
        // with a slight zig-zag so it reads as a spark rather than a dash.
        const tx = p.x - p.vx * 0.06;
        const ty = p.y - p.vy * 0.06;
        const mx = (p.x + tx) / 2 + (Math.random() - 0.5) * p.size * 0.8;
        const my = (p.y + ty) / 2 + (Math.random() - 0.5) * p.size * 0.8;
        const w = Math.max(1, p.size * 0.42 * (0.4 + 0.6 * k));
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = Math.min(1, k * 1.5) * 0.35;
        ctx.lineWidth = w * 3.2;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(mx, my);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.globalAlpha = Math.min(1, k * 1.5);
        ctx.lineWidth = w;
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        const s = p.size * (0.5 + 0.5 * k);
        ctx.fillRect((-s * p.stretch) / 2, -s / 2, s * p.stretch, s);
        ctx.restore();
      }
      alive.push(p);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    this.particles = alive;
    this.fxHasContent = alive.length > 0;
  }

  /* ================= HUD ================= */

  _restartClass(el, cls) {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  /**
   * Switch the header layout. Adventure and Daily share the objective layout.
   * @param {string} mode
   * @param {{label?:string, value?:string|number, title?:string}} [info]
   */
  setMode(mode, info = {}) {
    this.els.hud.dataset.mode = mode === MODE.CLASSIC ? 'classic' : 'adventure';
    this.els.hud.dataset.sub = mode;
    if (mode !== MODE.CLASSIC) {
      this.els.levelLabel.textContent = info.label ?? 'Level';
      this.els.levelNum.textContent = info.value ?? '';
      this.els.levelTitle.textContent = info.title ?? '';
    }
  }

  setScore(value, instant = false) {
    const s = this.scoreAnim;
    if (instant) {
      s.shown = s.from = s.to = value;
      this.els.score.textContent = fmt(value);
      return;
    }
    if (value === s.to) return;
    s.from = s.shown;
    s.to = value;
    s.start = performance.now();
    if (value > s.from) this._restartClass(this.els.score, 'bump');
  }

  _tickScore(now) {
    const s = this.scoreAnim;
    if (s.shown === s.to) return;
    const t = clamp((now - s.start) / this.cfg.ANIM.SCORE_COUNT_MS);
    const v = t >= 1 ? s.to : Math.round(s.from + (s.to - s.from) * easeOutCubic(t));
    if (v !== s.shown) {
      s.shown = v;
      this.els.score.textContent = fmt(v);
    }
  }

  setBest(value) {
    this.els.best.textContent = fmt(value);
  }

  setCombo(count, movesSinceClear, grace) {
    const { combo, comboCount, comboPips } = this.els;
    const active = count >= 2;
    combo.classList.toggle('show', active);
    if (!active) return;
    comboCount.textContent = count;
    const left = Math.max(0, grace - movesSinceClear);
    if (comboPips.childElementCount !== grace) {
      comboPips.innerHTML = '';
      for (let i = 0; i < grace; i++) comboPips.appendChild(document.createElement('i'));
    }
    [...comboPips.children].forEach((pip, i) => pip.classList.toggle('on', i < left));
  }

  buildObjectives(objectives) {
    const host = this.els.objectives;
    host.innerHTML = '';
    this.objectiveEls.clear();
    this.gemsInFlight = 0;
    for (const o of objectives) {
      const chip = document.createElement('div');
      chip.className = `obj obj-${o.type}`;
      if (o.type === OBJECTIVE.GEMS) {
        chip.innerHTML = `<span class="obj-icon">${GEM_SVG}</span><b class="obj-value"></b><span class="obj-check" aria-hidden="true">✓</span>`;
        chip.setAttribute('aria-label', 'Gems remaining');
      } else {
        chip.innerHTML = `<div class="obj-bar"><i></i></div><span class="obj-value"></span><span class="obj-check" aria-hidden="true">✓</span>`;
        chip.setAttribute('aria-label', 'Score target');
      }
      host.appendChild(chip);
      this.objectiveEls.set(o.type, {
        chip,
        icon: chip.querySelector('.obj-icon'),
        value: chip.querySelector('.obj-value'),
        bar: chip.querySelector('.obj-bar i'),
      });
    }
    this.lastObjectives = objectives.map((o) => ({ ...o }));
    this._renderObjectiveValues();
  }

  updateObjectives(objectives) {
    this.lastObjectives = objectives.map((o) => ({ ...o }));
    this._renderObjectiveValues();
  }

  _renderObjectiveValues() {
    for (const o of this.lastObjectives) {
      const refs = this.objectiveEls.get(o.type);
      if (!refs) continue;
      let done;
      if (o.type === OBJECTIVE.GEMS) {
        const shown = Math.max(0, o.progress - this.gemsInFlight);
        const remaining = Math.max(0, o.target - shown);
        refs.value.textContent = remaining;
        done = remaining === 0;
      } else {
        const p = clamp(o.progress / o.target);
        refs.bar.style.width = `${p * 100}%`;
        refs.value.textContent = `${fmt(Math.min(o.progress, o.target))} / ${fmt(o.target)}`;
        done = p >= 1;
      }
      refs.chip.classList.toggle('done', done);
    }
  }

  setMoves(movesLeft) {
    const el = this.els.moves;
    if (movesLeft === null || movesLeft === undefined) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    const prev = this.els.movesValue.textContent;
    this.els.movesValue.textContent = movesLeft;
    el.classList.toggle('low', movesLeft <= 3);
    if (prev !== String(movesLeft)) this._restartClass(el, 'tick');
  }

  setMuted(muted) {
    this.els.btnMute.classList.toggle('muted', muted);
    this.els.btnMute.setAttribute('aria-pressed', String(muted));
    this.els.btnMute.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
  }

  /* ================= Power-up toolbar ================= */

  /**
   * @param {{counts:Object, stars:number, mode:string, daily:boolean, helpful:Set<string>|null,
   *          costs:Object, enabled:boolean}} s   `helpful`: tools to highlight during a rescue
   */
  setToolbar(s) {
    for (const [tool, btn] of Object.entries(this.els.tools)) {
      const n = s.counts[tool] ?? 0;
      const canBuy = !s.daily && n === 0 && s.stars >= s.costs[tool];
      btn.querySelector('.tool-count').textContent = n > 0 ? n : s.daily ? '0' : '+';
      btn.classList.toggle('empty', n === 0);
      btn.classList.toggle('buyable', canBuy);
      btn.classList.toggle('active', s.mode === tool);
      btn.classList.toggle('rescue-glow', !!s.helpful && s.helpful.has(tool));
      btn.disabled = !s.enabled;
      const name = this.cfg.POWERUPS.NAMES[tool];
      btn.setAttribute(
        'aria-label',
        n > 0 ? `${name}, ${n} left` : s.daily ? `${name}, none left` : `${name}, buy for ${s.costs[tool]} stars`
      );
    }
    this.els.stars.textContent = fmt(s.stars);
    this.els.board.parentElement.classList.toggle('targeting', s.mode === 'hammer');
    this.els.tray.classList.toggle('rotate-mode', s.mode === 'rotate');
    if (s.mode !== 'hammer') this.setReticle(null);
  }

  starsEarned(n) {
    const pill = this.els.starsPill;
    const r = pill.getBoundingClientRect();
    this.popup(`+${n} ★`, r.left + r.width / 2, r.top - 6, 'pop-stars');
    this._restartClass(pill, 'bump');
  }

  toast(text, ms = 2200) {
    const el = this.els.toast;
    el.textContent = text;
    el.hidden = false;
    this._restartClass(el, 'show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      el.classList.remove('show');
      this.toastTimer = setTimeout(() => (el.hidden = true), 250);
    }, ms);
  }

  showRescue(show) {
    this.els.rescue.hidden = !show;
    if (show) this._restartClass(this.els.rescue, 'show');
  }

  /* ================= Game over / reset ================= */

  playGameOver() {
    this.gameOverStart = performance.now();
    this.ghost = null;
    this.reticle = null;
    this.dirty = true;
  }

  reset() {
    this.gameOverStart = 0;
    this.ghost = null;
    this.reticle = null;
    this.clearing = [];
    this.cellFx = [];
    this.shocks = [];
    this.placing.clear();
    this.particles = [];
    this.fxHasContent = true;
    this.gemsInFlight = 0;
    this.els.popups.innerHTML = '';
    this.els.boardWrap.classList.remove('shake', 'shake-big', 'pulse');
    this.slotUid = this.slots.map(() => null);
    this.showRescue(false);
    this.dirty = true;
  }
}

export { easeOutCubic, easeOutBack, clamp };
