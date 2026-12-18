/**
 * audio.js — zero-dependency procedural sound effects (Web Audio API).
 *
 * Every sound is synthesised at play time from oscillators and filtered noise,
 * so there are no audio files to load or cache.
 *
 * Signal chain:  voices → master gain (mute/volume) → compressor → speakers
 *
 * iOS/Safari only allow audio to start inside a user gesture, so
 * attachUnlock() listens for the first pointerdown/keydown (and keeps
 * listening, because iOS suspends the context when the app is backgrounded).
 *
 * Other modules can still subscribe to events:
 *   GameAudio.on('clear', (result, ctx) => { ... });
 */

import { CONFIG } from './config.js';

const EVENTS = [
  'pickup', 'place', 'clear', 'combo', 'obstacleHit', 'gemCollect', 'levelWin', 'gameOver',
  'rotate', 'hammerSmash', 'reroll', 'themeUnlock', 'stars',
];

const NOTE = (semitonesFromA4) => 440 * Math.pow(2, semitonesFromA4 / 12);
const C5 = NOTE(3); // 523.25 Hz
const PENTATONIC = [0, 2, 4, 7, 9]; // major pentatonic steps

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.volume = CONFIG.AUDIO.MASTER_VOLUME;
    this.listeners = new Map(EVENTS.map((e) => [e, new Set()]));
    this._noiseBuffer = null;
    this._lastPlayed = new Map();
    this._unlockHandler = () => this.unlock();
  }

  /* ================= Setup ================= */

  /** Unlock on the first (and every later) gesture; cheap after the first call. */
  attachUnlock() {
    window.addEventListener('pointerdown', this._unlockHandler, { capture: true, passive: true });
    window.addEventListener('keydown', this._unlockHandler, { capture: true, passive: true });
    window.addEventListener('touchend', this._unlockHandler, { capture: true, passive: true });
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC({ latencyHint: 'interactive' });
      } catch {
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 12;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.15;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);

      // Old iOS needs a buffer played inside the gesture to fully unlock.
      const silent = this.ctx.createBuffer(1, 1, 22050);
      const src = this.ctx.createBufferSource();
      src.buffer = silent;
      src.connect(this.ctx.destination);
      src.start(0);
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.master) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, t, 0.02);
    }
  }

  get _ready() {
    return !!this.ctx && this.ctx.state === 'running' && !this.muted;
  }

  /* ================= Events ================= */

  on(event, fn) {
    const set = this.listeners.get(event);
    if (!set) throw new Error(`Unknown audio event "${event}"`);
    set.add(fn);
    return () => set.delete(fn);
  }

  _emit(event, payload) {
    for (const fn of this.listeners.get(event)) {
      try {
        fn(payload, this.ctx);
      } catch (err) {
        console.warn('[audio]', event, err);
      }
    }
  }

  /** Allow at most one trigger of `key` every `ms` milliseconds. */
  _throttle(key, ms) {
    const now = performance.now();
    if (now - (this._lastPlayed.get(key) || 0) < ms) return false;
    this._lastPlayed.set(key, now);
    return true;
  }

  /* ================= Voice building blocks ================= */

  _noise() {
    if (!this._noiseBuffer) {
      const len = Math.floor(this.ctx.sampleRate * 1.0);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this._noiseBuffer = buf;
    }
    return this._noiseBuffer;
  }

  /**
   * One enveloped oscillator.
   * freq → freqEnd glides exponentially over `dur` if given.
   */
  _tone({ freq, freqEnd, type = 'sine', at = 0, dur = 0.2, gain = 0.2, attack = 0.004, filter, q = 0.7, detune = 0 }) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.detune.value = detune;
    osc.frequency.setValueAtTime(freq, t0);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    let node = osc;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filter;
      f.Q.value = q;
      node.connect(f);
      node = f;
    }
    node.connect(env);
    env.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  /** Enveloped, filtered white-noise burst. */
  _burst({ at = 0, dur = 0.1, gain = 0.2, type = 'bandpass', freq = 1000, freqEnd, q = 1, attack = 0.002 }) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = this._noise();
    src.playbackRate.value = 0.9 + Math.random() * 0.2;

    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t0);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
    f.Q.value = q;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    src.connect(f);
    f.connect(env);
    env.connect(this.master);
    const offset = Math.random() * 0.5;
    src.start(t0, offset);
    src.stop(t0 + dur + 0.05);
  }

  /** A struck-bell voice: fundamental plus inharmonic partials. */
  _bell(freq, { at = 0, dur = 0.6, gain = 0.16 } = {}) {
    this._tone({ freq, at, dur, gain, attack: 0.003 });
    this._tone({ freq: freq * 2.76, at, dur: dur * 0.45, gain: gain * 0.32, attack: 0.002 });
    this._tone({ freq: freq * 5.4, at, dur: dur * 0.2, gain: gain * 0.14, attack: 0.001 });
  }

  /** A marimba-like voice: warm sine body and a short bright attack. */
  _mallet(freq, { at = 0, dur = 0.4, gain = 0.2 } = {}) {
    this._tone({ freq, at, dur, gain, attack: 0.003 });
    this._tone({ freq: freq * 4, at, dur: 0.05, gain: gain * 0.35, attack: 0.001 });
    this._tone({ freq: freq * 10, at, dur: 0.02, gain: gain * 0.12, attack: 0.001 });
  }

  /* ================= Game hooks ================= */

  /** Grabbing a piece: crisp glass/wood tap. */
  onPickup(piece) {
    this._emit('pickup', piece);
    if (!this._ready || !this._throttle('pickup', 40)) return;
    const v = 0.95 + Math.random() * 0.1;
    this._tone({ freq: 2300 * v, type: 'sine', dur: 0.05, gain: 0.09 });
    this._tone({ freq: 880 * v, freqEnd: 760 * v, type: 'triangle', dur: 0.06, gain: 0.08 });
    this._burst({ freq: 3200, q: 2.5, dur: 0.03, gain: 0.07 });
  }

  /** Snapping onto the grid: warm low thud, slightly deeper for bigger pieces. */
  onPlace(result) {
    this._emit('place', result);
    if (!this._ready || !this._throttle('place', 30)) return;
    const size = result?.piece?.size || 3;
    const base = 170 - Math.min(9, size) * 7;
    this._tone({ freq: base, freqEnd: base * 0.45, type: 'sine', dur: 0.2, gain: 0.42 });
    this._tone({ freq: base * 2, freqEnd: base, type: 'triangle', dur: 0.08, gain: 0.1, filter: 900 });
    this._burst({ type: 'lowpass', freq: 700, dur: 0.07, gain: 0.18 });
  }

  /** Line clear: shimmering chord sweep, richer and higher with more lines. */
  onClear(result) {
    this._emit('clear', result);
    if (!this._ready) return;
    const lines = Math.max(1, result?.lines || 1);
    const lift = [0, 0, 2, 4, 5, 7, 9][Math.min(lines, 6)];
    const root = C5 * Math.pow(2, lift / 12);
    const chord = [1, 1.25, 1.5]; // major triad
    if (lines >= 2) chord.push(2);
    if (lines >= 3) chord.push(2.5, 3);
    if (lines >= 4) chord.push(4);

    chord.forEach((ratio, i) => {
      const at = i * 0.035;
      const f = root * ratio;
      this._tone({ freq: f, type: 'sine', at, dur: 0.75 + lines * 0.08, gain: 0.11, attack: 0.01 });
      this._tone({ freq: f * 2, type: 'triangle', at, dur: 0.35, gain: 0.03, detune: 6 });
    });
    this._burst({ type: 'highpass', freq: 2500, freqEnd: 9000, dur: 0.35 + lines * 0.05, gain: 0.05 + lines * 0.01, attack: 0.04 });
    if (lines >= 3) {
      this._tone({ freq: root / 2, freqEnd: root / 4, type: 'sine', dur: 0.5, gain: 0.2 });
    }
  }

  /** Combo: pentatonic chime that climbs one step per combo level. */
  onCombo(comboCount) {
    this._emit('combo', comboCount);
    if (!this._ready) return;
    const step = Math.min(14, Math.max(0, comboCount - 2));
    const noteAt = (k) => C5 * Math.pow(2, (Math.floor(k / 5) * 12 + PENTATONIC[k % 5]) / 12);
    this._bell(noteAt(step + 2), { at: 0.12, dur: 0.5, gain: 0.13 });
    this._bell(noteAt(step + 4), { at: 0.2, dur: 0.7, gain: 0.13 });
  }

  /** Ice cracking or a crate splintering. */
  onObstacleHit(type) {
    this._emit('obstacleHit', type);
    if (!this._ready || !this._throttle(`hit-${type}`, 60)) return;
    if (type === 'ice') {
      this._burst({ type: 'highpass', freq: 3800, dur: 0.14, gain: 0.16 });
      for (let i = 0; i < 4; i++) {
        this._tone({ freq: 2600 + Math.random() * 2800, at: 0.01 + Math.random() * 0.07, dur: 0.07 + Math.random() * 0.08, gain: 0.045 });
      }
    } else {
      this._burst({ type: 'bandpass', freq: 750, q: 1.3, dur: 0.11, gain: 0.32 });
      this._burst({ type: 'highpass', freq: 2400, dur: 0.025, gain: 0.12, at: 0.005 });
      this._tone({ freq: 190, freqEnd: 85, type: 'triangle', dur: 0.13, gain: 0.22 });
      this._burst({ type: 'bandpass', freq: 420, q: 2, dur: 0.08, gain: 0.14, at: 0.05 });
    }
  }

  /** Gem collected: bright bell ping that rises with each gem in a run. */
  onGemCollect(index = 0) {
    this._emit('gemCollect', index);
    if (!this._ready || !this._throttle('gem', 35)) return;
    const f = NOTE(10) * 2 * Math.pow(2, (Math.min(index, 10) * 2) / 12); // G6 upward
    this._bell(f, { dur: 0.55, gain: 0.11 });
    this._burst({ type: 'highpass', freq: 7000, dur: 0.06, gain: 0.03 });
  }

  /** Adventure level cleared: marimba arpeggio and a held chord. */
  onLevelWin(summary) {
    this._emit('levelWin', summary);
    if (!this._ready) return;
    const seq = [0, 4, 7, 12, 16, 19, 24];
    seq.forEach((s, i) => this._mallet(C5 * Math.pow(2, s / 12), { at: i * 0.085, dur: 0.45, gain: 0.17 }));
    [0, 4, 7, 12].forEach((s) => {
      this._tone({ freq: C5 * Math.pow(2, s / 12), type: 'triangle', at: 0.62, dur: 1.3, gain: 0.06, attack: 0.03, filter: 3000 });
    });
    this._bell(C5 * 4, { at: 0.62, dur: 1, gain: 0.07 });
  }

  /** Rotate power-up: crisp two-part mechanical click. */
  onRotate() {
    this._emit('rotate');
    if (!this._ready || !this._throttle('rotate', 50)) return;
    this._burst({ type: 'bandpass', freq: 4200, q: 4, dur: 0.018, gain: 0.22 });
    this._tone({ freq: 1900, freqEnd: 1400, type: 'square', dur: 0.025, gain: 0.05, filter: 5000 });
    this._burst({ type: 'bandpass', freq: 2600, q: 5, dur: 0.02, gain: 0.16, at: 0.045 });
    this._tone({ freq: 620, type: 'triangle', at: 0.045, dur: 0.05, gain: 0.08 });
  }

  /** Hammer: punchy low thump, a body knock and a crackle tail. */
  onHammerSmash() {
    this._emit('hammerSmash');
    if (!this._ready) return;
    this._tone({ freq: 130, freqEnd: 38, type: 'sine', dur: 0.35, gain: 0.6 });
    this._tone({ freq: 260, freqEnd: 90, type: 'triangle', dur: 0.12, gain: 0.2, filter: 1200 });
    this._burst({ type: 'lowpass', freq: 1400, freqEnd: 200, dur: 0.25, gain: 0.35 });
    for (let i = 0; i < 6; i++) {
      this._burst({ type: 'bandpass', freq: 1800 + Math.random() * 3500, q: 3, at: 0.04 + i * 0.03 + Math.random() * 0.02, dur: 0.03, gain: 0.08 });
    }
  }

  /** Reroll: quick card-shuffle whoosh with riffle ticks. */
  onReroll() {
    this._emit('reroll');
    if (!this._ready || !this._throttle('reroll', 120)) return;
    this._burst({ type: 'bandpass', freq: 900, freqEnd: 4500, q: 0.8, dur: 0.28, gain: 0.16, attack: 0.06 });
    for (let i = 0; i < 7; i++) {
      this._burst({ type: 'highpass', freq: 3000 + i * 250, at: 0.03 + i * 0.028, dur: 0.012, gain: 0.07 });
    }
    this._tone({ freq: 520, freqEnd: 880, type: 'triangle', at: 0.2, dur: 0.12, gain: 0.06 });
  }

  /** Theme unlocked: bright rising chime. */
  onThemeUnlock() {
    this._emit('themeUnlock');
    if (!this._ready) return;
    [0, 7, 12, 16, 19].forEach((s, i) => this._bell(C5 * 2 * Math.pow(2, s / 12), { at: i * 0.06, dur: 0.8, gain: 0.1 }));
    this._burst({ type: 'highpass', freq: 6000, freqEnd: 12000, dur: 0.5, gain: 0.04, attack: 0.05 });
  }

  /** Stars earned: small sparkly double ping. */
  onStars(count = 1) {
    this._emit('stars', count);
    if (!this._ready || !this._throttle('stars', 80)) return;
    this._bell(NOTE(15) * 2, { dur: 0.35, gain: 0.08 });
    this._bell(NOTE(19) * 2, { at: 0.07, dur: 0.45, gain: 0.08 });
  }

  /** Out of moves / space: gentle descending tones. */
  onGameOver(summary) {
    this._emit('gameOver', summary);
    if (!this._ready) return;
    [7, 4, 0, -5].forEach((s, i) => {
      this._tone({ freq: NOTE(-2 + s), type: 'triangle', at: i * 0.22, dur: 0.55, gain: 0.13, attack: 0.02, filter: 1800 });
    });
  }
}

export const GameAudio = new SoundEngine();

/**
 * Haptics — short navigator.vibrate() pulses where supported (Android
 * Chrome; ignored silently elsewhere, e.g. iOS Safari has no Vibration API).
 */
export const Haptics = {
  enabled: true,
  supported: typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function',
  pulse(pattern) {
    if (!this.enabled || !this.supported) return;
    try {
      navigator.vibrate(pattern);
    } catch {
      /* some browsers throw without a user gesture */
    }
  },
};
