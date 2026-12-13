import { describe, expect, it } from 'vitest';
import { createDefaultSave, PHYSICS, POWERUP_META, TRACK_LANES } from '../src/core/constants';
import { FailurePracticeSession, captureFailureCheckpoint } from '../src/player/failurePractice';
import { ParkourPhysics } from '../src/player/parkourPhysics';
import { StyleComboTracker } from '../src/player/styleCombo';
import { ADVENTURE_LEVELS } from '../src/world/levelBlueprints';
import { TrackGenerator, isPowerupPlacementSafe } from '../src/world/trackGenerator';

const idle = { moveX: 0, jumpPressed: false, jumpHeld: false, slidePressed: false, slideHeld: false };
const ground = { hasFloor: true, hasLeftWall: false, hasRightWall: false };
const player = () => new ParkourPhysics(createDefaultSave().skills);

function advance(p: ParkourPhysics, seconds: number) {
  for (let frame = 0; frame < seconds * 120; frame++) p.step(PHYSICS.FIXED_DT, idle, ground);
}

describe('赛道拾取道具', () => {
  it('开局三个道具错位分布，保持原有金币引导线和安全起跑区', () => {
    const gen = new TrackGenerator({ mode: 'adventure', world: 'manor', stage: 1, seed: 2026 });
    const intro = gen.nextSegment();
    expect(intro.traps).toEqual([]);
    expect(intro.coins.map(c => c.zOffset)).toEqual([4, 8, 12, 16, 20]);
    expect(intro.powerups?.map(p => p.kind)).toEqual(['grip_boots', 'combo_heart', 'spring_coil']);
    expect(new Set(intro.powerups?.map(p => p.x))).toEqual(new Set(TRACK_LANES));
    expect(new Set(intro.powerups?.map(p => p.zOffset)).size).toBe(3);
  });

  it.each(['adventure', 'endless'] as const)('%s 全部 12 种道具在开局后仍能拾取，避开金币与危险位置', mode => {
    const kinds = new Set<string>();
    const levels = mode === 'adventure' ? ADVENTURE_LEVELS : ADVENTURE_LEVELS.filter(level => level.stage === 1);
    for (const { world, stage, seed } of levels) {
      const generator = new TrackGenerator({ mode, world, stage, seed });
      for (let index = 0; index < 120; index++) {
        const seg = generator.nextSegment();
        if (seg.isFinish) break;
        for (const pickup of seg.powerups ?? []) {
          if (index > 0) kinds.add(pickup.kind);
          expect(isPowerupPlacementSafe(seg, pickup)).toBe(true);
          expect(seg.coins.every(coin =>
            Math.hypot(coin.x - pickup.x, coin.y - pickup.y, coin.zOffset - pickup.zOffset) >= 1.2
          )).toBe(true);
        }
      }
    }
    expect(kinds.size).toBe(12);
    expect(kinds).toEqual(new Set(Object.keys(POWERUP_META)));
  });

  it('救援弹簧只增加当局次数，满 4 次后不叠加，坠坑时消耗一次', () => {
    const p = player();
    for (let i = 0; i < 6; i++) p.triggerPowerup('spring_coil');
    expect(p.springsRemaining).toBe(4);
    p.y = PHYSICS.PIT_DEATH_Y - 0.2;
    const result = p.step(PHYSICS.FIXED_DT, idle, { ...ground, hasFloor: false });
    expect(result.springRescued).toBe(true);
    expect(p.springsRemaining).toBe(3);
    expect(p.skills.safetySpring).toBe(0);
  });

  it('连击之心只保护连击，不冻结提示与快速连击奖励的计时', () => {
    const p = player();
    const combo = new StyleComboTracker();
    combo.registerTrick('near_miss');
    p.triggerPowerup('combo_heart');
    combo.update(7, p.comboHeartTimer > 0);
    combo.onStumble(p.comboHeartTimer > 0);
    expect(combo.comboCount).toBe(1);
    expect(combo.lastTrickTimer).toBe(0);
    expect(combo.registerTrick('slide_under').bonusSkullies).toBe(2);
    advance(p, 8.1);
    combo.onStumble(p.comboHeartTimer > 0);
    expect(combo.comboCount).toBe(0);
  });

  it('驱魂铃阻挡镰刀波，不提供陷阱免伤，重复拾取刷新持续时间', () => {
    const p = player();
    p.triggerPowerup('ward_bell');
    expect(p.deflectsReaperWave()).toBe(true);
    expect(p.isTrapPhasing()).toBe(false);
    expect(p.canStumble()).toBe(true);
    expect(p.invulnTimer).toBe(0);
    advance(p, 4);
    p.triggerPowerup('ward_bell');
    expect(p.wardBellTimer).toBe(6);
    advance(p, 6.1);
    expect(p.deflectsReaperWave()).toBe(false);
  });

  it('磐石战靴立即解除失衡，防绊期间仍须躲避致命陷阱', () => {
    const p = player();
    p.triggerStumble();
    expect(p.action).toBe('STUMBLE');
    p.triggerPowerup('grip_boots');
    expect(p.action).toBe('RUN');
    expect(p.stumbleLockTimer).toBe(0);
    advance(p, 4);
    p.triggerStumble();
    expect(p.stumbleTimer).toBe(0);
    expect(p.invulnTimer).toBe(0);
    expect(p.isTrapPhasing()).toBe(false);
    advance(p, 4.1);
    p.triggerStumble();
    expect(p.action).toBe('STUMBLE');
  });

  it('专项练习独立还原计时，复活不补发效果，重开不继承，不改写存档', () => {
    const save = createDefaultSave();
    const before = structuredClone(save);
    const p = new ParkourPhysics(save.skills);
    for (const kind of ['combo_heart', 'grip_boots', 'ward_bell', 'spring_coil'] as const) p.triggerPowerup(kind);
    const session = new FailurePracticeSession(captureFailureCheckpoint(p, [], 0, 0), 38);
    const attempt = session.createPlayer();
    advance(attempt, 2);
    attempt.reviveFromFatal();
    expect(attempt.wardBellTimer).toBeCloseTo(4);
    expect(attempt.gripBootsTimer).toBeCloseTo(6);
    expect(attempt.comboHeartTimer).toBeCloseTo(6);
    expect(session.createPlayer()).toMatchObject({
      wardBellTimer: 6, gripBootsTimer: 8, comboHeartTimer: 8, springsRemaining: 1,
    });
    expect(new ParkourPhysics(save.skills)).toMatchObject({
      wardBellTimer: 0, gripBootsTimer: 0, comboHeartTimer: 0, springsRemaining: 0,
    });
    expect(save).toEqual(before);
  });
});
