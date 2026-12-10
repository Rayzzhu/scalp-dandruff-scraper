export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.enabled = true;
    this.volume = 0.7;
    this.style = 'classic'; // classic | soft
    this._steamNode = null;
    this._steamGain = null;
    this._vacNode = null;
    this._vacGain = null;
    this._lastScrapeAt = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? this.volume : 0;
      this.master.connect(this.ctx.destination);
      this._createNoiseBuffer();
    }
    if (this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }
  }

  stopAllLoops() {
    this.stopSteam();
    this.setVacuumActive(false);
  }

  _createNoiseBuffer() {
    const sr = this.ctx.sampleRate;
    const len = sr * 2;
    const buf = this.ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.06 * white) / 1.06;
      data[i] = white * 0.65 + last * 0.9;
    }
    this.noiseBuffer = buf;
  }

  setConfig({ enabled, volume, style }) {
    if (typeof enabled === 'boolean') this.enabled = enabled;
    if (typeof volume === 'number') this.volume = Math.max(0, Math.min(1, volume / 100));
    if (style) this.style = style;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.ctx.currentTime, 0.03);
    }
  }

  _canPlay() {
    return this.ctx && this.ctx.state === 'running' && this.master && this.enabled && this.volume > 0.01;
  }

  startSteam() {
    this.unlock();
    if (!this._canPlay() || this._steamNode) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = this.style === 'soft' ? 950 : 1400;
    filter.Q.value = 0.7;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.001;
    gain.gain.linearRampToValueAtTime(0.08, this.ctx.currentTime + 0.4);
    src.connect(filter).connect(gain).connect(this.master);
    src.start();
    this._steamNode = src;
    this._steamGain = gain;
  }

  stopSteam() {
    if (this._steamNode && this.ctx) {
      const g = this._steamGain;
      const n = this._steamNode;
      g.gain.linearRampToValueAtTime(0.0001, this.ctx.currentTime + 0.25);
      setTimeout(() => {
        try { n.stop(); } catch {}
      }, 280);
      this._steamNode = null;
      this._steamGain = null;
    }
  }

  playScrapeTick(intensity = 0.5, tool = 'comb') {
    if (!this._canPlay()) return;
    const now = performance.now();
    if (now - this._lastScrapeAt < 38) return;
    this._lastScrapeAt = now;

    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const baseFreq = tool === 'comb' ? 2800 : tool === 'scraper' ? 2100 : 1200;
    filter.frequency.value = baseFreq * (this.style === 'soft' ? 0.72 : 1.0) + Math.random() * 550;
    filter.Q.value = tool === 'comb' ? 2.4 : 1.5;

    const gain = this.ctx.createGain();
    const peak = Math.min(0.22, 0.05 + intensity * 0.14);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(peak, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);

    src.connect(filter).connect(gain).connect(this.master);
    src.start(t, Math.random() * 1.2, 0.09);
  }

  playPop(intact = true) {
    if (!this._canPlay()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = intact ? 'triangle' : 'sawtooth';
    osc.frequency.setValueAtTime(intact ? 520 : 280, t);
    osc.frequency.exponentialRampToValueAtTime(intact ? 960 : 140, t + 0.07);
    gain.gain.setValueAtTime(intact ? 0.16 : 0.11, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.09);
  }

  playClick() {
    if (!this._canPlay()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1400, t);
    osc.frequency.exponentialRampToValueAtTime(420, t + 0.03);
    gain.gain.setValueAtTime(0.09, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.04);
  }

  playDroplet() {
    if (!this._canPlay()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, t);
    osc.frequency.exponentialRampToValueAtTime(760, t + 0.09);
    gain.gain.setValueAtTime(0.12, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  setVacuumActive(active, level = 1) {
    if (!active || !this._canPlay()) {
      if (this._vacNode && this.ctx) {
        const g = this._vacGain;
        const n = this._vacNode;
        g.gain.linearRampToValueAtTime(0.0001, this.ctx.currentTime + 0.12);
        setTimeout(() => { try { n.stop(); } catch {} }, 150);
        this._vacNode = null;
        this._vacGain = null;
      }
      return;
    }
    if (!this._vacNode) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 340 + level * 140;
      filter.Q.value = 1.8;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.06 + level * 0.035;
      src.connect(filter).connect(gain).connect(this.master);
      src.start();
      this._vacNode = src;
      this._vacGain = gain;
    }
  }
}
