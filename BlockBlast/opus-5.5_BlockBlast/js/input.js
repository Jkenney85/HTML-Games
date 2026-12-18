/**
 * input.js — one Pointer Events path for touch, mouse, trackpad and pen.
 *
 * Dragging:
 *   Touch: the piece lifts and floats above the finger so it's never hidden.
 *   Mouse: the piece stays centred under the cursor.
 *   The piece animates from its tray size/position to full board size on pickup.
 *
 * Power-up tools (main.js owns which tool is active):
 *   rotate — a tap on a tray piece turns it; dragging still picks it up.
 *   hammer — hover (mouse) or press-and-slide (touch) aims a 3×3 reticle on
 *            the board; releasing on a cell smashes there.
 *   R key  — turns the piece being dragged, or the tray piece under the mouse.
 */

import { CONFIG } from './config.js';
import { clamp, easeOutCubic } from './renderer.js';

const TAP_SLOP_PX = 9;

export class InputController {
  /**
   * @param {object} opts
   * @param {HTMLElement} opts.trayEl
   * @param {HTMLElement} opts.boardEl
   * @param {import('./renderer.js').Renderer} opts.renderer
   * @param {import('./engine.js').GameEngine} opts.engine
   * @param {() => boolean} opts.canInteract   pieces can be dragged
   * @param {() => boolean} opts.canUseTools   power-ups can be used
   * @param {() => (string|null)} opts.getTool active tool: 'rotate' | 'hammer' | null
   * @param {(index:number, piece:object) => void} opts.onPickup
   * @param {(index:number, row:number, col:number) => boolean} opts.onDrop
   * @param {(index:number, opts:{dragging:boolean}) => (object|null)} opts.onRotate
   *        rotate tray piece `index`; returns the new piece, or null if it didn't turn
   * @param {(row:number, col:number) => void} opts.onHammer
   */
  constructor({
    trayEl, boardEl, renderer, engine, canInteract, canUseTools, getTool,
    onPickup, onDrop, onRotate, onHammer, config = CONFIG,
  }) {
    this.trayEl = trayEl;
    this.boardEl = boardEl;
    this.renderer = renderer;
    this.engine = engine;
    this.canInteract = canInteract;
    this.canUseTools = canUseTools;
    this.getTool = getTool;
    this.onPickup = onPickup;
    this.onDrop = onDrop;
    this.onRotate = onRotate;
    this.onHammer = onHammer;
    this.cfg = config.INPUT;
    this.drag = null;
    this.pendingTap = null;
    this.aim = null;
    this.hoverSlot = -1;
    this.raf = 0;

    this._down = this._down.bind(this);
    this._move = this._move.bind(this);
    this._up = this._up.bind(this);
    this._cancel = this._cancel.bind(this);
    this._tick = this._tick.bind(this);

    trayEl.addEventListener('pointerdown', this._down);
    trayEl.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const slot = e.target.closest('.tray-slot');
      this.hoverSlot = slot ? Number(slot.dataset.index) : -1;
    });
    trayEl.addEventListener('pointerleave', () => (this.hoverSlot = -1));

    boardEl.addEventListener('pointerdown', (e) => this._boardDown(e));
    boardEl.addEventListener('pointermove', (e) => this._boardHover(e));
    boardEl.addEventListener('pointerleave', (e) => {
      if (!this.aim && e.pointerType === 'mouse') this.renderer.setReticle(null);
    });

    window.addEventListener('pointermove', this._move, { passive: false });
    window.addEventListener('pointerup', this._up);
    window.addEventListener('pointercancel', this._cancel);
    window.addEventListener('blur', this._cancel);
    window.addEventListener('keydown', (e) => this._key(e));
  }

  get active() {
    return !!this.drag;
  }

  /* ================= Keyboard ================= */

  _key(e) {
    // Escape cancels a drag or an aim first; main.js only acts if nothing was cancelled.
    if (e.key === 'Escape' && (this.drag || this.aim || this.pendingTap)) {
      e.preventDefault();
      this._cancel();
      return;
    }
    if ((e.key === 'r' || e.key === 'R') && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat) {
      if (!this.canUseTools()) return;
      if (this.drag) {
        e.preventDefault();
        this._rotateDragged();
      } else if (this.hoverSlot >= 0 && this.engine.tray[this.hoverSlot]) {
        e.preventDefault();
        this.onRotate(this.hoverSlot, { dragging: false });
      }
    }
  }

  _rotateDragged() {
    const d = this.drag;
    const piece = this.onRotate(d.index, { dragging: true });
    if (!piece) return;
    d.piece = piece;
    const geo = this.renderer.redrawDrag(piece);
    if (geo) {
      d.w = geo.w;
      d.h = geo.h;
      d.targetOff = this._offsetFor(d.type, geo.h);
    }
    d.target = undefined; // force a ghost refresh
    this._update();
  }

  /* ================= Tray: drag / rotate-tap ================= */

  _offsetFor(type, pieceHeight) {
    if (type === 'touch') {
      return Math.max(this.cfg.TOUCH_DRAG_OFFSET_Y, pieceHeight / 2 + this.cfg.TOUCH_MIN_CLEARANCE);
    }
    if (type === 'pen') return this.cfg.PEN_DRAG_OFFSET_Y;
    return this.cfg.MOUSE_DRAG_OFFSET_Y;
  }

  _down(e) {
    if (this.drag || this.pendingTap || !e.isPrimary) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const slot = e.target.closest('.tray-slot');
    if (!slot) return;
    const index = Number(slot.dataset.index);
    const piece = this.engine.tray[index];
    if (!piece) return;

    // Rotate tool: wait to see whether this is a tap (turn) or a drag (pick up).
    if (this.getTool() === 'rotate' && this.canUseTools()) {
      e.preventDefault();
      this.pendingTap = { index, pointerId: e.pointerId, x: e.clientX, y: e.clientY, type: e.pointerType || 'mouse', slot };
      return;
    }
    if (!this.canInteract()) return;
    e.preventDefault();
    this._startDrag(index, piece, e, slot);
  }

  _startDrag(index, piece, e, slot) {
    const type = e.pointerType || 'mouse';
    const geo = this.renderer.beginDrag(index, piece);
    this.drag = {
      index,
      piece,
      type,
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      w: geo.w,
      h: geo.h,
      start: performance.now(),
      startScale: geo.startScale,
      // Start exactly where the tray piece is, then ease to the hover position.
      startDx: geo.slotCx - e.clientX,
      startOff: e.clientY - geo.slotCy,
      targetOff: this._offsetFor(type, geo.h),
      target: null,
    };
    try {
      slot.setPointerCapture(e.pointerId);
    } catch {
      /* not critical */
    }
    this.onPickup(index, piece);
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this._tick);
  }

  _move(e) {
    const t = this.pendingTap;
    if (t && e.pointerId === t.pointerId) {
      e.preventDefault();
      if (Math.hypot(e.clientX - t.x, e.clientY - t.y) > TAP_SLOP_PX) {
        this.pendingTap = null;
        const piece = this.engine.tray[t.index];
        if (piece && this.canInteract()) this._startDrag(t.index, piece, e, t.slot);
      }
      return;
    }
    if (this.aim && e.pointerId === this.aim.pointerId) {
      e.preventDefault();
      this._aimAt(e.clientX, e.clientY);
      return;
    }
    const d = this.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    e.preventDefault();
    d.x = e.clientX;
    d.y = e.clientY;
  }

  _tick() {
    if (!this.drag) return;
    this._update();
    this.raf = requestAnimationFrame(this._tick);
  }

  _update() {
    const d = this.drag;
    const t = easeOutCubic(clamp((performance.now() - d.start) / this.cfg.LIFT_DURATION_MS));
    const dx = d.startDx * (1 - t);
    const off = d.startOff + (d.targetOff - d.startOff) * t;
    const scale = d.startScale + (1 - d.startScale) * t;
    const cx = d.x + dx;
    const cy = d.y - off;
    this.renderer.positionDrag(cx, cy, scale);

    // Snap: the piece's (full-size) top-left → nearest grid cell.
    const g = this.renderer.getGridGeometry();
    const col = Math.round((cx - d.w / 2 - g.left) / g.cell);
    const row = Math.round((cy - d.h / 2 - g.top) / g.cell);
    const valid = this.engine.canPlace(d.piece, row, col);
    const target = valid ? { row, col } : null;

    const same =
      d.target !== undefined &&
      ((target === null && d.target === null) ||
        (target && d.target && target.row === d.target.row && target.col === d.target.col));
    if (!same) {
      d.target = target;
      if (target) {
        const p = this.engine.predictClears(d.piece, row, col);
        this.renderer.setGhost({ piece: d.piece, row, col, rows: p.rows, cols: p.cols, crates: p.crates, gems: p.gems });
      } else {
        this.renderer.setGhost(null);
      }
    }
  }

  _up(e) {
    const t = this.pendingTap;
    if (t && e.pointerId === t.pointerId) {
      this.pendingTap = null;
      this.onRotate(t.index, { dragging: false });
      return;
    }
    const a = this.aim;
    if (a && e.pointerId === a.pointerId) {
      this.aim = null;
      this._aimAt(e.clientX, e.clientY);
      const cell = this.renderer.cellAt(e.clientX, e.clientY);
      if (e.pointerType !== 'mouse') this.renderer.setReticle(null);
      if (cell && this.getTool() === 'hammer' && this.canUseTools()) this.onHammer(cell.r, cell.c);
      return;
    }
    const d = this.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    d.x = e.clientX;
    d.y = e.clientY;
    // Finish the lift instantly so the drop matches what the player aimed at.
    d.start = -Infinity;
    this._update();
    this._finish(d.target);
  }

  _cancel() {
    this.pendingTap = null;
    if (this.aim) {
      this.aim = null;
      this.renderer.setReticle(null);
    }
    if (this.drag) this._finish(null);
  }

  _finish(target) {
    const d = this.drag;
    this.drag = null;
    cancelAnimationFrame(this.raf);
    this.renderer.setGhost(null);
    const placed = target ? this.onDrop(d.index, target.row, target.col) : false;
    if (placed) this.renderer.endDrag();
    else this.renderer.returnDrag();
  }

  /* ================= Board: hammer aiming ================= */

  _boardDown(e) {
    if (this.getTool() !== 'hammer' || !this.canUseTools() || this.drag || !e.isPrimary) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    this.renderer.refreshGridRect();
    this.aim = { pointerId: e.pointerId };
    try {
      this.boardEl.setPointerCapture(e.pointerId);
    } catch {
      /* not critical */
    }
    this._aimAt(e.clientX, e.clientY);
  }

  _boardHover(e) {
    if (e.pointerType !== 'mouse' || this.aim || this.getTool() !== 'hammer') return;
    this.renderer.refreshGridRect();
    this._aimAt(e.clientX, e.clientY);
  }

  _aimAt(x, y) {
    this.renderer.setReticle(this.renderer.cellAt(x, y));
  }
}
