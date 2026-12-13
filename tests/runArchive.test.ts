import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultSave, SAVE_STORAGE_KEY } from '../src/core/constants';
import { loadSaveData, persistSaveData, recordRunResult, type StorageLike } from '../src/core/storage';
import type { RunSummary } from '../src/core/types';

const FINISHED_AT = Date.UTC(2026, 11, 11, 6);

function makeSummary(patch: Partial<RunSummary> = {}): RunSummary {
  return {
    mode: 'adventure', world: 'manor', stage: 1, victory: false,
    deathCause: 'FALL', deathByReaper: false, distance: 120,
    skulliesCollected: 40, bonusSkullies: 0, starsEarned: 0,
    isNewBest: false, silverCoinsHit: 12, goldCoinsHit: 2,
    maxCombo: 3, nearMissCount: 1, ...patch,
  };
}

function makeStorage(initial: unknown = {}): StorageLike {
  const entries = new Map<string, string>([[SAVE_STORAGE_KEY, JSON.stringify(initial)]]);
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => { entries.set(key, value); },
    removeItem: (key) => { entries.delete(key); },
  };
}

afterEach(() => vi.useRealTimers());

describe('Persistent run archive', () => {
  it('starts fresh and migrates old progress without inventing lifetime totals', () => {
    const fresh = createDefaultSave();
    const migrated = loadSaveData(makeStorage({
      skullies: 230, adventureStars: { 'manor-1': 3 },
      bestEndlessDistance: { manor: 2300 },
    }));

    expect(fresh.runArchive).toEqual({
      totalRuns: 0, totalDistance: 0, totalCoins: 0, totalClears: 0,
      totalNearMisses: 0, bestCombo: 0, bestEndlessDistance: 0,
      unlockedAchievements: [], recentRuns: [],
    });
    expect(migrated.runArchive).toEqual(fresh.runArchive);
    expect(migrated.skullies).toBe(230);
    expect(migrated.adventureStars['manor-1']).toBe(3);
    expect(migrated.bestEndlessDistance.manor).toBe(2300);
    fresh.runArchive!.recentRuns.push({
      mode: 'endless', world: 'manor', stage: 1, victory: false,
      distance: 1, earnedSkullies: 0, maxCombo: 0, nearMissCount: 0,
      starsEarned: 0, finishedAt: FINISHED_AT,
    });
    expect(createDefaultSave().runArchive!.recentRuns).toEqual([]);
  });

  it('records failed runs, counts actual coins, and keeps endless best separate', () => {
    vi.useFakeTimers();
    vi.setSystemTime(FINISHED_AT);
    const save = createDefaultSave();
    const result = recordRunResult(save, makeSummary());

    expect(save.runArchive).toMatchObject({
      totalRuns: 1, totalDistance: 120, totalCoins: 14, totalClears: 0,
      totalNearMisses: 1, bestCombo: 3, bestEndlessDistance: 0,
    });
    expect(result.achievementBonus).toBe(0);
    expect(result.walletCredit).toBe(40);
    expect(result.newAchievements).toEqual([]);
    expect(save.runArchive!.recentRuns).toEqual([{
      mode: 'adventure', world: 'manor', stage: 1, victory: false,
      distance: 120, earnedSkullies: 40, maxCombo: 3, nearMissCount: 1,
      starsEarned: 0, finishedAt: FINISHED_AT,
    }]);

    recordRunResult(save, makeSummary({ mode: 'endless', distance: 300, maxCombo: 2 }));
    expect(save.runArchive!.bestEndlessDistance).toBe(300);
    expect(save.runArchive!.bestCombo).toBe(3);
  });

  it('unlocks each threshold once and credits all rewards in the same settlement', () => {
    const save = createDefaultSave();
    const before = save.skullies;
    const first = recordRunResult(save, makeSummary({
      victory: true, deathCause: null, distance: 1000, maxCombo: 8,
      silverCoinsHit: 240, goldCoinsHit: 10, nearMissCount: 15,
      skulliesCollected: 290, bonusSkullies: 80, starsEarned: 3,
    }));

    expect(first.newAchievements).toEqual([
      'first_clear', 'distance_1000', 'coins_250', 'combo_8', 'near_miss_15',
    ]);
    expect(first.achievementBonus).toBe(520);
    expect(first.walletCredit).toBe(890);
    expect(save.skullies).toBe(before + 290 + 80 + 520);
    expect(save.runArchive!.recentRuns[0].earnedSkullies).toBe(890);
    expect(first.bonusSkullies).toBe(80);

    const second = recordRunResult(save, makeSummary({
      mode: 'endless', distance: 500, skulliesCollected: 0,
      silverCoinsHit: 0, goldCoinsHit: 0, nearMissCount: 0,
    }));
    expect(second.newAchievements).toEqual(['endless_500']);
    expect(second.achievementBonus).toBe(100);
    const third = recordRunResult(save, makeSummary({
      mode: 'endless', distance: 1000, skulliesCollected: 0,
    }));
    expect(third.achievementBonus).toBe(0);
    expect(third.newAchievements).toEqual([]);
  });

  it('does not unlock thresholds early and does not treat bonus currency as collected coins', () => {
    const save = createDefaultSave();
    const result = recordRunResult(save, makeSummary({
      mode: 'endless', distance: 499, maxCombo: 7, nearMissCount: 14,
      silverCoinsHit: 239, goldCoinsHit: 10, skulliesCollected: 2000,
    }));
    expect(result.newAchievements).toEqual([]);
    expect(save.runArchive!.totalCoins).toBe(249);
    expect(save.runArchive!.bestEndlessDistance).toBe(499);
  });

  it('persists history and claimed rewards so reloading cannot claim an achievement again', () => {
    const save = createDefaultSave();
    recordRunResult(save, makeSummary({ victory: true, deathCause: null }));
    const storage = makeStorage();
    expect(persistSaveData(save, storage)).toBe(true);
    const loaded = loadSaveData(storage);
    const walletBefore = loaded.skullies;
    const repeat = recordRunResult(loaded, makeSummary({
      victory: true, deathCause: null, skulliesCollected: 0,
    }));

    expect(loaded.runArchive!.totalClears).toBe(2);
    expect(loaded.runArchive!.recentRuns).toHaveLength(2);
    expect(repeat.newAchievements).toEqual([]);
    expect(repeat.achievementBonus).toBe(0);
    expect(loaded.skullies).toBe(walletBefore);
  });

  it('keeps only the newest eight runs while retaining lifetime totals', () => {
    vi.useFakeTimers();
    const save = createDefaultSave();
    for (let index = 0; index < 10; index++) {
      vi.setSystemTime(FINISHED_AT + index * 1000);
      recordRunResult(save, makeSummary({
        distance: index + 1, skulliesCollected: index,
        silverCoinsHit: 0, goldCoinsHit: 0, nearMissCount: 0,
      }));
    }
    expect(save.runArchive!.totalRuns).toBe(10);
    expect(save.runArchive!.totalDistance).toBe(55);
    expect(save.runArchive!.recentRuns.map((run) => run.distance)).toEqual([10, 9, 8, 7, 6, 5, 4, 3]);
    expect(save.runArchive!.recentRuns[0].finishedAt).toBe(FINISHED_AT + 9000);
  });

  it('sanitizes corrupt archive fields and ignores invalid history entries without resetting other progress', () => {
    const record = {
      mode: 'adventure', world: 'trials', stage: 99, victory: true,
      distance: -20, earnedSkullies: '100', maxCombo: 3.9,
      nearMissCount: -2, starsEarned: 6, finishedAt: FINISHED_AT,
    };
    const loaded = loadSaveData(makeStorage({
      skullies: 456,
      runArchive: {
        totalRuns: -1, totalDistance: '1000', totalCoins: null,
        totalClears: 3.6, totalNearMisses: 1e100, bestCombo: -3,
        bestEndlessDistance: 999,
        unlockedAchievements: ['combo_8', 'bogus', 'combo_8', null],
        recentRuns: [null, [], { mode: 'practice', world: 'manor' }, { mode: 'endless', world: 'unknown' },
          ...Array.from({ length: 12 }, () => record)],
      },
    }));

    expect(loaded.skullies).toBe(456);
    expect(loaded.runArchive).toMatchObject({
      totalRuns: 0, totalDistance: 0, totalCoins: 0,
      totalClears: 3, totalNearMisses: 999999999, bestCombo: 0,
      bestEndlessDistance: 999, unlockedAchievements: ['combo_8'],
    });
    expect(loaded.runArchive!.recentRuns).toHaveLength(8);
    expect(loaded.runArchive!.recentRuns[0]).toEqual({
      mode: 'adventure', world: 'trials', stage: 14, victory: true,
      distance: 0, earnedSkullies: 0, maxCombo: 3, nearMissCount: 0,
      starsEarned: 3, finishedAt: FINISHED_AT,
    });
    const badArchive = loadSaveData(makeStorage({ skullies: 97, runArchive: [] }));
    expect(badArchive.runArchive).toEqual(createDefaultSave().runArchive);
    expect(badArchive.skullies).toBe(97);
  });

  it('clamps nonfinite summaries and wallet limits rather than poisoning future runs', () => {
    const save = createDefaultSave();
    save.skullies = 9999990;
    const result = recordRunResult(save, makeSummary({
      distance: Number.POSITIVE_INFINITY, maxCombo: Number.NaN,
      silverCoinsHit: Number.NEGATIVE_INFINITY, goldCoinsHit: -5,
      nearMissCount: Number.NaN, victory: true, deathCause: null,
    }));
    expect(result.achievementBonus).toBe(60);
    expect(save.skullies).toBe(9999999);
    expect(save.runArchive).toMatchObject({
      totalRuns: 1, totalDistance: 0, totalCoins: 0,
      totalNearMisses: 0, bestCombo: 0,
    });
    expect(Number.isFinite(save.runArchive!.recentRuns[0].earnedSkullies)).toBe(true);
  });

  it('keeps claimed achievements and totals when quota recovery must discard optional history', () => {
    const save = createDefaultSave();
    recordRunResult(save, makeSummary({ victory: true, deathCause: null }));
    let compactValue = '';
    const constrainedStorage: StorageLike = {
      getItem: () => compactValue,
      setItem: (_key, value) => {
        if (JSON.parse(value).runArchive.recentRuns.length > 0) throw new Error('QuotaExceededError');
        compactValue = value;
      },
      removeItem: () => {},
    };
    expect(persistSaveData(save, constrainedStorage)).toBe(true);
    const reloaded = loadSaveData(constrainedStorage);
    expect(reloaded.runArchive!.totalRuns).toBe(1);
    expect(reloaded.runArchive!.unlockedAchievements).toEqual(['first_clear']);
    expect(reloaded.runArchive!.recentRuns).toEqual([]);
    expect(reloaded.skullies).toBe(save.skullies);
    // Quota recovery must not mutate the currently visible in-memory history.
    expect(save.runArchive!.recentRuns).toHaveLength(1);
  });

  it('records actual wallet credit when nominal rewards exceed the remaining capacity', () => {
    const save = createDefaultSave();
    save.skullies = 9999990;
    const result = recordRunResult(save, makeSummary({ victory: true, deathCause: null }));

    expect(result.skulliesCollected).toBe(40);
    expect(result.achievementBonus).toBe(60);
    expect(save.skullies).toBe(9999999);
    expect(result.walletCredit).toBe(9);
    expect(save.runArchive!.recentRuns[0].earnedSkullies).toBe(9);
  });

  it('records zero credit for a full wallet while unlocking achievements only once', () => {
    const save = createDefaultSave();
    save.skullies = 9999999;
    const result = recordRunResult(save, makeSummary({ victory: true, deathCause: null }));

    expect(result.newAchievements).toEqual(['first_clear']);
    expect(result.achievementBonus).toBe(60);
    expect(result.walletCredit).toBe(0);
    expect(save.runArchive!.recentRuns[0].earnedSkullies).toBe(0);
    expect(save.skullies).toBe(9999999);

    const storage = makeStorage();
    persistSaveData(save, storage);
    const loaded = loadSaveData(storage);
    // Making room after reloading must not turn an already unlocked achievement into a second payout.
    loaded.skullies = 100;
    const repeat = recordRunResult(loaded, makeSummary({
      victory: true, deathCause: null, skulliesCollected: 0,
    }));
    expect(repeat.newAchievements).toEqual([]);
    expect(repeat.achievementBonus).toBe(0);
    expect(repeat.walletCredit).toBe(0);
    expect(loaded.runArchive!.recentRuns[0].earnedSkullies).toBe(0);
    expect(loaded.skullies).toBe(100);
  });
});
