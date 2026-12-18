// Unified input: pointer (touch, pen, mouse) hold-to-fire with 1:1 horizontal
// drag; releasing the hold can launch a Champion. Keyboard: Arrow keys / A-D to
// move, Space to fire, Shift for a Champion, E / Enter for the Rocket Barrage.

export class Input {
  constructor(surface) {
    this.surface = surface;
    this.enabled = false;
    this.pointerId = null;
    this.pointerDown = false;
    this.lastX = 0;
    this.dragPx = 0;           // horizontal drag (CSS px) not yet consumed
    this.keys = new Set();
    this.released = false;     // a hold-to-fire ended since the last consumeRelease()
    this.championPress = false;
    this.ultPress = false;
    this.onFirstGesture = null;
    this.onPause = null;

    this.handleDown = this.handleDown.bind(this);
    this.handleMove = this.handleMove.bind(this);
    this.handleUp = this.handleUp.bind(this);
    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleKeyUp = this.handleKeyUp.bind(this);
    this.releaseAll = this.releaseAll.bind(this);
  }

  attach() {
    const s = this.surface;
    s.addEventListener('pointerdown', this.handleDown);
    s.addEventListener('pointermove', this.handleMove);
    s.addEventListener('pointerup', this.handleUp);
    s.addEventListener('pointercancel', this.handleUp);
    s.addEventListener('lostpointercapture', this.handleUp);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.releaseAll);

    // No pinch-zoom, double-tap zoom, rubber-banding or long-press menus.
    const stop = (e) => e.preventDefault();
    s.addEventListener('touchstart', stop, { passive: false });
    s.addEventListener('touchmove', stop, { passive: false });
    document.addEventListener('gesturestart', stop, { passive: false });
    document.addEventListener('dblclick', stop, { passive: false });
    s.addEventListener('contextmenu', stop);
  }

  gesture() {
    if (this.onFirstGesture) this.onFirstGesture();
  }

  handleDown(e) {
    this.gesture();
    if (!this.enabled || this.pointerId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.pointerId = e.pointerId;
    this.pointerDown = true;
    this.lastX = e.clientX;
    try { this.surface.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    e.preventDefault();
  }

  handleMove(e) {
    if (e.pointerId !== this.pointerId) return;
    // Use coalesced events where available for the smoothest tracking.
    const list = e.getCoalescedEvents ? e.getCoalescedEvents() : null;
    const x = list && list.length ? list[list.length - 1].clientX : e.clientX;
    this.dragPx += x - this.lastX;
    this.lastX = x;
  }

  handleUp(e) {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    if (this.pointerDown && this.enabled && e.type !== 'pointercancel') this.released = true;
    this.pointerDown = false;
  }

  handleKeyDown(e) {
    const k = e.key;
    if (k === ' ' || k === 'Spacebar' || k.startsWith('Arrow')) e.preventDefault();
    if (k === 'Escape' || k === 'p' || k === 'P') {
      if (!e.repeat && this.onPause) this.onPause();
      return;
    }
    this.gesture();
    if (!e.repeat && this.enabled) {
      if (k === 'Shift') { this.championPress = true; return; }
      if (k === 'e' || k === 'E' || k === 'Enter') { e.preventDefault(); this.ultPress = true; return; }
    }
    this.keys.add(normalize(k));
  }

  handleKeyUp(e) {
    this.keys.delete(normalize(e.key));
  }

  releaseAll() {
    this.keys.clear();
    this.pointerDown = false;
    this.pointerId = null;
    this.dragPx = 0;
    this.released = false;
    this.championPress = false;
    this.ultPress = false;
  }

  /** True once after a touch / click hold ends. */
  consumeRelease() {
    const r = this.released;
    this.released = false;
    return r;
  }

  consumeChampion() {
    const r = this.championPress;
    this.championPress = false;
    return r;
  }

  consumeUlt() {
    const r = this.ultPress;
    this.ultPress = false;
    return r;
  }

  /** Horizontal drag since the last call, in CSS pixels. */
  consumeDrag() {
    const d = this.dragPx;
    this.dragPx = 0;
    return d;
  }

  /** -1, 0 or 1 from the keyboard. */
  get axis() {
    return (this.keys.has('right') ? 1 : 0) - (this.keys.has('left') ? 1 : 0);
  }

  get firing() {
    return this.enabled && (this.pointerDown || this.keys.has('fire'));
  }
}

function normalize(k) {
  switch (k) {
    case 'ArrowLeft': case 'a': case 'A': return 'left';
    case 'ArrowRight': case 'd': case 'D': return 'right';
    case ' ': case 'Spacebar': case 'ArrowUp': case 'w': case 'W': return 'fire';
    default: return k;
  }
}
