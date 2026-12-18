// Procedural Web Audio sound effects: no audio files. Every game event calls
// one of the on*() hooks below. Busy events are rate-limited, and everything
// goes through a compressor, so a 300-unit brawl never clips.

import { storage } from './storage.js';

const VOLUME = 0.55;

class AudioFX {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.muted = !!storage.get('muted');
    this.last = Object.create(null);
    this.gateStreak = 0;
    this.lastGateAt = 0;

    // iOS / Safari only allow audio after a user gesture: unlock on the first one.
    const unlock = () => this.unlock();
    for (const ev of ['pointerdown', 'keydown', 'touchend']) {
      window.addEventListener(ev, unlock, { capture: true, passive: true });
    }
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      const ctx = new Ctx();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.2;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : VOLUME;
      this.master.connect(comp).connect(ctx.destination);

      // One second of white noise, reused by every noisy effect.
      this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

      // A silent blip fully unlocks iOS output.
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      src.connect(ctx.destination);
      src.start(0);
      this.ctx = ctx;
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
    } catch {
      this.ctx = null;
    }
  }

  setMuted(m) {
    this.muted = m;
    storage.set({ muted: m });
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : VOLUME, this.ctx.currentTime, 0.02);
  }

  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {}); }
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); }

  // ---- building blocks ------------------------------------------------------

  get ready() { return !!this.ctx && !this.muted && this.ctx.state === 'running'; }

  throttle(name, ms) {
    const now = performance.now();
    if (this.last[name] && now - this.last[name] < ms) return false;
    this.last[name] = now;
    return true;
  }

  /** Gain envelope: quick attack, exponential decay. */
  env(t, gain, attack, dur) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    return g;
  }

  filter(type, freq, q = 0.8, t = 0, to = null, dur = 0) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    return f;
  }

  tone({ type = 'sine', freq = 440, to = null, dur = 0.1, gain = 0.2, attack = 0.005, delay = 0, detune = 0, filter = null }) {
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.detune.value = detune;
    osc.frequency.setValueAtTime(freq, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = this.env(t, gain, attack, dur);
    let node = osc;
    if (filter) {
      const f = this.filter(filter.type, filter.freq, filter.q ?? 0.8, t, filter.to, dur);
      node.connect(f); node = f;
    }
    node.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  noise({ dur = 0.1, gain = 0.2, attack = 0.002, delay = 0, type = 'lowpass', freq = 1000, to = null, q = 0.8 }) {
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = dur > 0.9;
    const f = this.filter(type, freq, q, t, to, dur);
    const g = this.env(t, gain, attack, dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  // ---- game event hooks ---------------------------------------------------

  /** Soft pneumatic pop, pitch-varied so rapid fire never sounds robotic. */
  onFire() {
    if (!this.ready || !this.throttle('fire', 55)) return;
    const p = 0.88 + Math.random() * 0.24;
    this.noise({ dur: 0.07, gain: 0.16, type: 'lowpass', freq: 1400 * p, to: 260, q: 1.2 });
    this.tone({ type: 'sine', freq: 210 * p, to: 95 * p, dur: 0.08, gain: 0.2 });
  }

  /** Bright ascending chime; consecutive triggers climb in pitch. */
  onGateMultiply(gate, clones) {
    if (!this.ready || !this.throttle('gate', 70)) return;
    const now = performance.now();
    this.gateStreak = now - this.lastGateAt < 420 ? Math.min(this.gateStreak + 1, 14) : 0;
    this.lastGateAt = now;
    const base = (gate.op === 'mul' ? 880 : 740) * Math.pow(2, this.gateStreak / 24);
    const lift = 1 + Math.min(clones, 20) * 0.004;
    this.tone({ type: 'sine', freq: base, to: base * 1.06 * lift, dur: 0.28, gain: 0.09 });
    this.tone({ type: 'triangle', freq: base * 2, dur: 0.18, gain: 0.035, delay: 0.015 });
    this.tone({ type: 'sine', freq: base * 3.01, dur: 0.12, gain: 0.02, delay: 0.03 });
  }

  /** Crisp, subtle percussive snap (max ~15 per second). */
  onClash() {
    if (!this.ready || !this.throttle('clash', 66)) return;
    this.noise({ dur: 0.035, gain: 0.11, type: 'highpass', freq: 2600 + Math.random() * 900, q: 0.7 });
    this.tone({ type: 'square', freq: 1500, to: 600, dur: 0.025, gain: 0.025 });
  }

  /** Satisfying thud on base impact. */
  onBaseHit(heavy = false) {
    if (!this.ready || !this.throttle(heavy ? 'baseHeavy' : 'base', heavy ? 120 : 70)) return;
    const g = heavy ? 2 : 1;
    this.tone({ type: 'sine', freq: heavy ? 90 : 120, to: 42, dur: heavy ? 0.4 : 0.18, gain: 0.26 * g });
    this.noise({ dur: heavy ? 0.25 : 0.1, gain: 0.12 * g, type: 'lowpass', freq: heavy ? 900 : 500, to: 120 });
  }

  /** Red gate swallowing a unit. */
  onGateShrink() {
    if (!this.ready || !this.throttle('shrink', 90)) return;
    this.tone({ type: 'square', freq: 320, to: 110, dur: 0.14, gain: 0.07, filter: { type: 'lowpass', freq: 1200 } });
  }

  /** Rubber pillar boing. */
  onBump() {
    if (!this.ready || !this.throttle('bump', 140)) return;
    this.tone({ type: 'sine', freq: 260, to: 520, dur: 0.1, gain: 0.06 });
    this.tone({ type: 'sine', freq: 520, to: 300, dur: 0.12, gain: 0.04, delay: 0.08 });
  }

  /** Spinner contact: a saw zip when lethal, a paddle thwack otherwise. */
  onBlade(lethal) {
    if (!this.ready || !this.throttle('blade', 70)) return;
    if (lethal) {
      this.noise({ dur: 0.06, gain: 0.08, type: 'highpass', freq: 4200 });
      this.tone({ type: 'sawtooth', freq: 2200, to: 900, dur: 0.05, gain: 0.03 });
    } else {
      this.noise({ dur: 0.05, gain: 0.08, type: 'bandpass', freq: 900, q: 2 });
    }
  }

  /** Heavy Champion footstep. */
  onChampionStep() {
    if (!this.ready || !this.throttle('step', 110)) return;
    this.tone({ type: 'sine', freq: 75, to: 38, dur: 0.16, gain: 0.2 });
    this.noise({ dur: 0.08, gain: 0.06, type: 'lowpass', freq: 260 });
  }

  /** The gold bar just filled. */
  onChampionReady() {
    if (!this.ready) return;
    this.tone({ type: 'triangle', freq: 988, dur: 0.16, gain: 0.1 });
    this.tone({ type: 'triangle', freq: 1319, dur: 0.3, gain: 0.1, delay: 0.1 });
  }

  /** Deep brassy synth horn / power-up chord. */
  onChampionLaunch() {
    if (!this.ready) return;
    const notes = [98, 146.8, 196, 246.9];   // G2 D3 G3 B3
    for (const [i, f] of notes.entries()) {
      for (const det of [-9, 9]) {
        this.tone({ type: 'sawtooth', freq: f * 0.94, to: f, dur: 0.85, gain: 0.05, attack: 0.04, detune: det,
                    delay: i * 0.012, filter: { type: 'lowpass', freq: 380, to: 2600, q: 1.4 } });
      }
    }
    this.tone({ type: 'sine', freq: 49, dur: 0.9, gain: 0.22, attack: 0.03 });
    this.noise({ dur: 0.3, gain: 0.08, type: 'bandpass', freq: 500, to: 2500, q: 0.8 });
  }

  /** The Rocket Barrage is ready. */
  onUltReady() {
    if (!this.ready) return;
    [523, 659, 880].forEach((f, i) => this.tone({ type: 'square', freq: f, dur: 0.12, gain: 0.05, delay: i * 0.07,
      filter: { type: 'lowpass', freq: 2400 } }));
  }

  /** Barrage start: a rising siren sweep. */
  onBarrage() {
    if (!this.ready) return;
    this.tone({ type: 'sawtooth', freq: 300, to: 900, dur: 0.5, gain: 0.06, filter: { type: 'lowpass', freq: 1800 } });
    this.tone({ type: 'sawtooth', freq: 900, to: 300, dur: 0.5, gain: 0.05, delay: 0.5, filter: { type: 'lowpass', freq: 1800 } });
  }

  /** Falling-rocket whistle. */
  onRocketLaunch() {
    if (!this.ready || !this.throttle('whistle', 120)) return;
    this.tone({ type: 'sine', freq: 2100, to: 650, dur: 0.55, gain: 0.035 });
  }

  /** Filtered white-noise boom with a sub-bass drop. */
  onRocketExplosion() {
    if (!this.ready || !this.throttle('boom', 50)) return;
    this.noise({ dur: 0.9, gain: 0.42, attack: 0.004, type: 'lowpass', freq: 3200, to: 140, q: 0.9 });
    this.tone({ type: 'sine', freq: 130, to: 32, dur: 0.7, gain: 0.45 });
    this.noise({ dur: 0.06, gain: 0.2, type: 'highpass', freq: 3000 });
  }

  onWave() {
    if (!this.ready) return;
    this.tone({ type: 'sawtooth', freq: 140, to: 110, dur: 0.35, gain: 0.06, filter: { type: 'lowpass', freq: 700 } });
  }

  onGateShift() {
    if (!this.ready) return;
    this.tone({ type: 'sine', freq: 500, to: 1000, dur: 0.18, gain: 0.08 });
    this.tone({ type: 'sine', freq: 750, to: 1500, dur: 0.18, gain: 0.05, delay: 0.06 });
  }

  /** Upbeat celebratory arpeggio fanfare. */
  onWin() {
    if (!this.ready) return;
    const arp = [523.3, 659.3, 784, 1046.5, 1318.5, 1568];
    arp.forEach((f, i) => this.tone({ type: 'triangle', freq: f, dur: 0.2, gain: 0.12, delay: i * 0.075 }));
    arp.forEach((f, i) => this.tone({ type: 'square', freq: f / 2, dur: 0.12, gain: 0.03, delay: i * 0.075,
      filter: { type: 'lowpass', freq: 1800 } }));
    for (const f of [523.3, 659.3, 784, 1046.5]) {
      this.tone({ type: 'triangle', freq: f, dur: 0.9, gain: 0.07, delay: 0.5, attack: 0.02 });
    }
    this.noise({ dur: 0.5, gain: 0.05, type: 'highpass', freq: 6000, delay: 0.5 });
  }

  onLose() {
    if (!this.ready) return;
    [392, 349.2, 311.1, 233.1].forEach((f, i) => this.tone({ type: 'sawtooth', freq: f, to: f * 0.97, dur: 0.3, gain: 0.07,
      delay: i * 0.16, filter: { type: 'lowpass', freq: 1200 } }));
    this.tone({ type: 'sine', freq: 80, to: 40, dur: 0.8, gain: 0.2, delay: 0.5 });
  }

  /** Rapid pitch-climbing tick as Bricks land in the counter. */
  onBrickCollect() {
    if (!this.ready || !this.throttle('brick', 38)) return;
    const now = performance.now();
    this.brickStreak = now - (this.lastBrickAt || 0) < 300 ? Math.min((this.brickStreak || 0) + 1, 36) : 0;
    this.lastBrickAt = now;
    const f = 660 * Math.pow(2, this.brickStreak / 18);
    this.tone({ type: 'square', freq: f, to: f * 1.5, dur: 0.05, gain: 0.04, filter: { type: 'lowpass', freq: 5000 } });
    this.tone({ type: 'sine', freq: f * 2, dur: 0.07, gain: 0.05, delay: 0.012 });
  }

  /** Triumphant power-up chord for buying an upgrade or theme. */
  onUpgradePurchase() {
    if (!this.ready) return;
    const chord = [261.6, 329.6, 392, 523.3];   // C major
    chord.forEach((f, i) => {
      this.tone({ type: 'sawtooth', freq: f, dur: 0.6, gain: 0.045, attack: 0.02, delay: i * 0.04,
        filter: { type: 'lowpass', freq: 900, to: 3600, q: 1.2 } });
      this.tone({ type: 'triangle', freq: f * 2, dur: 0.45, gain: 0.05, delay: 0.18 + i * 0.05 });
    });
    this.tone({ type: 'sine', freq: 130.8, dur: 0.7, gain: 0.15, attack: 0.02 });
    this.noise({ dur: 0.35, gain: 0.04, type: 'highpass', freq: 5000, delay: 0.2 });
  }

  /** Not enough Bricks. */
  onDenied() {
    if (!this.ready) return;
    this.tone({ type: 'square', freq: 220, to: 160, dur: 0.12, gain: 0.05, filter: { type: 'lowpass', freq: 900 } });
  }

  onUiTap() {
    if (!this.ready) return;
    this.tone({ type: 'sine', freq: 880, to: 1100, dur: 0.05, gain: 0.07 });
  }
}

export const audio = new AudioFX();
