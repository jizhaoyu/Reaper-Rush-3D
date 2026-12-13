import { describe, expect, it } from 'vitest';
import { RunRoute } from '../src/core/runRoute';
import { TrackGenerator } from '../src/world/trackGenerator';

describe('原路线重试', () => {
  it('重试可重新生成相同路线，主动换路线使用新种子', () => {
    const route = new RunRoute(() => 0.25);
    const seed = route.begin('adventure', 'manor', 1);
    const first = new TrackGenerator({ mode: 'adventure', world: 'manor', stage: 1, seed });
    const layout = Array.from({ length: 12 }, () => first.nextSegment());
    const retrySeed = route.begin('adventure', 'manor', 1, true);
    const retry = new TrackGenerator({ mode: 'adventure', world: 'manor', stage: 1, seed: retrySeed });
    expect(Array.from({ length: 12 }, () => retry.nextSegment())).toEqual(layout);
    expect(route.begin('adventure', 'manor', 1)).not.toBe(seed);
  });

  it('进入另一关不会错误复用上一关的路线，未开局重试也有有效种子', () => {
    const route = new RunRoute(() => 0);
    const seed = route.begin('adventure', 'manor', 1, true);
    expect(seed).toBeGreaterThan(0);
    expect(route.begin('adventure', 'manor', 2, true)).not.toBe(seed);
  });

  it('无尽新开随机，显式原路线重试仍可复现', () => {
    let n = 0.2;
    const route = new RunRoute(() => n += 0.1);
    const seed = route.begin('endless', 'caves', 1);
    expect(route.begin('endless', 'caves', 1, true)).toBe(seed);
    expect(route.begin('endless', 'caves', 1)).not.toBe(seed);
  });
});
