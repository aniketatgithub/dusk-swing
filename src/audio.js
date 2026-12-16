// All synth, zero assets. Wind noise tracks speed; short blips for events.
export class AudioEngine {
  constructor() { this.ctx = null; this.muted = false; }
  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = 0.9;
    this.master.connect(this.ctx.destination);
    // Looping filtered noise = wind.
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass'; this.windFilter.frequency.value = 500; this.windFilter.Q.value = 0.6;
    this.windGain = this.ctx.createGain(); this.windGain.gain.value = 0;
    src.connect(this.windFilter).connect(this.windGain).connect(this.master);
    src.start();
  }
  setWind(speedFrac) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(this.muted ? 0 : speedFrac * 0.22, t, 0.15);
    this.windFilter.frequency.setTargetAtTime(320 + speedFrac * 1100, t, 0.2);
  }
  blip(freq, dur = 0.12, type = 'sine', gain = 0.1, slideTo = 0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur);
  }
  attach() { this.blip(720, 0.09, 'triangle', 0.07, 980); }
  release(perfect) { this.blip(perfect ? 880 : 560, 0.16, 'sine', 0.09, perfect ? 1320 : 760); }
  orb(combo) { this.blip(660 + Math.min(combo, 10) * 55, 0.14, 'sine', 0.1, 990 + Math.min(combo, 10) * 55); }
  bounce() { this.blip(140, 0.18, 'sine', 0.14, 70); }
  land() { this.blip(220, 0.08, 'triangle', 0.06, 160); }
  death() { this.blip(320, 0.5, 'sawtooth', 0.08, 60); }
  toggleMute() { this.muted = !this.muted; if (this.muted) this.setWind(0); return this.muted; }
}
