import { describe, expect, it } from 'vitest';
import { PHYSICS } from '../src/core/constants';
import type { TrackSegmentSpec } from '../src/core/types';
import { countAdventureCoins, getAdventureFinishDistance, getRatedCoins } from '../src/core/starRating';
import {
  TrackGenerator,
  estimateCourseSpeed,
  validateSegmentReachability,
  validateTrackLaneTransitions,
  type GeneratorOptions,
} from '../src/world/trackGenerator';

const WORLDS = ['manor', 'caves', 'stakes', 'trials'] as const;

function generateCourse(options: GeneratorOptions): TrackSegmentSpec[] {
  const generator = new TrackGenerator(options);
  const segments: TrackSegmentSpec[] = [];
  for (let i = 0; i < 420; i++) {
    const segment = generator.nextSegment();
    segments.push(segment);
    if (segment.isFinish) break;
  }
  return segments;
}

describe('每日有限路线', () => {
  it.each(WORLDS)('%s 第2关主题在600m开始终点段并保留开场和地标', (world) => {
    const segments = generateCourse({ mode: 'adventure', world, stage: 2, seed: 20261211, targetLengthMeters: 600 });
    expect(segments).toHaveLength(26);
    expect(segments[0]).toMatchObject({ index: 0, floor: 'solid', traps: [] });
    expect(segments[0].zStart).toBeCloseTo(0);
    expect(segments[0].coins).toHaveLength(5);
    expect(segments.slice(0, -1).every(segment => !segment.isFinish && segment.world === world)).toBe(true);
    expect(segments.at(-1)).toMatchObject({ index: 25, zStart: -600, floor: 'solid', isFinish: true, traps: [] });
    expect(segments.filter(segment => segment.setPieceTitle).length).toBeGreaterThanOrEqual(3);
    expect(getAdventureFinishDistance(600)).toBe(612.4);
  });

  it.each(WORLDS)('%s 相同种子重试复现全部陷阱、金币和道具，不影响普通开场', (world) => {
    const options = { mode: 'adventure' as const, world, stage: 2, seed: 89143, targetLengthMeters: 600 };
    const course = generateCourse(options);
    expect(generateCourse(options)).toEqual(course);
    const normal = new TrackGenerator({ mode: 'adventure', world, stage: 2, seed: 89143 });
    expect(Array.from({ length: 12 }, () => normal.nextSegment())).toEqual(course.slice(0, 12));
    expect(generateCourse({ ...options, seed: 89144 })).not.toEqual(course);
  });

  it.each(WORLDS)('%s 的完整币数包含终点前四枚，胜利线之后不计入', (world) => {
    for (const seed of [101, 20261211, 0x7fffffff]) {
      const options = { mode: 'adventure' as const, world, stage: 2, seed, targetLengthMeters: 600 };
      const segments = generateCourse(options);
      const expected = segments.flatMap(segment =>
        segment.coins.filter(coin => -segment.zStart + coin.zOffset <= 612.4),
      ).length;
      const generator = new TrackGenerator(options);
      let calls = 0;
      const total = countAdventureCoins(() => { calls++; return generator.nextSegment(); }, 600);
      expect(total, `${world}/${seed}`).toBe(expected);
      expect(total).toBeGreaterThan(4);
      expect(calls).toBe(26);
      expect(getRatedCoins(segments.at(-1)!, 612.4).map(coin => coin.zOffset)).toEqual([3, 6, 9, 12]);
      const streamed = new TrackGenerator(options);
      for (let i = 0; i < 26; i++) streamed.nextSegment();
      expect(getRatedCoins(streamed.nextSegment(), 612.4)).toEqual([]);
    }
  });

  it.each([
    ['manor', 576], ['caves', 600], ['stakes', 648], ['trials', 600],
  ] as const)('%s 未传覆盖时保持普通第2关原有终点 %im', (world, finishStart) => {
    expect(generateCourse({ mode: 'adventure', world, stage: 2, seed: 123 }).at(-1)?.zStart).toBe(-finishStart);
  });

  it.each([
    [24, -24], [24.9, -24], [48, -48], [48.9, -48], [600.9, -600], [10000, -10008],
  ])('合法长度 %s 向下取整并使用24m分段边界 %s', (targetLengthMeters, expectedFinish) => {
    const course = generateCourse({ mode: 'adventure', world: 'manor', stage: 2, seed: 123, targetLengthMeters });
    expect(course.at(-1)).toMatchObject({ zStart: expectedFinish, isFinish: true });
  });

  it.each([NaN, Infinity, -Infinity, 0, -600, 23.9, 10000.1])('忽略非法覆盖 %s 并保留普通终点', (targetLengthMeters) => {
    const course = generateCourse({ mode: 'adventure', world: 'manor', stage: 2, seed: 123, targetLengthMeters });
    expect(course.at(-1)).toMatchObject({ zStart: -576, isFinish: true });
  });

  it.each(WORLDS)('%s 无尽忽略有限长度覆盖且持续生成相同路线', (world) => {
    const options = { mode: 'endless' as const, world, stage: 2, seed: 7421 };
    const normal = new TrackGenerator(options);
    const overridden = new TrackGenerator({ ...options, targetLengthMeters: 600 });
    for (let i = 0; i < 80; i++) {
      const segment = overridden.nextSegment();
      expect(segment).toEqual(normal.nextSegment());
      expect(segment.isFinish).not.toBe(true);
    }
  });

  it.each(WORLDS)('%s 的每日路线在多种种子下保留几何和带加速的相邻通行路径', (world) => {
    for (const seed of [1, 101, 7421, 89143, 20261211, 0x7fffffff, 0xffffffff]) {
      const course = generateCourse({ mode: 'adventure', world, stage: 2, seed, targetLengthMeters: 600 });
      let previous: TrackSegmentSpec | undefined;
      for (const segment of course) {
        const speed = estimateCourseSpeed('adventure', world, 2, -segment.zStart + segment.length) * PHYSICS.BOOST_MULTIPLIER;
        expect(validateSegmentReachability(segment, speed), `${world}/${seed}/${segment.index}`).toBe(true);
        if (previous) {
          expect(validateTrackLaneTransitions([previous, segment], speed), `${world}/${seed}/${segment.index} seam`).toBe(true);
        }
        previous = segment;
      }
    }
  });
});
