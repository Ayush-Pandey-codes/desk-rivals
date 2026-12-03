"use client";

/**
 * Original procedural sound system. Every sound is synthesised with the Web
 * Audio API at runtime – there are no audio files. Audio is only created
 * after a user gesture, so browser autoplay policies are respected.
 */

type Ctx = AudioContext;

class AudioSystem {
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private slideGain: GainNode | null = null;
  private slideFilter: BiquadFilterNode | null = null;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private nextStep = 0;
  private step = 0;
  private sound = 0.8;
  private music = 0.45;
  private muted = false;
  private wantMusic = false;

  private ensure(): Ctx | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC: typeof AudioContext | undefined =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      const ctx = new AC();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.sfx = ctx.createGain();
      this.musicGain = ctx.createGain();
      this.sfx.connect(this.master);
      this.musicGain.connect(this.master);
      this.master.connect(ctx.destination);
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noise = buf;
      // Continuous sliding noise, silent until a pen moves.
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      this.slideFilter = ctx.createBiquadFilter();
      this.slideFilter.type = "bandpass";
      this.slideFilter.frequency.value = 700;
      this.slideFilter.Q.value = 0.9;
      this.slideGain = ctx.createGain();
      this.slideGain.gain.value = 0;
      src.connect(this.slideFilter).connect(this.slideGain).connect(this.sfx);
      src.start();
      this.applyVolumes();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => undefined);
    return this.ctx;
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.master || !this.sfx || !this.musicGain) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 1, t, 0.02);
    this.sfx.gain.setTargetAtTime(this.sound, t, 0.02);
    this.musicGain.gain.setTargetAtTime(this.music * 0.7, t, 0.05);
  }

  /** Call from a user gesture to unlock audio. */
  unlock(): void {
    const ctx = this.ensure();
    if (ctx && this.wantMusic) this.startMusic();
  }

  setSettings(sound: number, music: number, muted: boolean): void {
    this.sound = Math.max(0, Math.min(1, sound));
    this.music = Math.max(0, Math.min(1, music));
    this.muted = muted;
    this.applyVolumes();
  }

  private tone(
    t: number,
    freq: number,
    dur: number,
    peak: number,
    type: OscillatorType = "sine",
    sweepTo?: number,
    dest?: AudioNode | null,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfx || peak <= 0) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (sweepTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, sweepTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest ?? this.sfx);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private burst(
    t: number,
    dur: number,
    freq: number,
    q: number,
    peak: number,
    type: BiquadFilterType = "bandpass",
    sweepTo?: number,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfx || !this.noise || peak <= 0) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(30, sweepTo), t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.02);
  }

  private get now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  ui(): void {
    if (!this.ensure()) return;
    this.tone(this.now, 940, 0.05, 0.07, "triangle");
  }

  flick(power: number): void {
    if (!this.ensure()) return;
    const t = this.now;
    const p = Math.max(0.1, Math.min(1, power));
    this.burst(t, 0.12, 2600, 0.8, 0.2 + p * 0.3, "bandpass", 650);
    this.tone(t, 300 + p * 240, 0.09, 0.1 + p * 0.08, "sine", 110);
  }

  hit(strength: number, material: "plastic" | "metal" | "wood" = "plastic"): void {
    if (!this.ensure()) return;
    const t = this.now;
    const k = Math.max(0.12, Math.min(1, strength / 2200));
    const base = material === "metal" ? 2500 : material === "wood" ? 620 : 1500;
    this.burst(t, 0.045, base * 1.7, 1.1, 0.45 * k, "highpass");
    this.tone(t, base * (0.9 + Math.random() * 0.2), material === "metal" ? 0.22 : 0.1, 0.3 * k, "triangle");
    this.tone(t, 150, 0.11, 0.38 * k, "sine", 70);
  }

  fall(): void {
    if (!this.ensure()) return;
    const t = this.now;
    this.tone(t, 560, 0.5, 0.1, "sine", 120);
    this.burst(t + 0.45, 0.2, 170, 0.7, 0.5, "lowpass");
  }

  victory(): void {
    if (!this.ensure()) return;
    const t = this.now;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone(t + i * 0.12, f, 0.6, 0.15, "triangle");
      this.tone(t + i * 0.12, f * 2, 0.4, 0.045, "sine");
    });
  }

  defeat(): void {
    if (!this.ensure()) return;
    const t = this.now;
    [392, 349.23, 311.13, 261.63].forEach((f, i) => this.tone(t + i * 0.17, f, 0.55, 0.13, "triangle"));
  }

  reward(): void {
    if (!this.ensure()) return;
    const t = this.now;
    this.tone(t, 880, 0.12, 0.11, "triangle");
    this.tone(t + 0.09, 1318.5, 0.3, 0.11, "triangle");
  }

  /** speed01: fastest pen speed normalised to the maximum launch speed. */
  setSlide(speed01: number): void {
    if (!this.ctx || !this.slideGain || !this.slideFilter) return;
    const t = this.ctx.currentTime;
    const s = Math.max(0, Math.min(1, speed01));
    this.slideGain.gain.setTargetAtTime(s > 0.03 ? 0.035 + s * 0.14 : 0, t, 0.04);
    this.slideFilter.frequency.setTargetAtTime(480 + s * 1900, t, 0.05);
  }

  /* ----------------------------------------------------------- music */

  startMusic(): void {
    this.wantMusic = true;
    const ctx = this.ensure();
    if (!ctx || this.musicTimer) return;
    this.nextStep = ctx.currentTime + 0.3;
    this.step = 0;
    this.musicTimer = setInterval(() => this.schedule(), 120);
  }

  stopMusic(): void {
    this.wantMusic = false;
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    if (this.nextStep < ctx.currentTime) this.nextStep = ctx.currentTime + 0.05;
    while (this.nextStep < ctx.currentTime + 0.4) {
      this.playStep(this.step, this.nextStep);
      this.nextStep += 0.5;
      this.step++;
    }
  }

  private playStep(step: number, t: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;
    const bar = Math.floor(step / 8) % 4;
    const beat = step % 8;
    const chords = [
      [220, 261.63, 329.63, 392],
      [174.61, 220, 261.63, 329.63],
      [130.81, 164.81, 196, 261.63],
      [146.83, 196, 246.94, 293.66],
    ];
    if (beat === 0) {
      for (const f of chords[bar]) {
        const o = ctx.createOscillator();
        o.type = "triangle";
        o.frequency.value = f;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 850;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.05, t + 1.3);
        g.gain.linearRampToValueAtTime(0.0001, t + 4.3);
        o.connect(lp).connect(g).connect(this.musicGain);
        o.start(t);
        o.stop(t + 4.4);
      }
    }
    if (beat === 4) this.tone(t, 92, 0.16, 0.09, "sine", 48, this.musicGain);
    if (beat % 2 === 1 && Math.random() < 0.5) {
      const scale = [440, 523.25, 587.33, 659.25, 783.99, 880];
      const f = scale[Math.floor(Math.random() * scale.length)];
      this.tone(t, f, 0.7, 0.04, "sine", undefined, this.musicGain);
    }
  }
}

export const audio = new AudioSystem();
