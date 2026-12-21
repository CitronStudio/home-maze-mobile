// 効果音・環境音。すべて WebAudio でその場合成（音声ファイル不要）。
// 後から素材に差し替えるときは、各メソッドの中身を AudioBuffer 再生に置き換える。

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private volume = 0.7;
  private ambientTimer = 0;
  private tickTimer = 0;

  init(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
    } catch {
      return;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.startRoomTone();
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  private noise(dur: number, filter: BiquadFilterType, freq: number, q: number, gain: number, when = 0, sweepTo?: number): void {
    const c = this.ctx;
    if (!c || !this.master || !this.noiseBuf) return;
    const t = c.currentTime + when;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5, dur + 0.05);
  }

  private tone(freq: number, dur: number, type: OscillatorType, gain: number, when = 0, freqTo?: number): void {
    const c = this.ctx;
    if (!c || !this.master) return;
    const t = c.currentTime + when;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (freqTo) o.frequency.exponentialRampToValueAtTime(freqTo, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private startRoomTone(): void {
    const c = this.ctx;
    if (!c || !this.master || !this.noiseBuf) return;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 220;
    const g = c.createGain();
    g.gain.value = 0.035;
    src.connect(f).connect(g).connect(this.master);
    src.start();
  }

  footstep(material: string, sprint: boolean): void {
    const v = sprint ? 1.25 : 1;
    switch (material) {
      case 'tatami': this.noise(0.09, 'bandpass', 600, 0.7, 0.06 * v); break;
      case 'carpet': this.noise(0.08, 'lowpass', 400, 0.5, 0.04 * v); break;
      case 'tile': this.noise(0.05, 'highpass', 2200, 0.8, 0.05 * v); this.tone(900, 0.03, 'triangle', 0.015 * v); break;
      default:
        this.noise(0.07, 'bandpass', 1000, 1.2, 0.06 * v);
        this.tone(130 + Math.random() * 20, 0.08, 'sine', 0.05 * v);
        if (Math.random() < 0.06) this.creak(0.03);
    }
  }

  land(speed: number): void {
    const v = Math.min(1, speed / 9);
    this.tone(95, 0.16, 'sine', 0.12 * v + 0.03, 0, 50);
    this.noise(0.1, 'lowpass', 700, 0.7, 0.08 * v + 0.02);
  }

  jump(): void {
    this.noise(0.06, 'bandpass', 900, 1, 0.035);
  }

  slide(): void {
    this.noise(0.6, 'bandpass', 500, 0.6, 0.06, 0, 250);
  }

  slideDoor(open: boolean): void {
    this.noise(0.38, 'bandpass', open ? 700 : 1100, 1.4, 0.12, 0, open ? 1200 : 650);
    this.tone(260, 0.06, 'triangle', 0.06, 0.36);
  }

  hingeDoor(open: boolean): void {
    if (open) {
      this.tone(1500, 0.05, 'square', 0.025);
      this.creak(0.05, 0.05);
    } else {
      this.tone(180, 0.12, 'sine', 0.12, 0.05, 90);
      this.noise(0.08, 'lowpass', 900, 0.7, 0.08, 0.05);
    }
  }

  creak(gain = 0.04, when = 0): void {
    const c = this.ctx;
    if (!c || !this.master) return;
    const t = c.currentTime + when;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    const base = 140 + Math.random() * 80;
    o.frequency.setValueAtTime(base, t);
    o.frequency.linearRampToValueAtTime(base * 1.6, t + 0.35);
    const lfo = c.createOscillator();
    lfo.frequency.value = 18;
    const lg = c.createGain();
    lg.gain.value = 25;
    lfo.connect(lg).connect(o.frequency);
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1300;
    f.Q.value = 3;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(f).connect(g).connect(this.master);
    o.start(t);
    lfo.start(t);
    o.stop(t + 0.5);
    lfo.stop(t + 0.5);
  }

  whoosh(): void {
    this.noise(0.45, 'bandpass', 250, 0.8, 0.07, 0, 1400);
  }

  stairs(): void {
    for (let i = 0; i < 3; i++) this.noise(0.07, 'bandpass', 800, 1, 0.05, i * 0.16);
  }

  windowRattle(): void {
    for (let i = 0; i < 3; i++) this.noise(0.05, 'highpass', 2500, 1, 0.06, i * 0.07);
  }

  paper(): void {
    this.noise(0.18, 'highpass', 3000, 0.6, 0.06);
  }

  chime(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 1.4, 'sine', 0.08, i * 0.16));
  }

  uneasy(): void {
    this.tone(220, 2.0, 'sine', 0.03, 0, 207);
    this.tone(311, 2.0, 'sine', 0.02, 0.1, 293);
  }

  /** 毎フレーム呼ぶ：時計の音と遠くの生活音 */
  update(dt: number, hasClock: boolean): void {
    if (!this.ctx) return;
    this.tickTimer -= dt;
    if (this.tickTimer <= 0) {
      this.tickTimer += 1;
      const g = hasClock ? 0.03 : 0.008;
      this.tone(2400, 0.02, 'square', g * 0.4);
      this.noise(0.02, 'highpass', 4000, 1, g);
    }
    this.ambientTimer -= dt;
    if (this.ambientTimer <= 0) {
      this.ambientTimer = 14 + Math.random() * 26;
      const r = Math.random();
      if (r < 0.4) this.creak(0.025);
      else if (r < 0.65) [880, 660].forEach((f, i) => this.tone(f, 0.9, 'sine', 0.015, i * 0.5)); // 遠くの呼び鈴
      else if (r < 0.85) for (let i = 0; i < 4; i++) this.noise(0.06, 'lowpass', 500, 0.6, 0.02, i * 0.32); // 遠くの足音
      else this.noise(1.4, 'lowpass', 300, 0.5, 0.02); // 遠くの車
    }
  }
}
