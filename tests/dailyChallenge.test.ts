import { describe, expect, it, vi } from 'vitest';
import { createDefaultSave } from '../src/core/constants';
import {
  DAILY_SKILLS,
  createSeededRandom,
  getDailyChallenge,
  recordDailyChallengeResult,
  sanitizeDailyChallenges,
  type DailyChallengeScore,
} from '../src/core/dailyChallenge';

const day = (dateKey = '2026-12-11') => getDailyChallenge(new Date(`${dateKey}T04:00:00Z`));
const clear: DailyChallengeScore = { completed: true, distance: 612.4, coins: 50, stumbles: 2, maxCombo: 4 };

describe('daily challenge rules', () => {
  it.each([
    ['2026-12-10T15:59:59.999Z', '2026-12-10', 'trials'],
    ['2026-12-10T16:00:00.000Z', '2026-12-11', 'manor'],
    ['2026-12-11T15:59:59.999Z', '2026-12-11', 'manor'],
    ['2026-12-11T16:00:00.000Z', '2026-12-12', 'caves'],
    ['2026-12-12T16:00:00.000Z', '2026-12-13', 'stakes'],
    ['2026-12-13T16:00:00.000Z', '2026-12-14', 'trials'],
    ['2026-12-14T16:00:00.000Z', '2026-12-15', 'manor'],
  ])('rotates at Shanghai midnight for %s', (instant, dateKey, world) => {
    expect(getDailyChallenge(new Date(instant))).toMatchObject({ dateKey, world, rulesVersion: 1, stage: 2 });
  });

  it('uses the current instant by default and fixes the challenge finish and baseline skills', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-11T16:00:00Z'));
      expect(getDailyChallenge()).toEqual(day('2026-12-12'));
    } finally {
      vi.useRealTimers();
    }
    expect(day().lengthMeters).toBe(600);
    expect(day().finishDistance).toBeCloseTo(612.4, 9);
    expect(DAILY_SKILLS).toEqual({ doubleJump: 1, shield: 0, safetySpring: 0, magnet: 0, fastRecovery: 0 });
  });

  it('keeps each date reproducible with independent nonzero route and attack seeds', () => {
    const first = day();
    const later = getDailyChallenge(new Date('2026-12-11T15:50:00Z'));
    expect(later).toEqual(first);
    for (const seed of [first.seed, first.attackSeed]) {
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThan(0);
      expect(seed).toBeLessThanOrEqual(0xffffffff);
    }
    expect(first.attackSeed).not.toBe(first.seed);
    expect(day('2026-12-12').seed).not.toBe(first.seed);
    const routeA = createSeededRandom(first.seed);
    const routeB = createSeededRandom(first.seed);
    const attack = createSeededRandom(first.attackSeed);
    const sequence = Array.from({ length: 1000 }, () => routeA());
    expect(sequence).toEqual(Array.from({ length: 1000 }, () => routeB()));
    expect(sequence).not.toEqual(Array.from({ length: 1000 }, () => attack()));
    expect(sequence.every(value => value >= 0 && value < 1)).toBe(true);
    expect(new Set(sequence).size).toBeGreaterThan(990);
  });

  it('normalizes invalid random seeds without returning NaN or a constant zero stream', () => {
    for (const seed of [0, Number.NaN, Number.POSITIVE_INFINITY, -1]) {
      const random = createSeededRandom(seed);
      const sequence = Array.from({ length: 20 }, () => random());
      expect(sequence.every(value => Number.isFinite(value) && value >= 0 && value < 1)).toBe(true);
      expect(new Set(sequence).size).toBeGreaterThan(1);
    }
  });
});

describe('daily challenge settlement', () => {
  it('credits only the first completed attempt and keeps every ordinary progress field unchanged', () => {
    const save = createDefaultSave();
    save.skills.magnet = 3;
    save.lastPlayed = { mode: 'endless', world: 'stakes', stage: 1 };
    const { dailyChallenges: _daily, skullies: _wallet, ...before } = structuredClone(save);
    const failed = recordDailyChallengeResult(save, day(), { ...clear, completed: false, distance: 400 });
    expect(failed.firstClearReward).toBe(0);
    expect(failed.walletCredit).toBe(0);
    expect(save.skullies).toBe(80);
    const first = recordDailyChallengeResult(save, day(), clear);
    expect(first.firstClearReward).toBe(100);
    expect(first.walletCredit).toBe(100);
    expect(first.isNewBest).toBe(true);
    expect(first.previousBest?.completed).toBe(false);
    expect(save.skullies).toBe(180);
    const repeated = recordDailyChallengeResult(save, day(), { ...clear, coins: 80 });
    expect(repeated.firstClearReward).toBe(0);
    expect(repeated.walletCredit).toBe(0);
    expect(save.skullies).toBe(180);
    expect(save.dailyChallenges?.records['2026-12-11'].attempts).toBe(3);
    expect(save.dailyChallenges?.rewardedDates).toEqual(['2026-12-11']);
    const { dailyChallenges: _nextDaily, skullies: _nextWallet, ...after } = save;
    expect(after).toEqual(before);
  });

  it.each([
    [9999949, 50],
    [9999999, 0],
  ])('reports the real wallet credit when the wallet starts at %s', (wallet, expectedCredit) => {
    const save = createDefaultSave();
    save.skullies = wallet;
    const settlement = recordDailyChallengeResult(save, day(), clear);
    expect(settlement.firstClearReward).toBe(100);
    expect(settlement.walletCredit).toBe(expectedCredit);
    expect(save.skullies).toBe(9999999);
    expect(recordDailyChallengeResult(save, day(), clear).firstClearReward).toBe(0);
  });

  it.each([
    [{ ...clear, completed: false, distance: 612.4, coins: 500 }, clear, true],
    [{ ...clear, completed: false, distance: 300 }, { ...clear, completed: false, distance: 301, coins: 0 }, true],
    [clear, { ...clear, distance: 611, coins: 51, stumbles: 100 }, true],
    [clear, { ...clear, stumbles: 1, maxCombo: 0 }, true],
    [clear, { ...clear, maxCombo: 5 }, true],
    [clear, { ...clear }, false],
    [clear, { ...clear, completed: false, coins: 1000, stumbles: 0 }, false],
    [clear, { ...clear, coins: 49, stumbles: 0, maxCombo: 100 }, false],
    [clear, { ...clear, stumbles: 3, maxCombo: 100 }, false],
    [clear, { ...clear, distance: 600 }, false],
  ])('compares a new score by the frozen priority order (%#)', (previous, score, improves) => {
    const save = createDefaultSave();
    recordDailyChallengeResult(save, day(), previous);
    const result = recordDailyChallengeResult(save, day(), score);
    expect(result.isNewBest).toBe(improves);
    expect(result.previousBest).toEqual(previous);
    expect(result.best).toEqual(improves ? score : previous);
  });

  it('settles a frozen descriptor against its original date after Shanghai midnight', () => {
    const save = createDefaultSave();
    const frozen = getDailyChallenge(new Date('2026-12-11T15:59:59Z'));
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-11T16:01:00Z'));
      const settlement = recordDailyChallengeResult(save, frozen, clear);
      expect(settlement.descriptor.dateKey).toBe('2026-12-11');
      expect(Object.keys(save.dailyChallenges!.records)).toEqual(['2026-12-11']);
      expect(save.dailyChallenges!.rewardedDates).toEqual(['2026-12-11']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('retains the latest 30 dates while keeping reward claims for evicted dates', () => {
    const save = createDefaultSave();
    for (let date = 1; date <= 31; date++) {
      recordDailyChallengeResult(save, day(`2026-12-${String(date).padStart(2, '0')}`), clear);
    }
    expect(Object.keys(save.dailyChallenges!.records)).toHaveLength(30);
    expect(save.dailyChallenges!.records['2026-12-01']).toBeUndefined();
    expect(save.dailyChallenges!.rewardedDates).toHaveLength(31);
    expect(recordDailyChallengeResult(save, day('2026-12-01'), clear).firstClearReward).toBe(0);
    expect(save.skullies).toBe(3180);
    expect(save.dailyChallenges!.records['2026-12-01']).toBeUndefined();
  });

  it('separates stored scores and descriptors from input and settlement objects', () => {
    const save = createDefaultSave();
    const descriptor = day();
    const score = { ...clear };
    const settlement = recordDailyChallengeResult(save, descriptor, score);
    descriptor.dateKey = '2026-12-12';
    score.coins = 900;
    settlement.best.coins = 901;
    settlement.score.coins = 902;
    settlement.descriptor.dateKey = '2026-12-13';
    expect(save.dailyChallenges!.records['2026-12-11'].descriptor.dateKey).toBe('2026-12-11');
    expect(save.dailyChallenges!.records['2026-12-11'].best.coins).toBe(50);
  });
});

describe('daily challenge save sanitization', () => {
  it('starts empty for legacy and malformed daily saves', () => {
    for (const raw of [undefined, null, [], 'bad', 1]) {
      expect(sanitizeDailyChallenges(raw)).toEqual({ records: {}, rewardedDates: [] });
    }
  });

  it('rejects impossible dates, invalid descriptors and malformed record containers', () => {
    const validRecord = { descriptor: day(), best: clear, attempts: 2 };
    const result = sanitizeDailyChallenges({
      records: {
        '2026-12-11': validRecord,
        '2026-02-30': { ...validRecord, descriptor: { ...day(), dateKey: '2026-02-30' } },
        '2026-12-12': { ...validRecord, descriptor: day() },
        '2026-12-13': { ...validRecord, descriptor: { ...day('2026-12-13'), rulesVersion: 9 } },
        '2026-12-14': { ...validRecord, descriptor: { ...day('2026-12-14'), seed: Number.NaN } },
        '2026-12-15': { ...validRecord, descriptor: { ...day('2026-12-15'), world: 'unknown' } },
        '2026-12-16': { descriptor: day('2026-12-16') },
        bad: validRecord,
      },
      rewardedDates: ['2026-12-11', '2026-12-11', '2026-02-30', '2024-02-29', '2025-02-29', 3, '__proto__'],
    });
    expect(Object.keys(result.records)).toEqual(['2026-12-11']);
    expect(result.records['2026-12-11']).toEqual(validRecord);
    expect(result.rewardedDates).toEqual(['2024-02-29', '2026-12-11']);
  });

  it('bounds all numeric score fields and attempts without trusting truthy completion values', () => {
    const result = sanitizeDailyChallenges({ records: {
      '2026-12-11': {
        descriptor: day(),
        best: { completed: 'true', distance: Number.POSITIVE_INFINITY, coins: -3, stumbles: Number.NaN, maxCombo: 1e20 },
        attempts: 1e20,
      },
      '2026-12-12': {
        descriptor: day('2026-12-12'),
        best: { completed: false, distance: 1e20, coins: 1e20, stumbles: 1e20, maxCombo: 2.9 },
        attempts: -5,
      },
    } });
    expect(result.records['2026-12-11']).toMatchObject({
      best: { completed: false, distance: 0, coins: 0, stumbles: 0, maxCombo: 999999 }, attempts: 999999999,
    });
    expect(result.records['2026-12-12']).toMatchObject({
      best: { distance: 612.4, coins: 999999, stumbles: 999999, maxCombo: 2 }, attempts: 1,
    });
  });
});
