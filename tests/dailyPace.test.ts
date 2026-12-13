import { describe, expect, it } from 'vitest';
import { getDailyPace } from '../src/core/dailyPace';
import type { DailyChallengeScore } from '../src/core/dailyChallenge';

const current: DailyChallengeScore = { completed: false, distance: 0, coins: 0, stumbles: 0, maxCombo: 0 };
const best: DailyChallengeScore = { ...current, distance: 240.75, coins: 8, maxCombo: 3 };

describe('今日个人最佳追逐', () => {
  it('首次尝试指向终点，不伪造最佳标记', () => {
    const pace = getDailyPace(null, { ...current, distance: 12.4 }, 612.4);
    expect(pace.state).toBe('first');
    expect(pace.detail).toContain('600 m');
    expect(pace.markerRatio).toBeUndefined();
  });

  it('未完成纪录给出精确位置和向上取整的剩余米数', () => {
    const pace = getDailyPace(best, { ...current, distance: 200 }, 612.4);
    expect(pace.state).toBe('chasing');
    expect(pace.detail).toContain('41 m');
    expect(pace.markerRatio).toBeCloseTo(0.393125, 5);
  });

  it('整数显示相同仍按真实距离追逐，不提前庆祝', () => {
    expect(getDailyPace(best, { ...current, distance: 240.1 }, 612.4).state).toBe('chasing');
    const tied = getDailyPace(best, { ...current, distance: 240.75 }, 612.4);
    expect(tied.state).toBe('chasing');
    expect(tied.detail).toContain('追平');
    expect(getDailyPace(best, { ...current, distance: 240.751 }, 612.4).state).toBe('passed');
  });

  it('超越距离保持最佳标记，不将距离提示当成综合新纪录', () => {
    const pace = getDailyPace(best, { ...current, distance: 260 }, 612.4);
    expect(pace.state).toBe('passed');
    expect(pace.label).toContain('距离');
    expect(pace.markerRatio).toBeCloseTo(0.393125, 5);
    expect(pace.label).not.toContain('综合');
  });

  it('已通关基准改为收集、少绊倒与连击目标，不宣称途中新纪录', () => {
    const pace = getDailyPace({ ...best, completed: true, distance: 612.4, stumbles: 2 },
      { ...current, distance: 613, coins: 12, stumbles: 1, maxCombo: 4 }, 612.4);
    expect(pace.state).toBe('completed');
    expect(pace.markerRatio).toBeUndefined();
    expect(pace.detail).toContain('12/9');
    expect(pace.detail).toContain('绊倒 1');
    expect(pace.detail).toContain('连击 4');
    expect(pace.label).not.toContain('新纪录');
  });

  it('零米和超出终点的基准标记保持在进度条内', () => {
    expect(getDailyPace({ ...best, distance: 0 }, current, 612.4).markerRatio).toBe(0);
    expect(getDailyPace({ ...best, distance: 800 }, current, 612.4).markerRatio).toBe(1);
  });
});
