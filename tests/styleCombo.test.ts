import { describe, it, expect } from 'vitest';
import { StyleComboTracker } from '../src/player/styleCombo';
import { InputController, type GamepadLike } from '../src/player/inputController';
import { GrimmyChaser } from '../src/entities/grimmyChaser';
import { ReaperWaveManager } from '../src/entities/reaperWave';
import { SoundEngine } from '../src/audio/soundEngine';

describe('StyleCombo, Gamepad Input & WebAudio Safety', () => {
  it('escalates Style Combo tiers up to x3.0, scales coin rewards, pushes Grimmy back, and resets on stumble', () => {
    const combo = new StyleComboTracker();
    const grimmy = new GrimmyChaser(0);
    grimmy.distance = 4.0;

    const r1 = combo.registerTrick('near_miss');
    expect(r1.multiplier).toBe(1.2);
    expect(r1.tierUp).toBe(true);
    expect(r1.bonusSkullies).toBeGreaterThanOrEqual(3);
    grimmy.onStylePushback(r1.pushbackMeters);
    expect(grimmy.distance).toBeGreaterThan(4.0);

    // Chain up to 8 tricks including spring_vault & vault_over -> x3.0 max multiplier!
    const vaultR = combo.registerTrick('vault_over');
    expect(vaultR.label).toContain('凌空越梁');
    const springR = combo.registerTrick('spring_vault');
    expect(springR.label).toContain('弹簧飞跃');
    for (let i = 0; i < 5; i++) {
      combo.registerTrick(i % 2 === 0 ? 'wall_chain' : 'slide_under');
    }
    expect(combo.comboCount).toBe(8);
    expect(combo.multiplier).toBe(3.0);
    expect(combo.scaleCoinReward(5)).toBe(15);

    // Stumble immediately resets combo back to x1.0
    combo.onStumble();
    expect(combo.comboCount).toBe(0);
    expect(combo.multiplier).toBe(1.0);
  });

  it('expires combo smoothly after the 5.5s freshness window elapses', () => {
    const combo = new StyleComboTracker();
    combo.registerTrick('near_miss');
    combo.update(3.0);
    expect(combo.comboCount).toBe(1);
    expect(combo.getFreshnessRatio()).toBeGreaterThan(0.4);
    combo.update(3.0);
    expect(combo.comboCount).toBe(0);
    expect(combo.multiplier).toBe(1.0);
  });

  it('polls standard Gamepad API analog steering, edge-triggered jump/slide, and pause callback', () => {
    let pauseCount = 0;
    const input = new InputController({ onPauseToggle: () => pauseCount++ });
    const makePad = (stickX: number, pressedIndices: number[]): GamepadLike => ({
      axes: [stickX, 0],
      buttons: Array.from({ length: 16 }, (_, idx) => ({ pressed: pressedIndices.includes(idx) })),
    });

    // Analog deadzone ignores tiny 0.08 drift
    const f0 = input.consumeFrame(makePad(0.08, []));
    expect(f0.moveX).toBe(0);

    // Press A (0), B (1), Start (9) + steer right 0.75
    const f1 = input.consumeFrame(makePad(0.75, [0, 1, 9]));
    input.pollControlButtons(makePad(0.75, [0, 1, 9]));
    expect(f1.moveX).toBeCloseTo(0.75, 2);
    expect(f1.jumpPressed).toBe(true);
    expect(f1.jumpHeld).toBe(true);
    expect(f1.slidePressed).toBe(true);
    expect(pauseCount).toBe(1);

    // Holding same buttons on next frame does NOT re-fire edge triggers
    const f2 = input.consumeFrame(makePad(0.75, [0, 1, 9]));
    input.pollControlButtons(makePad(0.75, [0, 1, 9]));
    expect(f2.jumpPressed).toBe(false);
    expect(f2.jumpHeld).toBe(true);
    expect(f2.slidePressed).toBe(false);
    expect(pauseCount).toBe(1);
  });

  it('runs SoundEngine safely in headless/Node environments without crashing', () => {
    const s = new SoundEngine();
    expect(() => {
      s.unlock();
      s.startBgm('manor');
      s.setDangerLevel(0.8);
      s.playFootstep(true, 'stakes', 1);
      s.playFootstep(false, 'caves', -1);
      s.playWallScrape(-1);
      s.playSlide();
      s.playSlideFriction();
      s.playFastFall();
      s.playLandingImpact(22);
      s.playTrickChime(2.0, true);
      s.playNearMiss(2.0);
      s.playCoin(true, 12, 2.5);
      s.playGrimmyLaugh();
      s.playJumpPad();
      s.playBeamBonk();
      s.playBeartrapSnap();
      s.playExplosion();
      s.playPowerup('magnet');
      s.playPowerup('double_coins');
      s.playPowerup('fury_dash');
      s.playPowerup('shield_orb');
      s.playPowerup('chrono_hourglass');
      s.playPowerup('ghost_cloak');
      s.playPowerup('sky_wings');
      s.playPowerup('shockwave_bomb');
      s.playReviveTotem();
      s.playFurySmash();
      s.playSpatialTrapCue('sawblade', 8.0, -0.5);
      s.playSpatialTrapCue('guillotine', 6.0, 0.2);
      s.playSpatialTrapCue('laser_bar', 7.0, -0.4);
      s.playSpatialTrapCue('spiked_roller', 5.0, 0.6);
      s.playSpatialTrapCue('wall_spike', 9.0, -1.0);
      s.setBgmVolume(0.45);
      s.setSfxVolume(0.8);
      s.playGuillotineChop();
      s.playLaserZap();
      s.playSpikedRoller();
      s.playWallSpikeWarn();
      s.playCountdownTick(false);
      s.playCountdownTick(true);
      s.playShieldRecharge();
      s.playMilestoneChime();
      s.setPaused(true);
      s.setPageHidden(true);
      s.setPageHidden(false);
      s.setPaused(false);
      s.duckBgm(0.4);
      s.stopBgm();
      s.dispose();
    }).not.toThrow();
  });

  it('supports touch swipe gestures, chained vertical flicks, SOCD keyboard strafing, and blur reset', () => {
    const input = new InputController();
    input.feedTouchStart(1, 200, 300);
    input.feedTouchMove(1, 260, 250); // right + swipe up
    const f1 = input.consumeFrame(null);
    expect(f1.moveX).toBeCloseTo(0.8, 2);
    expect(f1.jumpPressed).toBe(true);
    expect(f1.slidePressed).toBe(false);

    // Chained reverse swipe down without lifting finger triggers fast-fall/slide!
    input.feedTouchMove(1, 260, 305);
    const f1b = input.consumeFrame(null);
    expect(f1b.slidePressed).toBe(true);
    input.feedTouchEnd(1);

    // Mock window event target to verify SOCD counter-strafing, Ctrl+R bypass, and blur cleanup
    const listeners = new Map<string, ((ev: unknown) => void)[]>();
    const fakeWin = {
      addEventListener: (type: string, fn: (ev: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
      removeEventListener: (type: string, fn: (ev: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        listeners.set(type, list.filter((x) => x !== fn));
      },
    } as unknown as Window;

    let restarts = 0;
    const kbInput = new InputController({ onQuickRestart: () => restarts++ });
    kbInput.attach(fakeWin);
    const emit = (type: string, ev: Record<string, unknown>) => {
      for (const fn of listeners.get(type) ?? []) fn(ev);
    };

    // Ctrl+R must NOT hijack browser refresh
    emit('keydown', { code: 'KeyR', ctrlKey: true, repeat: false, preventDefault: () => {} });
    expect(restarts).toBe(0);

    // Hold A then tap D without releasing A -> SOCD prioritizes latest horizontal direction (+1)
    emit('keydown', { code: 'KeyA', repeat: false, preventDefault: () => {} });
    emit('keydown', { code: 'KeyD', repeat: false, preventDefault: () => {} });
    expect(kbInput.consumeFrame(null).moveX).toBe(1);

    // Release D -> falls back cleanly to held A (-1)
    emit('keyup', { code: 'KeyD' });
    expect(kbInput.consumeFrame(null).moveX).toBe(-1);

    // Queue jump then blur window -> clears all held keys and transient queues
    emit('keydown', { code: 'Space', repeat: false, preventDefault: () => {} });
    emit('blur', {});
    const afterBlur = kbInput.consumeFrame(null);
    expect(afterBlur.moveX).toBe(0);
    expect(afterBlur.jumpPressed).toBe(false);
    expect(afterBlur.jumpHeld).toBe(false);
    kbInput.detach(fakeWin);
  });

  it('continues granting pushback at max x3.0 combo tier and clears stale trick label on stumble', () => {
    const combo = new StyleComboTracker();
    for (let i = 0; i < 9; i++) {
      const r = combo.registerTrick('slide_under');
      combo.update(0.5);
      if (i >= 8) {
        expect(r.multiplier).toBe(3.0);
        expect(r.pushbackMeters).toBeGreaterThan(0);
      }
    }
    expect(combo.lastTrickLabel.length).toBeGreaterThan(0);
    combo.onStumble();
    expect(combo.lastTrickLabel).toBe('');
    expect(combo.lastTrickTimer).toBe(0);
  });

  it('telegraphs and launches ReaperWave, hitting grounded players in lane and rewarding high-jump dodges', () => {
    const rw = new ReaperWaveManager();
    rw.reset(0.2);

    // Step past 0.2s cooldown -> enters TELEGRAPH on nearest lane (0)
    const rTele = rw.update(0.25, true, 0.1, 0, -50, 20, 6.0, true);
    expect(rTele.telegraphedLaneX).toBe(0);
    expect(rw.phase).toBe('TELEGRAPH');

    // Step past 1.3s telegraph -> launches ACTIVE blade
    const rLaunch = rw.update(1.35, true, 0.1, 0, -80, 20, 6.0, true);
    expect(rLaunch.launched).toBe(true);
    expect(rw.phase).toBe('ACTIVE');

    // Advance until wave crosses playerZ while Fred stays grounded in target lane -> hitPlayer
    let gotHit = false;
    for (let i = 0; i < 40; i++) {
      const r = rw.update(0.02, true, 0.0, 0.0, -80, 20, 6.0, true);
      if (r.hitPlayer) gotHit = true;
    }
    expect(gotHit).toBe(true);

    // Repeat with Fred jumping high above the wave (y = 2.1m) -> clean dodge reward, zero hit!
    rw.reset(0.1);
    rw.update(0.15, true, 0.0, 0, -120, 20, 6.0, true);
    rw.update(1.35, true, 0.0, 0, -145, 20, 6.0, true);
    let dodged = false;
    let hitHigh = false;
    for (let i = 0; i < 40; i++) {
      const r = rw.update(0.02, true, 0.0, 2.1, -145, 20, 6.0, true);
      if (r.hitPlayer) hitHigh = true;
      if (r.dodgedPos) dodged = true;
    }
    expect(hitHigh).toBe(false);
    expect(dodged).toBe(true);
  });

  it('merges virtual touch pad states cleanly with keyboard inputs and clears on reset', () => {
    const listeners = new Map<string, ((ev: unknown) => void)[]>();
    const fakeWin = {
      addEventListener: (type: string, fn: (ev: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
      removeEventListener: (type: string, fn: (ev: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        listeners.set(type, list.filter((x) => x !== fn));
      },
    } as unknown as Window;

    const input = new InputController();
    input.attach(fakeWin);
    const emit = (type: string, ev: Record<string, unknown>) => {
      for (const fn of listeners.get(type) ?? []) fn(ev);
    };

    // Virtual steering SOCD: left -> right override -> release right falls back to left
    input.setVirtualState('left', true);
    expect(input.consumeFrame(null).moveX).toBe(-1);
    input.setVirtualState('right', true);
    expect(input.consumeFrame(null).moveX).toBe(1);
    input.setVirtualState('right', false);
    expect(input.consumeFrame(null).moveX).toBe(-1);
    input.setVirtualState('left', false);
    expect(input.consumeFrame(null).moveX).toBe(0);

    // Virtual jump & slide edge triggers combine cleanly with held keyboard steer
    emit('keydown', { code: 'KeyA', repeat: false, preventDefault: () => {} });
    input.setVirtualState('jump', true);
    const j1 = input.consumeFrame(null);
    expect(j1.moveX).toBe(-1);
    expect(j1.jumpPressed).toBe(true);
    expect(j1.jumpHeld).toBe(true);

    // Repeating virtual active=true while already held must NOT re-trigger jumpPressed edge
    input.setVirtualState('jump', true);
    const j2 = input.consumeFrame(null);
    expect(j2.jumpPressed).toBe(false);
    expect(j2.jumpHeld).toBe(true);

    input.setVirtualState('slide', true);
    const s1 = input.consumeFrame(null);
    expect(s1.slidePressed).toBe(true);
    expect(s1.slideHeld).toBe(true);

    // Reset clears all held virtual buttons and keyboard state
    input.reset();
    const afterReset = input.consumeFrame(null);
    expect(afterReset.moveX).toBe(0);
    expect(afterReset.jumpPressed).toBe(false);
    expect(afterReset.jumpHeld).toBe(false);
    expect(afterReset.slidePressed).toBe(false);
    expect(afterReset.slideHeld).toBe(false);
    input.detach(fakeWin);
  });

  it('scales bgmGain/sfxGain volumes and proportional duckBgm cleanly when AudioContext is available', () => {
    const fakeParam = (init: number) => ({
      value: init,
      setTargetAtTime(val: number) {
        this.value = val;
      },
      setValueAtTime() {},
      exponentialRampToValueAtTime() {},
      cancelScheduledValues() {},
    });
    const fakeGainNode = () => ({
      gain: fakeParam(1),
      connect() {
        return this;
      },
      disconnect() {},
    });
    const fakeAudioCtx = function () {
      return {
        currentTime: 10,
        sampleRate: 44100,
        state: 'running',
        destination: {},
        createGain: fakeGainNode,
        createDynamicsCompressor: () => ({
          threshold: fakeParam(-14),
          knee: fakeParam(18),
          ratio: fakeParam(6),
          attack: fakeParam(0.005),
          release: fakeParam(0.12),
          connect() {
            return this;
          },
          disconnect() {},
        }),
        createOscillator: () => ({
          type: 'sine',
          frequency: fakeParam(440),
          onended: null,
          connect() {
            return this;
          },
          disconnect() {},
          start() {},
          stop() {},
        }),
        createBiquadFilter: () => ({
          type: 'lowpass',
          frequency: fakeParam(800),
          Q: fakeParam(1),
          connect() {
            return this;
          },
          disconnect() {},
        }),
        createBuffer: (_c: number, len: number) => ({
          getChannelData: () => new Float32Array(len),
        }),
        createBufferSource: () => ({
          buffer: null,
          onended: null,
          connect() {
            return this;
          },
          disconnect() {},
          start() {},
        }),
        createStereoPanner: () => ({
          pan: fakeParam(0),
          connect() {
            return this;
          },
          disconnect() {},
        }),
        resume: async () => {},
        suspend: async () => {},
        close: async () => {},
      };
    };

    const g = globalThis as unknown as { window?: Record<string, unknown> };
    const prevWin = g.window;
    g.window = { AudioContext: fakeAudioCtx, setInterval, clearInterval, setTimeout, clearTimeout };
    try {
      const s = new SoundEngine();
      s.setBgmVolume(0.5);
      s.setSfxVolume(0.25);
      s.unlock();

      const internal = s as unknown as {
        bgmGain: { gain: { value: number } } | null;
        sfxGain: { gain: { value: number } } | null;
      };
      expect(internal.bgmGain?.gain.value).toBeCloseTo(0.5, 2);
      expect(internal.sfxGain?.gain.value).toBeCloseTo(0.25, 2);

      s.setBgmVolume(1.5);
      s.setSfxVolume(-0.2);
      expect(internal.bgmGain?.gain.value).toBeCloseTo(1.0, 2);
      expect(internal.sfxGain?.gain.value).toBeCloseTo(0.0, 2);

      s.setBgmVolume(0.6);
      s.duckBgm(0.5);
      expect(internal.bgmGain?.gain.value).toBeCloseTo(0.6, 2);

      s.playCountdownTick(false);
      s.playCountdownTick(true);
      s.playGuillotineChop();
      s.playLaserZap();
      s.playSpikedRoller();
      s.playWallSpikeWarn();
      s.playShieldRecharge();
      s.playMilestoneChime();
      s.playReviveTotem();
      s.dispose();
    } finally {
      g.window = prevWin;
    }
  });

  it('triggers pocket consumable hotkeys (1/Q and 2/E) and escalates Grimmy pressure on higher Endless tiers', () => {
    const listeners = new Map<string, ((ev: unknown) => void)[]>();
    const fakeWin = {
      addEventListener: (type: string, fn: (ev: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
      removeEventListener: (type: string, fn: (ev: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        listeners.set(type, list.filter((x) => x !== fn));
      },
    } as unknown as Window;

    let item1Count = 0;
    let item2Count = 0;
    const inp = new InputController({
      onUseItem1: () => item1Count++,
      onUseItem2: () => item2Count++,
    });
    inp.attach(fakeWin);
    const fire = (code: string) => {
      for (const fn of listeners.get('keydown') ?? []) {
        fn({ code, repeat: false, preventDefault: () => {} });
      }
    };
    fire('KeyQ');
    fire('Digit1');
    fire('KeyE');
    fire('Digit2');
    expect(item1Count).toBe(2);
    expect(item2Count).toBe(2);
    inp.detach(fakeWin);

    const tier1 = new GrimmyChaser(0);
    const tier8 = new GrimmyChaser(0);
    tier1.distance = 8.0;
    tier8.distance = 8.0;
    tier1.update(1.0, false, false, 1);
    tier8.update(1.0, false, false, 8);
    expect(tier1.distance).toBeGreaterThan(8.0);
    expect(tier8.distance).toBeLessThan(tier1.distance);
  });
});
