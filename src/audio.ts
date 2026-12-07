/**
 * All sound is synthesised with Web Audio, so there are no audio assets.
 * Every cue here has a visible counterpart in the game; sound is never the
 * only way a piece of information reaches the player.
 */

export type SoundName =
  | 'announce'
  | 'achievement'
  | 'hiss'
  | 'punch'
  | 'hit'
  | 'block'
  | 'dodge'
  | 'windup'
  | 'charge'
  | 'crash'
  | 'hurt'
  | 'pressDrop'
  | 'pressImpact'
  | 'pressBusy'
  | 'denied'
  | 'gate'
  | 'pickup'
  | 'biscuit'
  | 'blip'
  | 'warning'
  | 'win'
  | 'lose'
  | 'start';

interface ToneOptions {
  type?: OscillatorType;
  gain?: number;
  attack?: number;
  slideTo?: number;
  when?: number;
  pan?: number;
}

interface NoiseOptions {
  gain?: number;
  filter?: BiquadFilterType;
  freq?: number;
  q?: number;
  slideTo?: number;
  when?: number;
  pan?: number;
  attack?: number;
}

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private hum: GainNode | null = null;
  private rumble: GainNode | null = null;
  private muted = false;

  /** Must be called from a user gesture: browsers block audio until then. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext;
    if (!Ctor) return;
    try {
      this.ctx = new Ctor();
    } catch {
      this.ctx = null;
      return;
    }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.ratio.value = 8;
    this.master.connect(limiter).connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // Steady stairwell hum: the aural half of the steady green light.
    this.hum = ctx.createGain();
    this.hum.gain.value = 0;
    this.hum.connect(this.master);
    for (const [freq, level] of [
      [98, 0.5],
      [147, 0.3],
      [196, 0.14],
    ]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(g).connect(this.hum);
      osc.start();
    }

    // Low rumble for the final minute.
    this.rumble = ctx.createGain();
    this.rumble.gain.value = 0;
    this.rumble.connect(this.master);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 90;
    src.connect(low).connect(this.rumble);
    src.start();
  }

  setPaused(paused: boolean): void {
    if (!this.ctx) return;
    if (paused && this.ctx.state === 'running') void this.ctx.suspend();
    if (!paused && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx.currentTime, 0.02);
    return this.muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** Continuous beds: `stair` and `rumble` are 0..1. */
  ambience(stair: number, rumble: number): void {
    if (!this.ctx || !this.hum || !this.rumble) return;
    const now = this.ctx.currentTime;
    this.hum.gain.setTargetAtTime(stair * 0.07, now, 0.15);
    this.rumble.gain.setTargetAtTime(rumble * 0.55, now, 0.2);
  }

  private out(pan: number | undefined): AudioNode | null {
    if (!this.ctx || !this.master) return null;
    if (pan === undefined || pan === 0) return this.master;
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(this.master);
    return p;
  }

  private tone(freq: number, dur: number, o: ToneOptions = {}): void {
    const ctx = this.ctx;
    const dest = this.out(o.pan);
    if (!ctx || !dest) return;
    const t0 = ctx.currentTime + (o.when ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(o.slideTo, t0 + dur);
    const g = ctx.createGain();
    const peak = o.gain ?? 0.2;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + (o.attack ?? 0.008));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(dest);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  private burst(dur: number, o: NoiseOptions = {}): void {
    const ctx = this.ctx;
    const dest = this.out(o.pan);
    if (!ctx || !dest || !this.noise) return;
    const t0 = ctx.currentTime + (o.when ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = o.filter ?? 'lowpass';
    filter.frequency.setValueAtTime(o.freq ?? 1200, t0);
    if (o.slideTo) filter.frequency.exponentialRampToValueAtTime(o.slideTo, t0 + dur);
    filter.Q.value = o.q ?? 0.8;
    const g = ctx.createGain();
    const peak = o.gain ?? 0.2;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + (o.attack ?? 0.006));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(g).connect(dest);
    src.start(t0, Math.random());
    src.stop(t0 + dur + 0.05);
  }

  /** The mailroom's mechanical sorting bell: ratchet, then two bright strikes. */
  bell(volume: number, pan: number): void {
    if (!this.ctx) return;
    const v = Math.max(0, Math.min(1, volume));
    if (v <= 0.005) return;
    for (let i = 0; i < 4; i++) this.burst(0.03, { gain: 0.12 * v, filter: 'highpass', freq: 2500, when: i * 0.05, pan });
    for (const when of [0.24, 0.46]) {
      this.tone(1318, 1.3, { gain: 0.22 * v, when, pan });
      this.tone(1976, 0.9, { gain: 0.1 * v, when, pan });
      this.tone(2637 * 1.007, 0.6, { gain: 0.06 * v, when, pan });
      this.burst(0.02, { gain: 0.1 * v, filter: 'highpass', freq: 4000, when, pan });
    }
  }

  play(name: SoundName, pan = 0): void {
    if (!this.ctx) return;
    switch (name) {
      case 'start':
        this.tone(220, 0.5, { type: 'sawtooth', gain: 0.1, slideTo: 440 });
        this.tone(660, 0.5, { gain: 0.14, when: 0.3 });
        this.tone(880, 0.8, { gain: 0.14, when: 0.5 });
        break;
      case 'announce':
        this.tone(660, 0.16, { type: 'triangle', gain: 0.12 });
        this.tone(990, 0.3, { type: 'triangle', gain: 0.12, when: 0.11 });
        break;
      case 'achievement':
        [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.32, { type: 'square', gain: 0.07, when: i * 0.08 }));
        this.tone(1047, 0.9, { type: 'triangle', gain: 0.12, when: 0.42 });
        break;
      case 'hiss':
        this.burst(0.7, { gain: 0.32, filter: 'bandpass', freq: 6200, q: 1.4, slideTo: 4200, attack: 0.03, pan });
        this.burst(0.5, { gain: 0.12, filter: 'highpass', freq: 8000, attack: 0.02, pan });
        break;
      case 'punch':
        this.burst(0.11, { gain: 0.16, filter: 'bandpass', freq: 900, slideTo: 300, q: 0.6 });
        break;
      case 'hit':
        this.tone(160, 0.14, { gain: 0.4, slideTo: 55 });
        this.burst(0.06, { gain: 0.3, filter: 'lowpass', freq: 2400 });
        break;
      case 'block':
        this.tone(540, 0.09, { type: 'square', gain: 0.1 });
        this.tone(811, 0.12, { type: 'square', gain: 0.07 });
        this.burst(0.04, { gain: 0.14, filter: 'highpass', freq: 3000 });
        break;
      case 'dodge':
        this.burst(0.2, { gain: 0.18, filter: 'bandpass', freq: 500, slideTo: 2600, q: 1.2 });
        break;
      case 'windup':
        this.tone(62, 0.75, { type: 'sawtooth', gain: 0.2, slideTo: 124, attack: 0.1, pan });
        this.burst(0.7, { gain: 0.08, filter: 'lowpass', freq: 300, slideTo: 900, attack: 0.2, pan });
        break;
      case 'charge':
        this.burst(0.6, { gain: 0.3, filter: 'lowpass', freq: 500, slideTo: 160, pan });
        this.tone(130, 0.5, { type: 'sawtooth', gain: 0.14, slideTo: 70, pan });
        break;
      case 'crash':
        this.burst(0.5, { gain: 0.5, filter: 'lowpass', freq: 1400, slideTo: 200, pan });
        this.tone(70, 0.45, { gain: 0.45, slideTo: 32, pan });
        break;
      case 'hurt':
        this.tone(330, 0.25, { type: 'sawtooth', gain: 0.2, slideTo: 110 });
        this.burst(0.12, { gain: 0.3, filter: 'lowpass', freq: 1800 });
        break;
      case 'pressDrop':
        this.tone(1100, 0.34, { type: 'triangle', gain: 0.14, slideTo: 180, pan });
        this.burst(0.34, { gain: 0.1, filter: 'bandpass', freq: 2400, slideTo: 500, attack: 0.1, pan });
        break;
      case 'pressImpact':
        this.tone(95, 0.6, { gain: 0.6, slideTo: 30, pan });
        this.burst(0.35, { gain: 0.5, filter: 'lowpass', freq: 1800, slideTo: 200, pan });
        this.burst(0.18, { gain: 0.16, filter: 'bandpass', freq: 700, q: 3, when: 0.08, pan });
        break;
      case 'pressBusy':
        this.tone(180, 0.1, { type: 'square', gain: 0.08 });
        break;
      case 'denied':
        this.tone(150, 0.14, { type: 'square', gain: 0.14 });
        this.tone(150, 0.2, { type: 'square', gain: 0.14, when: 0.19 });
        break;
      case 'gate':
        [523, 659, 784].forEach((f, i) => this.tone(f, 0.5, { gain: 0.14, when: i * 0.09 }));
        for (let i = 0; i < 9; i++) this.burst(0.05, { gain: 0.16, filter: 'bandpass', freq: 1500 + i * 60, q: 4, when: 0.15 + i * 0.09 });
        this.tone(80, 0.9, { type: 'sawtooth', gain: 0.1, slideTo: 50, when: 0.15 });
        break;
      case 'pickup':
        [880, 1109, 1319, 1760].forEach((f, i) => this.tone(f, 0.22, { type: 'triangle', gain: 0.12, when: i * 0.055 }));
        break;
      case 'biscuit':
        for (let i = 0; i < 3; i++) this.burst(0.06, { gain: 0.25, filter: 'bandpass', freq: 1800 + i * 300, q: 2, when: i * 0.09 });
        this.tone(660, 0.4, { gain: 0.12, slideTo: 990, when: 0.3 });
        break;
      case 'blip':
        this.tone(520, 0.05, { type: 'triangle', gain: 0.08 });
        break;
      case 'warning':
        for (let i = 0; i < 3; i++) {
          this.tone(880, 0.16, { type: 'square', gain: 0.1, when: i * 0.36 });
          this.tone(660, 0.16, { type: 'square', gain: 0.1, when: i * 0.36 + 0.18 });
        }
        break;
      case 'win':
        [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.5, { type: 'triangle', gain: 0.14, when: i * 0.13 }));
        this.tone(1047, 1.4, { gain: 0.14, when: 0.7 });
        this.tone(784, 1.4, { gain: 0.1, when: 0.7 });
        break;
      case 'lose':
        [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.5, { type: 'sawtooth', gain: 0.1, when: i * 0.2 }));
        this.burst(1.2, { gain: 0.3, filter: 'lowpass', freq: 400, slideTo: 60, when: 0.1 });
        break;
    }
  }
}
