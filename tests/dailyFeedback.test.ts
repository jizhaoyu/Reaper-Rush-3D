import { describe, expect, it } from 'vitest';
import { createDefaultSave } from '../src/core/constants';
import {
  compareDailyScores,
  getDailyChallenge,
  recordDailyChallengeResult,
  type DailyChallengeScore,
} from '../src/core/dailyChallenge';
import { getDailyEntryStatus, getDailyResultFeedback } from '../src/core/dailyFeedback';

const descriptor = getDailyChallenge(new Date('2026-12-11T04:00:00Z'));
const failed: DailyChallengeScore = { completed: false, distance: 200, coins: 12, stumbles: 2, maxCombo: 4 };
const clear: DailyChallengeScore = { ...failed, completed: true, distance: 612.4 };

function settle(score: DailyChallengeScore, previous?: DailyChallengeScore) {
  const save = createDefaultSave();
  if (previous) recordDailyChallengeResult(save, descriptor, previous);
  return recordDailyChallengeResult(save, descriptor, score);
}

function history(best: DailyChallengeScore, rewarded = false) {
  return {
    records: { [descriptor.dateKey]: { descriptor, best, attempts: 2 } },
    rewardedDates: rewarded ? [descriptor.dateKey] : [],
  };
}

describe('daily challenge entry status', () => {
  it.each([undefined, null, [], 'invalid', { records: { [descriptor.dateKey]: { best: failed } } }])(
    'offers the first-clear reward when history is absent or malformed (%#)', raw => {
      expect(getDailyEntryStatus(descriptor, raw)).toEqual({
        title: '每日挑战 · 惊悚古堡', detail: '统一技能 · 首通 +100', state: 'fresh',
      });
    },
  );

  it.each([
    ['2026-12-12', '危险洞窟'], ['2026-12-13', '高空尖塔'], ['2026-12-14', '秘境试炼'],
  ])('uses the descriptor world in its entry title on %s', (date, world) => {
    const day = getDailyChallenge(new Date(`${date}T04:00:00Z`));
    expect(getDailyEntryStatus(day, undefined).title).toBe(`每日挑战 · ${world}`);
  });

  it('shows the sanitized failed distance without modifying the stored history', () => {
    const raw = history({ ...failed, distance: 123.4 });
    const before = structuredClone(raw);
    expect(getDailyEntryStatus(descriptor, raw)).toMatchObject({
      detail: '最佳 123.4 m · 继续挑战', state: 'attempted',
    });
    expect(raw).toEqual(before);
    expect(getDailyEntryStatus(descriptor, history({ ...failed, distance: Number.NaN })).detail).toContain('0.0 m');
  });

  it('distinguishes a completed score from a recorded reward claim', () => {
    expect(getDailyEntryStatus(descriptor, history(clear))).toMatchObject({
      detail: '已完成 · 首通 +100', state: 'completed',
    });
    const claimed = getDailyEntryStatus(descriptor, history(clear, true));
    expect(claimed.state).toBe('claimed');
    expect(claimed.detail).toContain('奖励已领取');
    expect(claimed.detail).toContain('再创最佳');
    expect(claimed.detail).not.toContain('+100');
  });

  it('preserves claimed status when compact storage has dropped the score', () => {
    expect(getDailyEntryStatus(descriptor, { records: {}, rewardedDates: [descriptor.dateKey] })).toMatchObject({
      state: 'claimed', detail: '奖励已领取 · 再创最佳',
    });
    expect(getDailyEntryStatus(descriptor, { records: {}, rewardedDates: ['2026-12-10'] }).state).toBe('fresh');
  });
});

describe('daily challenge result feedback', () => {
  it('gives a first failed attempt a concrete finish target', () => {
    const feedback = getDailyResultFeedback(settle(failed));
    expect(feedback.tone).toBe('first');
    expect(feedback.title).toContain('首次');
    expect(feedback.detail).toContain('412.4 m');
    expect(feedback.detail).toContain('终点');
  });

  it('gives a first completed attempt a collection target rather than more distance', () => {
    const feedback = getDailyResultFeedback(settle(clear));
    expect(feedback.tone).toBe('first');
    expect(feedback.detail).toContain('收集');
    expect(feedback.detail).not.toContain('还差');
  });

  it.each([
    [200.04, 'better', '多跑不到 0.1 m'],
    [199.96, 'behind', '少跑不到 0.1 m'],
  ] as const)('keeps a nonzero distance difference visible at %s m', (distance, tone, text) => {
    const result = settle({ ...failed, distance }, failed);
    const feedback = getDailyResultFeedback(result);
    expect(feedback.tone).toBe(tone);
    expect(feedback.detail).toContain(text);
    expect(feedback.detail).not.toContain('跑 0.0 m');
    expect(result.isNewBest).toBe(tone === 'better');
  });

  it.each([
    [undefined, 612.36], [clear, 612.36], [undefined, 612.4], [clear, 612.4],
  ] as const)('keeps a failed finish gap visible below the display precision (%#)', (previous, distance) => {
    const feedback = getDailyResultFeedback(settle({ ...failed, distance }, previous));
    expect(feedback.tone).toBe(previous ? 'behind' : 'first');
    expect(feedback.detail).toContain('还差不到 0.1 m');
    expect(feedback.detail).not.toContain('还差 0.0 m');
  });

  it.each([
    [0.1, 0, '多跑 0.1 m'],
    [0, 0.1, '少跑 0.1 m'],
    [200.1, 200, '多跑 0.1 m'],
    [200.2, 200, '多跑 0.2 m'],
  ])('retains numeric formatting for distance differences of at least 0.1 m (%#)', (distance, previousDistance, text) => {
    const feedback = getDailyResultFeedback(settle({ ...failed, distance }, { ...failed, distance: previousDistance }));
    expect(feedback.detail).toContain(text);
    expect(feedback.detail).not.toContain('不到');
  });

  it.each([
    [failed, { ...clear, coins: 0, stumbles: 50, maxCombo: 0 }, 'better', 'completed', /完成/],
    [clear, { ...failed, distance: 612.4, coins: 100, stumbles: 0, maxCombo: 50 }, 'behind', 'completed', /终点/],
    [failed, { ...failed, distance: 220, coins: 0, stumbles: 50 }, 'better', 'distance', /20\.0 m/],
    [failed, { ...failed, distance: 190, coins: 100, stumbles: 0 }, 'behind', 'distance', /10\.0 m/],
    [clear, { ...clear, distance: 600, coins: 15, stumbles: 50 }, 'better', 'coins', /多收集 3 枚/],
    [clear, { ...clear, coins: 10, stumbles: 0, maxCombo: 50 }, 'behind', 'coins', /少收集 2 枚/],
    [clear, { ...clear, stumbles: 1, maxCombo: 0 }, 'better', 'stumbles', /少绊倒 1 次/],
    [clear, { ...clear, stumbles: 3, maxCombo: 50 }, 'behind', 'stumbles', /多绊倒 1 次/],
    [clear, { ...clear, maxCombo: 7 }, 'better', 'maxCombo', /多 3 次/],
    [clear, { ...clear, maxCombo: 2 }, 'behind', 'maxCombo', /少 2 次/],
  ] as const)('explains the first decisive metric rather than lower-priority gains (%#)',
    (previous, score, tone, metric, detail) => {
      const settlement = settle(score, previous);
      const feedback = getDailyResultFeedback(settlement);
      expect(feedback.tone).toBe(tone);
      expect(feedback.detail).toMatch(detail);
      expect(compareDailyScores(score, previous).metric).toBe(metric);
      expect(settlement.isNewBest).toBe(tone === 'better');
    },
  );

  it.each([failed, clear])('reports tied ranked fields as equal, without claiming a new record (%#)', previous => {
    const score = previous.completed ? { ...previous, distance: 600 } : { ...previous };
    const feedback = getDailyResultFeedback(settle(score, previous));
    expect(feedback.tone).toBe('equal');
    expect(feedback.title).toContain('持平');
    expect(feedback.detail).toContain('收集');
    expect(compareDailyScores(score, previous)).toEqual({ comparison: 0, metric: null, delta: 0 });
  });

  it('reports positive improvement for fewer stumbles and signed distance differences', () => {
    expect(compareDailyScores({ ...clear, stumbles: 1 }, clear)).toEqual({ comparison: 1, metric: 'stumbles', delta: 1 });
    expect(compareDailyScores({ ...failed, distance: 190 }, failed)).toEqual({ comparison: -1, metric: 'distance', delta: -10 });
  });
});
