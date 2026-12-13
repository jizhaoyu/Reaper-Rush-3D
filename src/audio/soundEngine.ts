import type { DeathCause, PowerupKind, TrapKind, WorldId } from '../core/types';

// Rising C-major pentatonic scale for addictive rapid Skully coin pickup chains!
const COIN_PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

interface WorldBgmSpec {
  baseStepSec: number;
  bass: number[];
  lead: number[];
  leadWave: OscillatorType;
  bassWave: OscillatorType;
  cutoff: number;
}

const WORLD_BGM: Record<WorldId, WorldBgmSpec> = {
  manor: {
    baseStepSec: 0.165,
    bass: [110, 110, 130.8, 123.5, 110, 146.8, 138.6, 98],
    lead: [440, 0, 523.25, 493.88, 440, 0, 587.33, 523.25, 440, 0, 659.25, 587.33, 523.25, 493.88, 440, 392.0],
    leadWave: 'triangle',
    bassWave: 'sawtooth',
    cutoff: 720,
  },
  caves: {
    baseStepSec: 0.16,
    bass: [92.5, 92.5, 110, 98, 82.4, 110, 123.5, 92.5],
    lead: [369.99, 0, 392.0, 0, 440.0, 392.0, 369.99, 329.63, 369.99, 0, 493.88, 440.0, 392.0, 0, 329.63, 293.66],
    leadWave: 'sawtooth',
    bassWave: 'triangle',
    cutoff: 580,
  },
  stakes: {
    baseStepSec: 0.15,
    bass: [146.8, 174.6, 220, 196, 164.8, 220, 261.6, 196],
    lead: [587.33, 698.46, 880.0, 783.99, 659.25, 880.0, 1046.5, 783.99, 587.33, 659.25, 783.99, 880.0, 1046.5, 880.0, 783.99, 698.46],
    leadWave: 'square',
    bassWave: 'sawtooth',
    cutoff: 960,
  },
  trials: {
    baseStepSec: 0.145,
    bass: [130.8, 130.8, 164.8, 155.6, 130.8, 196.0, 174.6, 146.8],
    lead: [523.25, 0, 659.25, 622.25, 523.25, 783.99, 698.46, 587.33, 523.25, 659.25, 783.99, 880.0, 783.99, 659.25, 622.25, 523.25],
    leadWave: 'sawtooth',
    bassWave: 'square',
    cutoff: 1050,
  },
};

/**
 * Pure WebAudio Lookahead Multi-Voice Synthesizer & Spatial SFX Engine:
 *  - DynamicsCompressorNode master limiter prevents clipping under dense layered audio
 *  - Dedicated bgmGain & sfxGain buses with automatic BGM ducking during Stumble/Death/Victory
 *  - Sample-accurate Lookahead Scheduler (25ms timer + 0.12s lookahead on ctx.currentTime)
 *  - Adaptive Grimmy danger heartbeat + BPM acceleration (+12% max)
 *  - Pentatonic coin streak chimes, surface footsteps, wall-scrape & stereo spatial trap cues
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Persistent Grimmy proximity threat audio bed (zero per-frame node churn)
  private threatOsc: OscillatorNode | null = null;
  private threatLfo: OscillatorNode | null = null;
  private threatLfoGain: GainNode | null = null;
  private threatFilt: BiquadFilterNode | null = null;
  private threatGain: GainNode | null = null;

  public muted = false;
  private paused = false;
  private pageHidden = false;
  private bgmVolume = 0.72;
  private sfxVolume = 1.0;
  private suspendTimer: number | null = null;
  private bgmTimer: number | null = null;
  private nextNoteTime = 0;
  private bgmStep = 0;
  private bgmWorld: WorldId = 'manor';
  private bgmPlaying = false;
  private chronoActive = false;
  private dangerLevel = 0; // 0..1 Grimmy proximity intensity
  private lastSpatialCueMs = 0;

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.005;
      this.compressor.release.value = 0.12;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.40;

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.bgmVolume;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVolume;

      this.bgmGain.connect(this.compressor);
      this.sfxGain.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Persistent low-rumble Grimmy proximity drone modulated by LFO
      this.threatOsc = this.ctx.createOscillator();
      this.threatOsc.type = 'sawtooth';
      this.threatOsc.frequency.value = 54;
      this.threatFilt = this.ctx.createBiquadFilter();
      this.threatFilt.type = 'lowpass';
      this.threatFilt.frequency.value = 150;
      this.threatFilt.Q.value = 4.2;
      this.threatGain = this.ctx.createGain();
      this.threatGain.gain.value = 0;

      this.threatLfo = this.ctx.createOscillator();
      this.threatLfo.type = 'sine';
      this.threatLfo.frequency.value = 3.6;
      this.threatLfoGain = this.ctx.createGain();
      this.threatLfoGain.gain.value = 55;
      this.threatLfo.connect(this.threatLfoGain);
      this.threatLfoGain.connect(this.threatFilt.frequency);

      this.threatOsc.connect(this.threatFilt);
      this.threatFilt.connect(this.threatGain);
      this.threatGain.connect(this.sfxGain);
      this.threatOsc.start();
      this.threatLfo.start();

      // Pre-bake 1-second reusable white-noise buffer (zero per-SFX buffer allocation!)
      const len = Math.floor(this.ctx.sampleRate * 1.0);
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    this.syncContextActiveState(false);
  }

  private syncContextActiveState(immediateSuspend = true): void {
    if (!this.ctx) return;
    const shouldBeActive = !this.muted && !this.paused && !this.pageHidden;
    if (shouldBeActive) {
      if (this.suspendTimer !== null) {
        clearTimeout(this.suspendTimer);
        this.suspendTimer = null;
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().then(() => {
          if (this.ctx && this.bgmPlaying) {
            this.nextNoteTime = this.ctx.currentTime + 0.04;
          }
        });
      }
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0.40, this.ctx.currentTime, 0.025);
      }
    } else {
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
      }
      this.updateThreatBed();
      if (this.ctx.state === 'running') {
        if (immediateSuspend) {
          void this.ctx.suspend();
        } else if (this.suspendTimer === null && typeof window !== 'undefined') {
          this.suspendTimer = window.setTimeout(() => {
            this.suspendTimer = null;
            if (this.ctx && (this.muted || this.paused || this.pageHidden) && this.ctx.state === 'running') {
              void this.ctx.suspend();
            }
          }, 60);
        }
      }
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncContextActiveState(false);
  }

  setBgmVolume(vol: number): void {
    this.bgmVolume = Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : 0.72;
    if (this.ctx && this.bgmGain) {
      const now = this.ctx.currentTime;
      this.bgmGain.gain.cancelScheduledValues(now);
      this.bgmGain.gain.setTargetAtTime(this.bgmVolume, now, 0.03);
    }
  }

  setSfxVolume(vol: number): void {
    this.sfxVolume = Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : 1.0;
    if (this.ctx && this.sfxGain) {
      const now = this.ctx.currentTime;
      this.sfxGain.gain.cancelScheduledValues(now);
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, now, 0.03);
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.syncContextActiveState(true);
  }

  setPageHidden(hidden: boolean): void {
    this.pageHidden = hidden;
    this.syncContextActiveState(true);
  }

  setDangerLevel(level: number): void {
    this.dangerLevel = Math.max(0, Math.min(1, level));
    this.updateThreatBed();
  }

  setChronoActive(active: boolean): void {
    this.chronoActive = active;
  }

  playSliderPreview(): void {
    this.tone(660, 880, 0.08, 'sine', 0.16);
  }

  private updateThreatBed(): void {
    if (!this.ctx || !this.threatGain || !this.threatFilt || !this.threatLfo) return;
    const active = this.bgmPlaying && !this.muted && !this.paused && !this.pageHidden && this.dangerLevel > 0.18;
    const now = this.ctx.currentTime;
    if (!active) {
      this.threatGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }
    const norm = (this.dangerLevel - 0.18) / 0.82;
    this.threatGain.gain.setTargetAtTime(0.02 + norm * 0.10, now, 0.08);
    this.threatFilt.frequency.setTargetAtTime(140 + norm * 220, now, 0.08);
    this.threatLfo.frequency.setTargetAtTime(3.2 + norm * 4.5, now, 0.08);
  }

  duckBgm(durationSec = 0.6): void {
    if (!this.ctx || !this.bgmGain) return;
    const now = this.ctx.currentTime;
    this.bgmGain.gain.cancelScheduledValues(now);
    this.bgmGain.gain.setTargetAtTime(this.bgmVolume * 0.45, now, 0.03);
    this.bgmGain.gain.setTargetAtTime(this.bgmVolume, now + durationSec, 0.18);
  }

  startBgm(world: WorldId): void {
    this.bgmWorld = world;
    this.bgmPlaying = true;
    this.bgmStep = 0;
    this.paused = false;
    if (this.ctx) {
      this.nextNoteTime = this.ctx.currentTime + 0.05;
    }
    this.syncContextActiveState(false);
    this.updateThreatBed();
    if (this.bgmTimer !== null || typeof window === 'undefined') return;
    this.bgmTimer = window.setInterval(() => {
      if (!this.bgmPlaying || this.muted || this.paused || this.pageHidden || !this.ctx || !this.bgmGain || this.ctx.state !== 'running') {
        return;
      }
      const lookahead = 0.12;
      if (this.nextNoteTime < this.ctx.currentTime) {
        this.nextNoteTime = this.ctx.currentTime + 0.02;
      }
      let guard = 0;
      while (this.nextNoteTime < this.ctx.currentTime + lookahead && guard++ < 4) {
        this.scheduleBgmStep(this.nextNoteTime, this.bgmStep++);
        const spec = WORLD_BGM[this.bgmWorld];
        // Smooth BPM swell up to +14% when Grimmy closes in, or slow dilation during Chrono Hourglass!
        const tempoScale = (1.0 / (1.0 + this.dangerLevel * 0.14)) * (this.chronoActive ? 1.16 : 1.0);
        this.nextNoteTime += spec.baseStepSec * tempoScale;
      }
    }, 25);
  }

  stopBgm(): void {
    this.bgmPlaying = false;
    this.updateThreatBed();
    if (this.bgmTimer !== null) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  private scheduleBgmStep(t: number, stepCount: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const spec = WORLD_BGM[this.bgmWorld];
    const step = stepCount % 16;

    // 1. Driving Bass Riff (every 2 steps)
    if (step % 2 === 0) {
      const freq = spec.bass[(step >> 1) % spec.bass.length];
      const osc = this.ctx.createOscillator();
      const filt = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = spec.bassWave;
      osc.frequency.setValueAtTime(freq, t);
      filt.type = 'lowpass';
      const cutoffScale = this.chronoActive ? 0.52 : 1.0;
      filt.frequency.setValueAtTime((spec.cutoff + this.dangerLevel * 320) * cutoffScale, t);
      g.gain.setValueAtTime(0.10, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + spec.baseStepSec * 1.7);
      osc.connect(filt).connect(g).connect(this.bgmGain);
      osc.onended = () => {
        osc.disconnect();
        filt.disconnect();
        g.disconnect();
      };
      osc.start(t);
      osc.stop(t + spec.baseStepSec * 1.75);
    }

    // 2. Gothic Organ / Volcanic / Rooftop Synth Lead Melody
    const leadHz = spec.lead[step];
    if (leadHz > 0) {
      const osc = this.ctx.createOscillator();
      const filt = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = spec.leadWave;
      osc.frequency.setValueAtTime(leadHz, t);
      filt.type = 'lowpass';
      const leadCutoffScale = this.chronoActive ? 0.58 : 1.0;
      filt.frequency.setValueAtTime((1650 + this.dangerLevel * 450) * leadCutoffScale, t);
      g.gain.setValueAtTime(0.048, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + spec.baseStepSec * 1.35);
      osc.connect(filt).connect(g).connect(this.bgmGain);
      osc.onended = () => {
        osc.disconnect();
        filt.disconnect();
        g.disconnect();
      };
      osc.start(t);
      osc.stop(t + spec.baseStepSec * 1.4);
    }

    // 3. Driving Kick (steps 0, 4, 8, 12) + Crisp Snare/Hi-Hat Pulse (steps 2, 6, 10, 14)
    if (step % 4 === 0) {
      const kick = this.ctx.createOscillator();
      const kg = this.ctx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(132, t);
      kick.frequency.exponentialRampToValueAtTime(36, t + 0.11);
      kg.gain.setValueAtTime(0.20, t);
      kg.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      kick.connect(kg).connect(this.bgmGain);
      kick.onended = () => {
        kick.disconnect();
        kg.disconnect();
      };
      kick.start(t);
      kick.stop(t + 0.13);
    } else if (step % 4 === 2 && this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(4200, t);
      const hg = this.ctx.createGain();
      hg.gain.setValueAtTime(0.032, t);
      hg.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      src.connect(hp).connect(hg).connect(this.bgmGain);
      src.onended = () => {
        src.disconnect();
        hp.disconnect();
        hg.disconnect();
      };
      src.start(t, Math.random() * 0.5, 0.05);
    }

    // 4. Adaptive Grimmy Proximity Lub-Dub Heartbeat Layer (dangerLevel > 0.20)!
    if (this.dangerLevel > 0.20 && (step === 0 || step === 1 || step === 8 || step === 9)) {
      const hb = this.ctx.createOscillator();
      const hg = this.ctx.createGain();
      hb.type = 'sine';
      const isLub = step === 0 || step === 8;
      hb.frequency.setValueAtTime(isLub ? 82 : 66, t);
      hb.frequency.exponentialRampToValueAtTime(34, t + 0.09);
      const vol = (this.dangerLevel - 0.18) * (isLub ? 0.30 : 0.21);
      hg.gain.setValueAtTime(Math.max(0.002, vol), t);
      hg.gain.exponentialRampToValueAtTime(0.001, t + 0.10);
      hb.connect(hg).connect(this.bgmGain);
      hb.onended = () => {
        hb.disconnect();
        hg.disconnect();
      };
      hb.start(t);
      hb.stop(t + 0.11);
    }
  }

  private routeToSfx(node: AudioNode, pan = 0): AudioNode | null {
    if (!this.ctx || !this.sfxGain) return null;
    if (Math.abs(pan) > 0.05 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(panner).connect(this.sfxGain);
      return panner;
    }
    node.connect(this.sfxGain);
    return null;
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    dur: number,
    type: OscillatorType = 'triangle',
    vol = 0.26,
    delay = 0,
    pan = 0
  ): void {
    if (this.muted || this.paused || this.pageHidden || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + dur);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    const panner = this.routeToSfx(g, pan);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
      panner?.disconnect();
    };
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  private noiseBurst(
    dur: number,
    cutoff: number,
    vol = 0.22,
    filterType: BiquadFilterType = 'lowpass',
    pan = 0,
    cutoffEnd?: number,
    delay = 0
  ): void {
    if (this.muted || this.paused || this.pageHidden || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = filterType;
    filt.frequency.setValueAtTime(cutoff, now);
    if (cutoffEnd !== undefined) {
      filt.frequency.exponentialRampToValueAtTime(Math.max(60, cutoffEnd), now + dur);
    }
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filt).connect(g);
    const panner = this.routeToSfx(g, pan);
    src.onended = () => {
      src.disconnect();
      filt.disconnect();
      g.disconnect();
      panner?.disconnect();
    };
    src.start(now, Math.random() * 0.4, dur + 0.02);
  }

  playJump(isDouble = false): void {
    this.tone(isDouble ? 330 : 215, isDouble ? 740 : 475, 0.14, 'triangle', 0.24);
  }

  playBirdFlap(): void {
    // Crisp two-beat bird-wing air whoosh + playful buoyant chirp!
    this.noiseBurst(0.11, 1850, 0.13, 'bandpass', -0.18, 950);
    this.noiseBurst(0.10, 2150, 0.12, 'bandpass', 0.18, 1050, 0.13);
    this.tone(290, 560, 0.12, 'sine', 0.14, 0.01);
    this.tone(360, 690, 0.10, 'triangle', 0.11, 0.13);
  }

  playFootstep(onWall = false, world: WorldId = 'manor', footSide: -1 | 0 | 1 = 0): void {
    const pitchJitter = footSide < 0 ? 0.96 : footSide > 0 ? 1.04 : 1.0;
    const pan = onWall ? footSide * 0.65 : footSide * 0.14;
    if (onWall) {
      // Crisp sneaker grip + masonry brick scuff
      this.tone(180 * pitchJitter, 90 * pitchJitter, 0.045, 'triangle', 0.095, 0, pan);
      this.noiseBurst(0.048, 2400, 0.08, 'bandpass', pan, 1450);
    } else if (world === 'caves') {
      // Volcanic basalt crunch
      this.tone(108 * pitchJitter, 48 * pitchJitter, 0.045, 'sine', 0.095, 0, pan);
      this.noiseBurst(0.036, 980, 0.06, 'bandpass', pan, 620);
    } else if (world === 'stakes') {
      // Crisp moonlit slate roof tile tap
      this.tone(148 * pitchJitter, 68 * pitchJitter, 0.035, 'triangle', 0.08, 0, pan);
      this.noiseBurst(0.028, 1750, 0.045, 'highpass', pan);
    } else if (world === 'trials') {
      // Crisp jade-basalt trial stone tap
      this.tone(156 * pitchJitter, 74 * pitchJitter, 0.038, 'triangle', 0.088, 0, pan);
      this.noiseBurst(0.030, 1950, 0.052, 'bandpass', pan, 1250);
    } else {
      // Solid gothic manor stone runner step
      this.tone(128 * pitchJitter, 58 * pitchJitter, 0.04, 'sine', 0.085, 0, pan);
      this.noiseBurst(0.032, 1250, 0.048, 'lowpass', pan);
    }
  }

  playWallScrape(wallSide: -1 | 0 | 1 = 0): void {
    const pan = wallSide * 0.72;
    this.noiseBurst(0.09, 2800, 0.072, 'bandpass', pan, 1950);
    this.tone(420, 310, 0.055, 'triangle', 0.035, 0, pan);
  }

  playSlide(): void {
    this.tone(175, 82, 0.12, 'triangle', 0.13);
    this.noiseBurst(0.20, 2100, 0.19, 'bandpass', 0, 720);
  }

  playSlideFriction(): void {
    this.noiseBurst(0.075, 1650, 0.055, 'bandpass', 0, 920);
  }

  playFastFall(): void {
    this.tone(540, 145, 0.15, 'sine', 0.16);
    this.noiseBurst(0.14, 2400, 0.12, 'bandpass', 0, 620);
  }

  playLandingImpact(impactSpeed = 12): void {
    const intensity = Math.max(0.35, Math.min(1.0, impactSpeed / 24));
    this.tone(115, 42, 0.09, 'sine', 0.16 * intensity);
    this.noiseBurst(0.08, 950, 0.12 * intensity, 'lowpass', 0, 420);
  }

  playWallBounce(): void {
    this.tone(260, 620, 0.13, 'sine', 0.28);
    this.noiseBurst(0.07, 1900, 0.14);
  }

  playTrickChime(comboMult = 1.0, tierUp = false): void {
    const scale = 1.0 + Math.min(0.32, (comboMult - 1.0) * 0.15);
    this.tone(587.33 * scale, 880 * scale, 0.11, 'triangle', 0.16);
    if (tierUp) {
      this.tone(880 * scale, 1318.5 * scale, 0.15, 'sine', 0.18, 0.045);
    }
  }

  playNearMiss(comboMult = 1.0): void {
    const pitchBoost = 1.0 + Math.min(0.55, (comboMult - 1.0) * 0.25);
    this.noiseBurst(0.14, 3400, 0.18, 'bandpass');
    this.tone(540 * pitchBoost, 1180 * pitchBoost, 0.13, 'sine', 0.22);
    this.tone(820 * pitchBoost, 1520 * pitchBoost, 0.15, 'triangle', 0.15, 0.04);
  }

  playCoin(gold: boolean, streakIdx = 0, comboMult = 1.0): void {
    const idx = streakIdx % COIN_PENTATONIC_HZ.length;
    const octaveLift = Math.min(1.5, 1.0 + Math.floor(streakIdx / COIN_PENTATONIC_HZ.length) * 0.25);
    const comboLift = 1.0 + Math.min(0.24, Math.max(0, comboMult - 1.0) * 0.12);
    const baseHz = COIN_PENTATONIC_HZ[idx] * octaveLift * comboLift;
    const mult = gold ? 1.25 : 1.0;
    this.tone(baseHz * mult, baseHz * mult * 1.48, 0.11, 'sine', 0.21);
    if (gold || comboMult >= 1.5) {
      this.tone(baseHz * 1.5, baseHz * 2.25, 0.14, 'triangle', gold ? 0.17 : 0.11, 0.045);
    }
    if (streakIdx > 0 && streakIdx % 8 === 7) {
      this.tone(baseHz * 2.0, baseHz * 2.5, 0.18, 'sine', 0.12, 0.06);
    }
  }

  playBoost(): void {
    this.tone(185, 980, 0.30, 'sawtooth', 0.18);
    this.tone(370, 1480, 0.26, 'triangle', 0.12, 0.04);
  }

  playShieldBreak(): void {
    this.tone(720, 190, 0.26, 'sawtooth', 0.26);
    this.noiseBurst(0.18, 2800, 0.24);
  }

  playSpring(): void {
    this.tone(140, 620, 0.22, 'sine', 0.32);
    this.tone(540, 320, 0.14, 'triangle', 0.22, 0.10);
  }

  playJumpPad(): void {
    // Punchy arcade spring-coil boing + airy skyward whoosh!
    this.tone(165, 860, 0.24, 'sine', 0.30);
    this.tone(330, 1240, 0.20, 'triangle', 0.18, 0.04);
    this.noiseBurst(0.18, 2800, 0.14, 'bandpass');
  }

  playStumble(): void {
    this.duckBgm(0.55);
    this.tone(190, 75, 0.18, 'square', 0.24);
    this.noiseBurst(0.12, 900, 0.20);
  }

  playBeamBonk(): void {
    this.duckBgm(0.50);
    // Comedic hollow wooden thud + dizzy chime!
    this.tone(240, 92, 0.15, 'triangle', 0.32);
    this.tone(680, 520, 0.14, 'sine', 0.15, 0.05);
    this.noiseBurst(0.08, 1100, 0.16, 'lowpass');
  }

  playBeartrapSnap(): void {
    this.duckBgm(0.55);
    // Sharp metallic jaw clamp!
    this.tone(980, 260, 0.11, 'sawtooth', 0.24);
    this.noiseBurst(0.09, 3600, 0.24, 'bandpass');
  }

  playExplosion(): void {
    this.duckBgm(0.75);
    // Deep booming powder-barrel blast!
    this.tone(125, 34, 0.36, 'sawtooth', 0.34);
    this.noiseBurst(0.38, 820, 0.34, 'lowpass');
  }

  playGrimmyLaugh(): void {
    // Eerie spectral descending chuckle (ha-ha-ha!)
    const notes = [410, 360, 315, 260];
    notes.forEach((hz, i) => {
      this.tone(hz, hz * 0.78, 0.11, 'sawtooth', 0.11, i * 0.11);
    });
  }

  playGrimmySlashCharge(): void {
    // Rising metallic scythe-draw screech + eerie ominous sub surge when locking a lane!
    this.tone(240, 880, 0.24, 'sawtooth', 0.14);
    this.tone(95, 58, 0.28, 'triangle', 0.16, 0.04);
    this.noiseBurst(0.22, 3400, 0.12, 'bandpass', 0, 1200, 0.04);
  }

  playGrimmyRecoil(): void {
    // Frustrated spectral hiss when Fred knocks back or outplays Grimmy!
    this.tone(540, 185, 0.22, 'sawtooth', 0.14);
    this.noiseBurst(0.18, 2200, 0.12, 'highpass', 0, 650);
  }

  playGuillotineChop(pan = 0, volScale = 1): void {
    const v = Math.max(0.05, Math.min(1.5, volScale));
    this.noiseBurst(0.16, 3600, 0.20 * v, 'bandpass', pan, 640);
    this.tone(860, 145, 0.16, 'sawtooth', 0.20 * v, 0.02, pan);
    this.tone(112, 42, 0.14, 'triangle', 0.18 * v, 0.07, pan);
  }

  playLaserZap(pan = 0, volScale = 1): void {
    const v = Math.max(0.05, Math.min(1.5, volScale));
    this.tone(1420, 260, 0.16, 'sawtooth', 0.15 * v, 0, pan);
    this.tone(720, 1180, 0.11, 'square', 0.08 * v, 0.02, pan);
    this.noiseBurst(0.11, 2900, 0.09 * v, 'highpass', pan, 1600);
  }

  playSpikedRoller(pan = 0, volScale = 1): void {
    const v = Math.max(0.05, Math.min(1.5, volScale));
    this.tone(92, 48, 0.20, 'sawtooth', 0.18 * v, 0, pan);
    this.tone(185, 96, 0.12, 'square', 0.08 * v, 0.04, pan);
    this.noiseBurst(0.18, 720, 0.15 * v, 'lowpass', pan, 360);
  }

  playWallSpikeWarn(pan = 0, volScale = 1): void {
    const v = Math.max(0.05, Math.min(1.5, volScale));
    this.tone(1180, 740, 0.08, 'triangle', 0.14 * v, 0, pan);
    this.tone(1680, 1320, 0.09, 'sine', 0.11 * v, 0.03, pan);
    this.noiseBurst(0.07, 3200, 0.08 * v, 'bandpass', pan);
  }

  playCountdownTick(go: boolean): void {
    if (go) {
      this.tone(523.25, 783.99, 0.14, 'triangle', 0.24);
      this.tone(783.99, 1046.5, 0.18, 'sine', 0.22, 0.04);
      this.noiseBurst(0.12, 2600, 0.10, 'bandpass');
    } else {
      this.tone(523.25, 493.88, 0.11, 'triangle', 0.19);
      this.tone(1046.5, 987.77, 0.07, 'sine', 0.08, 0.01);
    }
  }

  playShieldRecharge(): void {
    this.tone(440, 880, 0.18, 'sine', 0.20);
    this.tone(659.25, 1318.51, 0.22, 'triangle', 0.16, 0.05);
    this.tone(1046.5, 1567.98, 0.20, 'sine', 0.12, 0.10);
  }

  playMilestoneChime(): void {
    this.tone(587.33, 600, 0.13, 'triangle', 0.20, 0);
    this.tone(783.99, 800, 0.15, 'triangle', 0.20, 0.07);
    this.tone(1046.5, 1060, 0.24, 'sine', 0.24, 0.14);
  }

  playSpatialTrapCue(kind: TrapKind, dist: number, pan: number): void {
    if (this.muted || this.paused || this.pageHidden || !this.ctx || !this.sfxGain) return;
    const nowMs = performance.now();
    if (nowMs - this.lastSpatialCueMs < 380) return;
    this.lastSpatialCueMs = nowMs;

    const gainScale = Math.max(0.12, 1.0 - dist / 18.0);
    if (kind === 'guillotine') {
      this.playGuillotineChop(pan, gainScale * 0.55);
    } else if (kind === 'laser_bar') {
      this.playLaserZap(pan, gainScale * 0.65);
    } else if (kind === 'spiked_roller') {
      this.playSpikedRoller(pan, gainScale * 0.72);
    } else if (kind === 'wall_spike') {
      this.playWallSpikeWarn(pan, gainScale * 0.65);
    } else if (kind === 'sawblade') {
      this.tone(240 + gainScale * 140, 195 + gainScale * 90, 0.16, 'sawtooth', 0.075 * gainScale, 0, pan);
    } else if (kind === 'mace' || kind === 'crossbow') {
      this.noiseBurst(0.13, 1800, 0.11 * gainScale, 'bandpass', pan);
    } else if (kind === 'flame_vent') {
      this.noiseBurst(0.18, 950, 0.12 * gainScale, 'lowpass', pan);
    } else if (kind === 'rolling_boulder') {
      this.tone(86, 52, 0.18, 'triangle', 0.14 * gainScale, 0, pan);
    }
  }

  playVictory(): void {
    this.duckBgm(1.2);
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.tone(n, n * 1.02, 0.22, 'triangle', 0.24, idx * 0.095);
    });
  }

  playShopBuy(): void {
    this.tone(520, 860, 0.12, 'triangle', 0.22);
    this.tone(860, 1280, 0.16, 'sine', 0.22, 0.07);
  }

  playPowerup(kind: PowerupKind): void {
    if (kind === 'magnet') {
      this.tone(420, 960, 0.18, 'sine', 0.24);
      this.tone(640, 1280, 0.20, 'triangle', 0.18, 0.06);
    } else if (kind === 'double_coins') {
      this.tone(587.33, 880, 0.14, 'triangle', 0.22);
      this.tone(880, 1318.5, 0.20, 'sine', 0.24, 0.07);
    } else if (kind === 'shield_orb') {
      this.tone(440, 659.25, 0.16, 'triangle', 0.24);
      this.tone(659.25, 987.77, 0.22, 'sine', 0.22, 0.05);
    } else if (kind === 'chrono_hourglass') {
      // Deep crystalline time-warp bend
      this.tone(980, 260, 0.28, 'sine', 0.24);
      this.tone(740, 370, 0.26, 'triangle', 0.18, 0.05);
      this.noiseBurst(0.18, 1600, 0.10, 'bandpass', 0, 420);
    } else if (kind === 'ghost_cloak') {
      // Spectral hollow phase sweep
      this.tone(310, 820, 0.22, 'sine', 0.20);
      this.tone(620, 415, 0.24, 'triangle', 0.16, 0.06);
      this.noiseBurst(0.22, 2600, 0.12, 'bandpass');
    } else if (kind === 'sky_wings') {
      // Soaring bright aerial chord + wind rush
      this.tone(523.25, 1046.5, 0.20, 'triangle', 0.22);
      this.tone(783.99, 1567.98, 0.24, 'sine', 0.20, 0.045);
      this.noiseBurst(0.20, 3200, 0.14, 'bandpass');
    } else if (kind === 'shockwave_bomb') {
      // Thunderous trap-shattering radial blast!
      this.tone(155, 34, 0.34, 'sawtooth', 0.32);
      this.tone(680, 190, 0.20, 'square', 0.20, 0.02);
      this.noiseBurst(0.32, 1200, 0.30, 'lowpass');
    } else if (kind === 'spring_coil') {
      this.tone(220, 880, 0.15, 'triangle', 0.21);
      this.tone(440, 1320, 0.19, 'sine', 0.17, 0.09);
    } else if (kind === 'combo_heart') {
      this.tone(392, 523.25, 0.13, 'sine', 0.23);
      this.tone(523.25, 784, 0.16, 'sine', 0.23, 0.14);
    } else if (kind === 'ward_bell') {
      this.tone(988, 988, 0.55, 'sine', 0.18);
      this.tone(1479.98, 1479.98, 0.4, 'sine', 0.13, 0.03);
    } else if (kind === 'grip_boots') {
      this.tone(248, 112, 0.12, 'triangle', 0.25);
      this.tone(494, 988, 0.14, 'triangle', 0.2, 0.08);
    } else if (kind === 'fury_dash') {
      // Fury Dash ignition roar!
      this.tone(180, 720, 0.28, 'sawtooth', 0.24);
      this.noiseBurst(0.22, 2200, 0.20, 'bandpass');
    }
  }

  playReviveTotem(): void {
    const notes = [440, 554.37, 659.25, 880, 1174.66];
    notes.forEach((hz, i) => {
      this.tone(hz, hz * 1.04, 0.19, 'triangle', 0.24, i * 0.065);
    });
    this.noiseBurst(0.24, 3000, 0.15, 'bandpass');
  }

  playFurySmash(): void {
    this.tone(160, 52, 0.16, 'square', 0.26);
    this.noiseBurst(0.14, 1500, 0.24);
  }

  playDeath(cause: DeathCause, mildMode: boolean): void {
    this.duckBgm(1.0);
    if (mildMode) {
      this.tone(420, 110, 0.28, 'triangle', 0.30);
      this.tone(620, 280, 0.22, 'sine', 0.22, 0.11);
      return;
    }
    switch (cause) {
      case 'SLICED':
        this.tone(920, 140, 0.24, 'sawtooth', 0.30);
        this.noiseBurst(0.22, 3400, 0.28);
        break;
      case 'CRUSHED':
        this.tone(130, 32, 0.34, 'square', 0.34);
        this.noiseBurst(0.28, 700, 0.32);
        break;
      case 'IMPALED':
        this.tone(620, 95, 0.22, 'sawtooth', 0.30);
        this.noiseBurst(0.14, 2200, 0.26);
        break;
      case 'BURNED':
        this.noiseBurst(0.45, 1600, 0.30);
        this.tone(240, 80, 0.35, 'sawtooth', 0.20);
        break;
      case 'FALL':
        this.tone(680, 120, 0.65, 'sine', 0.28);
        break;
    }
  }

  dispose(): void {
    this.stopBgm();
    if (this.suspendTimer !== null) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    try {
      this.threatOsc?.stop();
      this.threatLfo?.stop();
    } catch {
      // ignore if already stopped
    }
    this.threatOsc?.disconnect();
    this.threatLfo?.disconnect();
    this.threatLfoGain?.disconnect();
    this.threatFilt?.disconnect();
    this.threatGain?.disconnect();
    this.bgmGain?.disconnect();
    this.sfxGain?.disconnect();
    this.compressor?.disconnect();
    this.masterGain?.disconnect();

    this.threatOsc = null;
    this.threatLfo = null;
    this.threatLfoGain = null;
    this.threatFilt = null;
    this.threatGain = null;
    this.bgmGain = null;
    this.sfxGain = null;
    this.compressor = null;
    this.masterGain = null;
    this.noiseBuffer = null;

    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
