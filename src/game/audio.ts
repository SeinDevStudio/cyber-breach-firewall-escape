export class SynthAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private bgmTimer: number | null = null;
  private bgmStep = 0;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== "undefined") {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) {
      this.stopBgm();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  startBgm() {
    if (this.muted || this.bgmTimer !== null || typeof window === "undefined") {
      return;
    }
    this.ensureContext();
    // Subtle dark tactical bass + pulse loop (~120 BPM eighth notes = 250ms)
    const bassNotes = [55, 55, 65.41, 55, 49, 49, 61.74, 55];
    const arpNotes = [220, 261.63, 329.63, 293.66];

    this.bgmTimer = window.setInterval(() => {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;

      const step = this.bgmStep++;
      const now = ctx.currentTime;

      // Soft filtered sub-bass pulse on every 2nd step
      if (step % 2 === 0) {
        const freq = bassNotes[(step / 2) % bassNotes.length];
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now);
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(220, now);

        gain.gain.setValueAtTime(0.045, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.44);
      }

      // Very subtle high tactical pulse
      if (step % 4 === 1) {
        const arp = arpNotes[Math.floor(step / 4) % arpNotes.length];
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(arp, now);
        gain.gain.setValueAtTime(0.015, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.2);
      }
    }, 250);
  }

  stopBgm() {
    if (this.bgmTimer !== null && typeof window !== "undefined") {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  playTone(
    freq: number,
    durationSec: number,
    type: OscillatorType = "sine",
    gainVal = 0.08,
    endFreq?: number
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, endFreq),
        now + durationSec
      );
    }

    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec);
  }

  playDash() {
    this.playTone(540, 0.14, "triangle", 0.09, 190);
  }

  playHackTick(progress: number) {
    this.playTone(420 + progress * 320, 0.05, "sine", 0.035);
  }

  playNodeBreached() {
    this.playTone(523.25, 0.12, "triangle", 0.09);
    setTimeout(() => this.playTone(783.99, 0.18, "triangle", 0.09), 70);
  }

  playCaught() {
    this.playTone(220, 0.25, "sawtooth", 0.1, 75);
  }

  playSectorClear() {
    this.playTone(523.25, 0.12, "triangle", 0.09);
    setTimeout(() => this.playTone(659.25, 0.12, "triangle", 0.09), 90);
    setTimeout(() => this.playTone(1046.5, 0.24, "triangle", 0.1), 180);
  }
}
