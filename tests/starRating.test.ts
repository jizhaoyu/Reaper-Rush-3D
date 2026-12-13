import { describe, expect, it } from 'vitest';
import { RunningFredGame } from '../src/game/RunningFredGame';
import { TrackGenerator } from '../src/world/trackGenerator';
import type { TrackSegmentSpec } from '../src/core/types';
import { ADVENTURE_LEVELS } from '../src/world/levelBlueprints';
import {
  calculateStarRating,
  countAdventureCoins,
  getAdventureFinishDistance,
  getCoinCollectionRatio,
} from '../src/core/starRating';

describe('冒险冲星公平性', () => {
  it('不会把通关触发线之后的金币挂载进可收集赛道', () => {
    const mounted: TrackSegmentSpec[] = [];
    // Replace only the WebGL boundary: the real game mounting path and seeded course stay intact.
    const game = Object.assign(Object.create(RunningFredGame.prototype), {
      mode: 'adventure', practice: null, targetDistance: 492.4,
      generator: new TrackGenerator({ mode: 'adventure', world: 'manor', stage: 1, seed: 101 }),
      totalCoinsSpawnedInRun: 0,
      trackRenderer: { activeSegments: [], mountSegment: (segment: TrackSegmentSpec) => mounted.push(segment) },
      enableArchitecturalShadowCasters: () => {},
    }) as { spawnNextSegment(): void };
    for (let i = 0; i < 32; i++) game.spawnNextSegment();

    const unreachable = mounted.flatMap(segment => segment.coins.filter(coin => -segment.zStart + coin.zOffset > 492.4));
    expect(unreachable).toHaveLength(0);
    expect(mounted.find(segment => segment.isFinish)?.coins.map(coin => coin.zOffset)).toEqual([3, 6, 9, 12]);
    expect(mounted.filter(segment => -segment.zStart > 492.4).every(segment => segment.coins.length === 0)).toBe(true);
  });

  it('全关卡的完整金币数等于终点线前的实际布局，预计算只走有限路段', () => {
    for (const level of ADVENTURE_LEVELS) {
      for (const seed of [101, 89143]) {
        const options = { mode: 'adventure' as const, world: level.world, stage: level.stage, seed };
        const expectedGenerator = new TrackGenerator(options);
        let expected = 0;
        let finish: TrackSegmentSpec | undefined;
        const segmentBound = Math.ceil(level.lengthMeters / 24) + 1;
        for (let i = 0; i < segmentBound; i++) {
          const segment = expectedGenerator.nextSegment();
          if (segment.isFinish) {
            finish = segment;
            const triggerOffset = segment.length * 0.55 - 0.8;
            expected += segment.coins.filter(coin => coin.zOffset <= triggerOffset).length;
            break;
          }
          expected += segment.coins.length;
        }
        expect(finish, level.id).toBeDefined();
        expect(getAdventureFinishDistance(level.lengthMeters)).toBeCloseTo(-finish!.zStart + finish!.length * 0.55 - 0.8);
        const generator = new TrackGenerator(options);
        let calls = 0;
        const total = countAdventureCoins(() => { calls++; return generator.nextSegment(); }, level.lengthMeters);
        expect(total, `${level.id}/${seed}`).toBe(expected);
        expect(total).toBeGreaterThan(0);
        expect(calls).toBe(segmentBound);
      }
    }
  });

  it('预加载和续铺不改变冒险全程分母，无尽仍正常挂载金币', () => {
    for (const mode of ['adventure', 'endless'] as const) {
      const options = { mode, world: 'manor' as const, stage: 1, seed: 101 };
      const ratingGenerator = new TrackGenerator(options);
      const total = mode === 'adventure' ? countAdventureCoins(() => ratingGenerator.nextSegment(), 480) : 0;
      const mounted: TrackSegmentSpec[] = [];
      const game = Object.assign(Object.create(RunningFredGame.prototype), {
        mode, practice: null, targetDistance: mode === 'adventure' ? 492.4 : 0,
        generator: new TrackGenerator(options), totalCoinsSpawnedInRun: total,
        trackRenderer: { activeSegments: [], mountSegment: (segment: TrackSegmentSpec) => mounted.push(segment) },
        enableArchitecturalShadowCasters: () => {},
      }) as { spawnNextSegment(): void; totalCoinsSpawnedInRun: number };
      for (let i = 0; i < 32; i++) game.spawnNextSegment();
      expect(game.totalCoinsSpawnedInRun).toBe(mounted.reduce((sum, segment) => sum + segment.coins.length, 0));
      if (mode === 'adventure') expect(game.totalCoinsSpawnedInRun).toBe(total);
      else expect(mounted.at(-1)!.coins.length).toBeGreaterThan(0);
    }
  });

  it.each([
    [349, 1, 1], [349, 0, 2], [350, 1, 2], [350, 0, 3],
    [619, 1, 2], [619, 0, 3], [620, 1, 3], [620, 0, 3],
  ])('收集 %i/1000、绊倒 %i 次时保留原规则：%i 星', (collected, stumbles, expected) => {
    expect(calculateStarRating(collected, 1000, stumbles)).toBe(expected);
  });

  it('无金币布局和额外收集不会产生无效百分比或超出三星', () => {
    expect(getCoinCollectionRatio(0, 0)).toBe(1);
    expect(getCoinCollectionRatio(120, 100)).toBe(1);
    expect(calculateStarRating(0, 0, 0)).toBe(3);
    expect(calculateStarRating(120, 100, 0)).toBe(3);
    expect(getAdventureFinishDistance(480)).toBe(492.4);
    expect(getAdventureFinishDistance(560)).toBe(588.4);
  });
});
