export type SoundscapeId = 'hearth' | 'chimes' | 'snowfall';

export const SOUNDSCAPE_LABELS: Record<SoundscapeId, { name: string; caption: string }> = {
  hearth: { name: 'Winter hearth', caption: 'Soft music box & warm crackle' },
  chimes: { name: 'Starlit chimes', caption: 'Gentle winter bells & night breeze' },
  snowfall: { name: 'Quiet snowfall', caption: 'Hushed winter wind & distant glow' },
};

/**
 * Shared low-overhead pulse bridge between the ambient audio engine and
 * the continuous layered snowfall canvas (no React re-renders per frame).
 */
export const atmospherePulse = {
  breeze: 0.25, // 0..1 gentle wind swell
  chimeEnergy: 0, // 0..1 decays smoothly after each ambient note
  lastChimeX: 0.5, // 0..1 normalized horizontal highlight position
  ambientPlaying: false,
};

// Warm holiday scales (Hz)
const HEARTH_NOTES = [349.23, 440.0, 523.25, 659.25, 587.33, 523.25, 440.0, 392.0]; // Fmaj9 warmth
const CHIME_NOTES = [587.33, 659.25, 739.99, 880.0, 987.77, 1174.66, 880.0, 739.99]; // D major pentatonic
const SNOW_NOTES = [523.25, 659.25, 783.99, 1046.5];

class AtmosphereAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private padOscA: OscillatorNode | null = null;
  private padOscB: OscillatorNode | null = null;
  private padGain: GainNode | null = null;

  private muted = true;
  private volume = 0.55;
  private soundscape: SoundscapeId = 'hearth';
  private reducedMotion = false;
  private startedAmbient = false;

  private noteTimer: number | null = null;
  private crackleTimer: number | null = null;
  private breezeTimer: number | null = null;
  private noteIndex = 0;
  private phase = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      this.ctx = new AudioCtor();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);

      this.ambientGain = this.ctx.createGain();
      this.ambientGain.gain.value = 0.55;
      this.ambientGain.connect(this.masterGain);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, seconds = 2.5): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.04 * white) / 1.04;
      lastOut = data[i];
      data[i] *= 2.4;
    }
    return buffer;
  }

  private startAmbientBed(): void {
    if (this.startedAmbient) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.ambientGain) return;
    this.startedAmbient = true;

    // Soft filtered winter breeze noise loop
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, 3);
    noise.loop = true;

    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 340;
    this.windFilter.Q.value = 1.6;

    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.06;

    noise.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.ambientGain);
    noise.start();

    // Gentle warm low pine pad
    this.padGain = ctx.createGain();
    this.padGain.gain.value = 0.028;
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 420;

    this.padOscA = ctx.createOscillator();
    this.padOscA.type = 'sine';
    this.padOscA.frequency.value = 174.61; // F3

    this.padOscB = ctx.createOscillator();
    this.padOscB.type = 'triangle';
    this.padOscB.frequency.value = 261.63; // C4

    this.padOscA.connect(padFilter);
    this.padOscB.connect(padFilter);
    padFilter.connect(this.padGain);
    this.padGain.connect(this.ambientGain);
    this.padOscA.start();
    this.padOscB.start();

    this.applySoundscapeTone();
    this.startSchedulers();
  }

  private applySoundscapeTone(): void {
    if (!this.ctx || !this.windGain || !this.padGain || !this.padOscA || !this.padOscB) return;
    const now = this.ctx.currentTime;
    const calmScale = this.reducedMotion ? 0.65 : 1;

    if (this.soundscape === 'hearth') {
      this.padOscA.frequency.setTargetAtTime(174.61, now, 0.8);
      this.padOscB.frequency.setTargetAtTime(261.63, now, 0.8);
      this.padGain.gain.setTargetAtTime(0.032 * calmScale, now, 0.8);
      this.windGain.gain.setTargetAtTime(0.045 * calmScale, now, 0.8);
    } else if (this.soundscape === 'chimes') {
      this.padOscA.frequency.setTargetAtTime(146.83, now, 0.8); // D3
      this.padOscB.frequency.setTargetAtTime(220.0, now, 0.8); // A3
      this.padGain.gain.setTargetAtTime(0.024 * calmScale, now, 0.8);
      this.windGain.gain.setTargetAtTime(0.065 * calmScale, now, 0.8);
    } else {
      this.padOscA.frequency.setTargetAtTime(130.81, now, 0.8); // C3
      this.padOscB.frequency.setTargetAtTime(196.0, now, 0.8); // G3
      this.padGain.gain.setTargetAtTime(0.014 * calmScale, now, 0.8);
      this.windGain.gain.setTargetAtTime(0.095 * calmScale, now, 0.8);
    }
  }

  private startSchedulers(): void {
    if (this.breezeTimer !== null) return;

    // Smooth breeze wave synced with snowfall canvas drift
    this.breezeTimer = window.setInterval(() => {
      if (this.reducedMotion) {
        atmospherePulse.breeze += (0.12 - atmospherePulse.breeze) * 0.08;
      } else {
        this.phase += 0.045;
        atmospherePulse.breeze = 0.5 + 0.42 * Math.sin(this.phase * 0.45) + 0.08 * Math.cos(this.phase * 1.1);
      }
      atmospherePulse.chimeEnergy *= 0.92;

      if (this.ctx && this.windFilter && !this.muted) {
        const baseFreq = this.soundscape === 'snowfall' ? 280 : 320;
        const span = this.reducedMotion ? 40 : 210;
        this.windFilter.frequency.setTargetAtTime(
          baseFreq + atmospherePulse.breeze * span,
          this.ctx.currentTime,
          0.25,
        );
      }
    }, 80);

    const scheduleNote = () => {
      if (!this.muted && this.ctx && this.ambientGain) {
        this.triggerAmbientNote();
      }
      const baseDelay =
        this.soundscape === 'chimes' ? 1450 : this.soundscape === 'hearth' ? 1850 : 3600;
      const jitter = Math.random() * 650;
      const delay = this.reducedMotion ? baseDelay * 1.85 + jitter : baseDelay + jitter;
      this.noteTimer = window.setTimeout(scheduleNote, delay);
    };
    this.noteTimer = window.setTimeout(scheduleNote, 900);

    const scheduleCrackle = () => {
      if (!this.muted && !this.reducedMotion && this.soundscape === 'hearth' && this.ctx && this.ambientGain) {
        this.triggerHearthCrackle();
      }
      this.crackleTimer = window.setTimeout(scheduleCrackle, 240 + Math.random() * 880);
    };
    this.crackleTimer = window.setTimeout(scheduleCrackle, 600);
  }

  private triggerAmbientNote(): void {
    if (!this.ctx || !this.ambientGain) return;
    const scale =
      this.soundscape === 'hearth'
        ? HEARTH_NOTES
        : this.soundscape === 'chimes'
          ? CHIME_NOTES
          : SNOW_NOTES;
    const freq = scale[this.noteIndex % scale.length];
    this.noteIndex += 1 + (Math.random() > 0.72 ? 1 : 0);

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.value = freq;
    overtone.type = 'sine';
    overtone.frequency.value = freq * 2;

    const overGain = this.ctx.createGain();
    overGain.gain.value = this.soundscape === 'chimes' ? 0.18 : 0.08;

    const peak = this.soundscape === 'snowfall' ? 0.032 : this.reducedMotion ? 0.038 : 0.055;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);

    osc.connect(gain);
    overtone.connect(overGain);
    overGain.connect(gain);
    gain.connect(this.ambientGain);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + 2.9);
    overtone.stop(now + 2.9);

    // Sync subtle gold shimmer on snowfall canvas
    atmospherePulse.chimeEnergy = this.reducedMotion ? 0.15 : 0.9;
    atmospherePulse.lastChimeX = 0.15 + Math.random() * 0.7;
  }

  private triggerHearthCrackle(): void {
    if (!this.ctx || !this.ambientGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(900 + Math.random() * 1800, now);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.025);
    gain.gain.setValueAtTime(0.008 + Math.random() * 0.012, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);
    osc.connect(gain);
    gain.connect(this.ambientGain);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    atmospherePulse.ambientPlaying = !muted;
    if (!muted) {
      this.startAmbientBed();
      this.ensureContext();
    }
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.18);
    }
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0.05, Math.min(1, vol));
    if (this.ctx && this.masterGain && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.08);
    }
  }

  setSoundscape(id: SoundscapeId): void {
    this.soundscape = id;
    this.applySoundscapeTone();
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    this.applySoundscapeTone();
  }

  // --- Festive One-Shot Effects ---

  private tone(freq: number, delay: number, duration: number, peak: number, type: OscillatorType = 'sine'): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + duration + 0.04);
  }

  playDoorOpen(): void {
    // Warm welcoming Fmaj9 chime chord
    [261.63, 349.23, 440.0, 523.25, 659.25].forEach((f, i) => {
      this.tone(f, i * 0.09, 1.9, 0.09, 'sine');
    });
  }

  playCrackerBurst(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    // Crisp paper snap
    const buf = this.createNoiseBuffer(ctx, 0.22);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1100;
    const g = ctx.createGain();
    const now = ctx.currentTime;
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);

    // Sparkle cascade
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      this.tone(f, 0.07 + i * 0.055, 0.9, 0.09, 'triangle');
    });
  }

  playWrapChime(): void {
    this.tone(587.33, 0, 0.35, 0.05, 'sine');
    this.tone(880.0, 0.06, 0.4, 0.045, 'sine');
  }

  playSleighLaunch(): void {
    // Bright sleigh bells shimmer
    const bells = [1760, 2093, 2349, 2637, 2093, 2637, 3136];
    bells.forEach((f, i) => {
      this.tone(f, i * 0.07, 0.28, 0.05, 'triangle');
    });
    this.tone(440, 0.12, 1.1, 0.07, 'sine');
    this.tone(659.25, 0.24, 1.2, 0.07, 'sine');
    this.tone(880, 0.36, 1.3, 0.07, 'sine');
  }

  playUnwrap(): void {
    [392.0, 493.88, 587.33, 783.99].forEach((f, i) => {
      this.tone(f, i * 0.075, 1.1, 0.08, 'sine');
    });
  }

  playFirework(): void {
    this.tone(110, 0, 0.32, 0.16, 'sine');
    [783.99, 1046.5, 1318.5, 1567.98].forEach((f, i) => {
      this.tone(f, 0.08 + i * 0.045, 0.75, 0.065, 'triangle');
    });
  }
}

export const atmosphereAudio = new AtmosphereAudioEngine();
