// Band centre, Q, duration (s), minimum gap (ms), end/start frequency ratio.
const SURFACES = {
  comb:     [2980, 2.6, 0.058, 40, 0.64],
  scraper:  [1820, 1.8, 0.095, 52, 1.35],
  extractor:[1100, 2.0, 0.052, 62, 0.52],
  tweezers: [3310, 3.6, 0.040, 58, 0.52],
  strip:    [1470, 1.3, 0.070, 42, 1.75],
  tissue:   [ 920, 0.7, 0.165, 92, 1.28],
  towel:    [1220, 0.6, 0.300, 98, 0.44],
  brush:    [2450, 0.8, 0.130, 74, 0.73],
  vacuum:   [ 630, 2.2, 0.085, 70, 2.20],
  mask:     [ 670, 1.4, 0.145, 88, 1.46],
  massager: [ 480, 1.1, 0.105, 65, 0.72],
};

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
    this._lastScrapeAt = -Infinity;
    this._lastPopAt = -Infinity;
    this._steamWanted = false;
  }

  unlock() {
    if (this.ctx?.state === 'closed') {
      this.stopAllLoops();
      this.ctx.onstatechange = null;
      this.master = this.noiseBuffer = this.ctx = null;
    }
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return;
      }
      this.ctx.onstatechange = () => {
        const state = this.ctx.state;
        if (state === 'running') {
          if (!document.hidden && this._steamWanted) this.startSteam();
        } else if (state === 'interrupted' || state === 'suspended' || state === 'closed') {
          // WebKit can interrupt without a visibility event, e.g. a phone call.
          // Disconnect now: a scheduled fade cannot advance on a stopped clock.
          this._stopLoop('steam', true);
          this._stopLoop('vac', true);
          this.onInterrupt?.();
        }
      };
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? this.volume : 0;
      this.master.connect(this.ctx.destination);
      this._createNoiseBuffer();
      try {
        const silent = this.ctx.createBuffer(1, 1, 22050);
        const s = this.ctx.createBufferSource();
        s.buffer = silent;
        s.connect(this.master);
        s.start(0);
      } catch {}
    }
    if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
      // Retry on the next real user gesture if foreground resume isn't permitted.
      try { this.ctx.resume()?.catch(() => {}); } catch {}
    }
  }

  stopAllLoops() {
    this._steamWanted = false;
    this._stopLoop('steam', true);
    this._stopLoop('vac', true);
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
      if (!this.enabled || this.volume <= 0.01) {
        this._stopLoop('steam', true);
        this._stopLoop('vac', true);
      } else if (this._steamWanted && !this._steamNode) this.startSteam();
    }
  }

  _canPlay() {
    return !document.hidden && this.ctx && this.ctx.state === 'running' && this.master && this.enabled && this.volume > 0.01;
  }

  startSteam() {
    this._steamWanted = true;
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
    this._steamWanted = false;
    this._stopLoop('steam');
  }

  _stopLoop(kind, immediately = false) {
    const node = this['_' + kind + 'Node'];
    if (!node) return;
    const gain = this['_' + kind + 'Gain'];
    this['_' + kind + 'Node'] = this['_' + kind + 'Gain'] = null;
    const now = this.ctx.currentTime;
    const stop = immediately || this.ctx.state !== 'running';
    const release = kind === 'steam' ? 0.055 : 0.025;
    if (stop) {
      gain.disconnect();
    } else {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0.0001, now, release);
    }
    node.stop(stop ? now : now + release * 5);
  }

  _noise(freq, q, duration, level, endRatio, delay = 0) {
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const soft = this.style === 'soft';
    const start = freq * (soft ? 0.68 : 1) * (0.88 + Math.random() * 0.24);
    filter.frequency.setValueAtTime(start, t);
    filter.frequency.exponentialRampToValueAtTime(start * endRatio, t + duration);
    filter.Q.value = q;

    const gain = this.ctx.createGain();
    const peak = level * (soft ? 0.74 : 1);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(peak, t + duration * (soft ? 0.28 : 0.14));
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);

    src.connect(filter).connect(gain).connect(this.master);
    src.start(t, Math.random() * 1.2, duration);
  }

  _tone(start, end, duration, level, delay = 0) {
    const soft = this.style === 'soft';
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.frequency.setValueAtTime(start, t);
    osc.frequency.exponentialRampToValueAtTime(end, t + duration * 0.8);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(level * (soft ? 0.62 : 1), t + (soft ? 0.008 : 0.003));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + duration);
  }

  playScrapeTick(intensity = 0.5, tool = 'comb') {
    if (!this._canPlay()) return;
    const [freq, q, duration, gap, ratio] = SURFACES[tool] || SURFACES.brush;
    const now = performance.now();
    if (now - this._lastScrapeAt < gap) return;
    this._lastScrapeAt = now;
    const level = 0.065 + 0.14 * Math.min(1, Math.max(0, intensity));
    this._noise(freq, q, duration, level, ratio);
    if (tool === 'strip') {
      this._noise(3450, 2.4, 0.024, level * 0.78, 0.42, 0.009 + Math.random() * 0.018);
    } else if (tool === 'comb') {
      this._noise(2140, 3.1, 0.032, level * 0.7, 0.74, 0.015);
    } else if (tool === 'extractor' && intensity > 0.5) {
      this._tone(320, 630, 0.054, 0.046);
    }
  }

  playPop(intact = true, tool = 'extractor') {
    const now = performance.now();
    if (!this._canPlay() || now - this._lastPopAt < 48) return;
    this._lastPopAt = now;
    if (!intact) {
      this._noise(3670, 1.4, 0.048, 0.22, 0.34);
      this._noise(1600, 1.1, 0.064, 0.13, 0.65, 0.022);
      return;
    }
    const metallic = tool === 'tweezers';
    this._noise(metallic ? 3800 : 1450, 1.6, 0.043, 0.15, 0.45);
    this._tone(205, 102, 0.09, 0.075);
    this._tone(metallic ? 730 : 420, metallic ? 1120 : 860, 0.075, 0.095, 0.01);
  }

  playClick() {
    if (this._canPlay()) this._tone(1220, 450, 0.042, 0.073);
  }

  playDroplet() {
    if (!this._canPlay()) return;
    this._noise(970, 1.1, 0.085, 0.08, 1.5);
    this._tone(390 + Math.random() * 90, 930, 0.14, 0.095);
  }

  playFinish() {
    if (!this._canPlay()) return;
    this._tone(523, 523, 0.32, 0.068);
    this._tone(784, 784, 0.42, 0.056, 0.085);
    this._tone(1046, 1046, 0.45, 0.04, 0.18);
  }

  playRareChime() {
    if (!this._canPlay()) return;
    this._tone(659, 659, 0.16, 0.075, 0.0);
    this._tone(880, 880, 0.18, 0.072, 0.07);
    this._tone(1318, 1318, 0.28, 0.062, 0.14);
  }

  playMilestone() {
    if (!this._canPlay()) return;
    this._tone(587, 587, 0.22, 0.075, 0.0);
    this._tone(880, 880, 0.28, 0.065, 0.09);
    this._tone(1174, 1174, 0.36, 0.055, 0.18);
  }

  setVacuumActive(active, level = 1) {
    if (!active || !this._canPlay()) {
      this._stopLoop('vac');
      return;
    }
    if (!this._vacNode) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = (340 + level * 140) * (this.style === 'soft' ? 0.72 : 1);
      filter.Q.value = 1.8;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.06 + level * 0.035, this.ctx.currentTime + 0.08);
      src.connect(filter).connect(gain).connect(this.master);
      src.start();
      this._vacNode = src;
      this._vacGain = gain;
    }
  }
}
