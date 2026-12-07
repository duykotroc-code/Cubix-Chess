/**
 * Procedural Web Audio API sound effects (zero external audio assets required).
 */
class SoundFX {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  _ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playTone(freq, duration, type = 'sine', gainVal = 0.12, slideTo = null) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  chessMove() {
    this.playTone(320, 0.08, 'triangle', 0.13, 190);
    setTimeout(() => this.playTone(520, 0.05, 'sine', 0.06, 420), 25);
  }

  chessCapture() {
    this.playTone(210, 0.12, 'sawtooth', 0.11, 95);
    setTimeout(() => this.playTone(460, 0.09, 'triangle', 0.1, 240), 20);
  }

  rubikUnlock() {
    this.playTone(440, 0.14, 'sine', 0.1);
    setTimeout(() => this.playTone(659.25, 0.18, 'sine', 0.1), 90);
    setTimeout(() => this.playTone(880, 0.24, 'triangle', 0.11), 180);
  }

  rubikTwist() {
    // Mechanical multi-click slide sound
    this.playTone(150, 0.16, 'triangle', 0.14, 240);
    setTimeout(() => this.playTone(290, 0.1, 'square', 0.05, 180), 90);
    setTimeout(() => this.playTone(410, 0.07, 'sine', 0.09, 320), 230);
  }

  checkAlert() {
    this.playTone(587.33, 0.13, 'sawtooth', 0.09);
    setTimeout(() => this.playTone(440, 0.18, 'sawtooth', 0.09), 120);
  }

  victory() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      setTimeout(() => this.playTone(f, 0.28, 'triangle', 0.12), idx * 100);
    });
  }
}

window.SoundFX = SoundFX;
