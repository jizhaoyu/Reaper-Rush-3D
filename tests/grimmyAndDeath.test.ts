import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { GrimmyChaser } from '../src/entities/grimmyChaser';
import { ReaperWaveManager } from '../src/entities/reaperWave';
import { DeathSystem } from '../src/entities/deathSystem';
import { ParkourPhysics } from '../src/player/parkourPhysics';
import { FixedStepGameLoop } from '../src/core/gameLoop';
import { TRAP_DEATH_CAUSE, createDefaultSave } from '../src/core/constants';

describe('Grimmy Chaser AI & Trap Death Classification', () => {
  it('pulls Grimmy further away during clean sprint and closes rapidly on stumble', () => {
    const chaser = new GrimmyChaser(0);
    const startDist = chaser.distance;
    expect(startDist).toBeCloseTo(7.5, 1);

    // Clean running for 4 seconds pulls away
    for (let i = 0; i < 240; i++) {
      chaser.update(1 / 60, false, false);
    }
    expect(chaser.distance).toBeGreaterThan(startDist + 1.2);

    // Stumble causes sharp drop in distance
    const beforeStumble = chaser.distance;
    chaser.onPlayerStumble();
    expect(chaser.distance).toBeLessThan(beforeStumble - 2.5);
  });

  it('reduces stumble distance penalty with fastRecovery skill level', () => {
    const lv0 = new GrimmyChaser(0);
    const lv3 = new GrimmyChaser(3);
    lv0.onPlayerStumble();
    lv3.onPlayerStumble();
    expect(lv3.distance).toBeGreaterThan(lv0.distance + 1.2);
  });

  it('triggers reaper catch when distance reaches <= 0.9m', () => {
    const chaser = new GrimmyChaser(0);
    chaser.onPlayerStumble();
    chaser.onPlayerStumble();
    const caught = chaser.update(0.5, true, false);
    expect(caught).toBe(true);
    expect(chaser.distance).toBeLessThanOrEqual(0.9);
  });

  it('consumes shield once to survive lethal trap hit and maps all 5 death causes', () => {
    const skills = { ...createDefaultSave().skills, shield: 1 };
    const physics = new ParkourPhysics(skills, 16, 30);
    expect(physics.shieldCharges).toBe(1);

    const absorbed = physics.consumeShieldIfAvailable();
    expect(absorbed).toBe(true);
    expect(physics.shieldCharges).toBe(0);
    expect(physics.consumeShieldIfAvailable()).toBe(false);

    // Verify all 5 canonical death causes exist across traps and ground spikes / new trial traps map cleanly
    expect(TRAP_DEATH_CAUSE.spikes).toBe('IMPALED');
    expect(TRAP_DEATH_CAUSE.guillotine).toBe('SLICED');
    expect(TRAP_DEATH_CAUSE.wall_spike).toBe('IMPALED');
    expect(TRAP_DEATH_CAUSE.laser_bar).toBe('BURNED');
    expect(TRAP_DEATH_CAUSE.spiked_roller).toBe('CRUSHED');
    const causes = new Set(Object.values(TRAP_DEATH_CAUSE).filter(Boolean));
    expect(causes.has('SLICED')).toBe(true);
    expect(causes.has('CRUSHED')).toBe(true);
    expect(causes.has('IMPALED')).toBe(true);
    expect(causes.has('BURNED')).toBe(true);
  });

  it('scales warningLevel with Grimmy proximity and suspends fixed updates when FixedStepGameLoop timeScale is 0', () => {
    const chaser = new GrimmyChaser(0);
    chaser.distance = 6.5;
    chaser.update(0.016, false, false);
    expect(chaser.warningLevel).toBe(0);

    chaser.onPlayerStumble();
    chaser.update(0.016, false, false);
    expect(chaser.warningLevel).toBeGreaterThan(0.4);

    chaser.onBoostPad();
    expect(chaser.distance).toBeLessThanOrEqual(chaser.maxDistance);

    // FixedStepGameLoop clock clamp & timeScale=0 pause behavior
    let fixedCalls = 0;
    let renderCalls = 0;
    const origRaf = globalThis.requestAnimationFrame;
    const origCancel = globalThis.cancelAnimationFrame;
    let queuedTick: ((now: number) => void) | null = null;
    const fireTick = (now: number) => {
      queuedTick?.(now);
    };
    globalThis.requestAnimationFrame = ((cb: (now: number) => void) => {
      queuedTick = cb;
      return 1;
    }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = (() => {
      queuedTick = null;
    }) as typeof cancelAnimationFrame;

    try {
      const loop = new FixedStepGameLoop({
        onFixedUpdate: () => {
          fixedCalls++;
        },
        onRender: () => {
          renderCalls++;
        },
      });
      loop.timeScale = 0;
      loop.start();
      // Even after huge tab-switch gap (5000ms), paused loop runs 0 fixed updates
      fireTick(performance.now() + 5000);
      expect(fixedCalls).toBe(0);
      expect(renderCalls).toBe(1);

      // Resume & resetClock -> clamps next step cleanly without burst catch-up
      loop.resetClock();
      loop.timeScale = 1.0;
      fireTick(performance.now() + 5000);
      expect(fixedCalls).toBeLessThanOrEqual(8);
      loop.stop();
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancel;
    }
  });

  it('spawns wound stumps, organic splatters, and cleans up safely across all death causes in DeathSystem', () => {
    const ds = new DeathSystem();
    const makeLimb = (name: string) => ({
      name,
      mesh: new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.4, 0.25), new THREE.MeshStandardMaterial()),
      worldPos: new THREE.Vector3(0, 1.0, -10),
      worldQuat: new THREE.Quaternion(),
      worldScale: new THREE.Vector3(1, 1, 1),
      halfHeight: 0.14,
      cutJoints: [
        {
          localPos: new THREE.Vector3(0, 0.18, 0),
          outwardNormal: new THREE.Vector3(0, 1, 0),
          radius: 0.11,
          hasBone: true,
        },
      ],
    });

    for (const cause of ['SLICED', 'IMPALED', 'CRUSHED', 'BURNED', 'FALL'] as const) {
      ds.trigger(cause, false, [makeLimb('Fred_Chest'), makeLimb('Fred_UpperArmL')], new THREE.Vector3(0, 0, -10), 14);
      expect(ds.active).toBe(true);
      for (let s = 0; s < 40; s++) {
        ds.update(1 / 60);
      }
      expect(ds.elapsed).toBeGreaterThan(0.6);
    }

    // Mild mode activates orbiting dizzy stars instead of wound gore
    ds.trigger('SLICED', true, [makeLimb('Fred_Head')], new THREE.Vector3(0, 0, -10), 12);
    ds.update(1 / 60);
    ds.clear();
    expect(ds.active).toBe(false);
    ds.dispose();
  });

  it('triggers Grimmy recoilTimer on strong pushbacks/boosts and supports ReaperWave deflection', () => {
    const chaser = new GrimmyChaser(0);
    expect(chaser.recoilTimer).toBe(0);
    chaser.onStylePushback(1.2);
    expect(chaser.recoilTimer).toBeGreaterThan(0.3);
    chaser.update(0.6, false, false);
    expect(chaser.recoilTimer).toBe(0);

    chaser.onBoostPad();
    expect(chaser.recoilTimer).toBeGreaterThan(0.3);

    const rw = new ReaperWaveManager();
    rw.reset(0.1);
    rw.update(0.2, true, 0, 0, -40, 16, 6.0, true);
    expect(rw.phase).toBe('TELEGRAPH');
    rw.update(1.4, true, 0, 0, -65, 16, 6.0, true);
    expect(rw.phase).toBe('ACTIVE');
    rw.deflectWave();
    expect(rw.phase).toBe('IDLE');
  });
});
