import { describe, it, expect } from 'vitest';
import {
  consumePocketItem,
  loadSaveData,
  persistSaveData,
  purchaseConsumable,
  purchaseSkillUpgrade,
  purchaseOrEquipSkin,
  recordRunResult,
  resetSaveData,
  resolveQuickPlayTarget,
  sanitizeConsumables,
  updateUserPreferences,
  type StorageLike,
} from '../src/core/storage';
import {
  CONSUMABLE_MAX_STACK,
  createDefaultSave,
  DEFAULT_CONSUMABLES,
  DEFAULT_USER_PREFERENCES,
} from '../src/core/constants';
import { getDailyChallenge, recordDailyChallengeResult } from '../src/core/dailyChallenge';

function makeMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('Economy & Save Storage', () => {
  it('returns valid defaults when storage is empty or corrupted JSON', () => {
    const emptyStore = makeMemoryStorage();
    const d1 = loadSaveData(emptyStore);
    expect(d1.skills.doubleJump).toBe(1);
    expect(d1.equippedSkin).toBe('classic');
    expect(d1.mildMode).toBe(false);

    const brokenStore = makeMemoryStorage({ running_fred_save_v1: '{invalid-json!!!' });
    const d2 = loadSaveData(brokenStore);
    expect(d2.unlockedSkins).toContain('classic');
    expect(d2.skullies).toBeGreaterThanOrEqual(0);
  });

  it('persists and reloads skill upgrades, rejects purchases without enough skullies, and refunds legacy chickenFlap', () => {
    const store = makeMemoryStorage();
    const save = createDefaultSave();
    save.skullies = 150;

    // magnet Lv1 costs 110 -> succeeds
    const r1 = purchaseSkillUpgrade(save, 'magnet');
    expect(r1.ok).toBe(true);
    expect(save.skills.magnet).toBe(1);
    expect(save.skullies).toBe(40);

    // magnet Lv2 costs 240 -> fails
    const r2 = purchaseSkillUpgrade(save, 'magnet');
    expect(r2.ok).toBe(false);
    expect(save.skills.magnet).toBe(1);
    expect(save.skullies).toBe(40);

    persistSaveData(save, store);
    const reloaded = loadSaveData(store);
    expect(reloaded.skills.magnet).toBe(1);
    expect(reloaded.skullies).toBe(40);

    // Legacy save with chickenFlap Lv2 automatically refunds 320 skullies
    const legacyStore = makeMemoryStorage({
      running_fred_save_v1: JSON.stringify({
        skullies: 100,
        skills: { doubleJump: 1, chickenFlap: 2, magnet: 0, shield: 0, safetySpring: 0, fastRecovery: 0 },
      }),
    });
    const migrated = loadSaveData(legacyStore);
    expect(migrated.skullies).toBe(420);
    expect('chickenFlap' in migrated.skills).toBe(false);
  });

  it('unlocks and equips skins cleanly without double charging', () => {
    const save = createDefaultSave();
    save.skullies = 200;

    const buyPirate = purchaseOrEquipSkin(save, 'pirate'); // costs 180
    expect(buyPirate.ok).toBe(true);
    expect(save.skullies).toBe(20);
    expect(save.equippedSkin).toBe('pirate');
    expect(save.unlockedSkins).toContain('pirate');

    // Equip classic then re-equip pirate -> free!
    purchaseOrEquipSkin(save, 'classic');
    expect(save.equippedSkin).toBe('classic');
    const reEquip = purchaseOrEquipSkin(save, 'pirate');
    expect(reEquip.ok).toBe(true);
    expect(save.skullies).toBe(20);
    expect(save.equippedSkin).toBe('pirate');
  });

  it('records adventure victory stars, unlocks next stage, and tracks endless best distance', () => {
    const save = createDefaultSave();
    const summary1 = recordRunResult(save, {
      mode: 'adventure',
      world: 'manor',
      stage: 1,
      victory: true,
      deathCause: null,
      deathByReaper: false,
      distance: 520,
      skulliesCollected: 45,
      bonusSkullies: 80,
      starsEarned: 3,
      isNewBest: false,
    });
    expect(save.adventureStars['manor-1']).toBe(3);
    expect(save.unlockedStageByWorld.manor).toBe(2);
    expect(save.skullies).toBe(80 + 45 + 80 + 60); // First-clear achievement is credited in this settlement.
    expect(summary1.victory).toBe(true);

    const summary2 = recordRunResult(save, {
      mode: 'endless',
      world: 'caves',
      stage: 1,
      victory: false,
      deathCause: 'BURNED',
      deathByReaper: false,
      distance: 642,
      skulliesCollected: 30,
      bonusSkullies: 60,
      starsEarned: 0,
      isNewBest: false,
    });
    expect(save.bestEndlessDistance.caves).toBe(642);
    expect(summary2.isNewBest).toBe(true);
    expect(save.lastPlayed).toEqual({ mode: 'endless', world: 'caves', stage: 1 });
    expect(resolveQuickPlayTarget(save)).toEqual({ mode: 'endless', world: 'caves', stage: 1 });

    // Round-trip persistence of lastPlayed & graphicsQuality preserves v1 compatibility
    save.graphicsQuality = 'medium';
    const store = makeMemoryStorage();
    expect(persistSaveData(save, store)).toBe(true);
    const reloaded = loadSaveData(store);
    expect(reloaded.lastPlayed).toEqual({ mode: 'endless', world: 'caves', stage: 1 });
    expect(reloaded.graphicsQuality).toBe('medium');
  });

  it('rejects array JSON, invalid adventureStars keys, and clamps lastPlayed to unlocked stages', () => {
    const arrayStore = makeMemoryStorage({ running_fred_save_v1: '[]' });
    const dArr = loadSaveData(arrayStore);
    expect(dArr.equippedSkin).toBe('classic');
    expect(dArr.skills.doubleJump).toBe(1);

    const weirdStore = makeMemoryStorage({
      running_fred_save_v1: JSON.stringify({
        version: 1,
        skullies: -999,
        skills: null,
        unlockedSkins: ['classic', 'nonexistent_skin', 'pirate', 'pirate'],
        equippedSkin: 'nonexistent_skin',
        adventureStars: { 'manor-1': 9, 'manor-2': 0, 'hacked-99': 3, 'stakes-5': 2 },
        unlockedStageByWorld: { manor: 2, caves: 1, stakes: 1 },
        lastPlayed: { mode: 'adventure', world: 'manor', stage: 5 },
      }),
    });
    const normalized = loadSaveData(weirdStore);
    expect(normalized.skullies).toBe(0);
    expect(normalized.equippedSkin).toBe('classic');
    expect(normalized.unlockedSkins).toEqual(['classic', 'pirate']);
    expect(normalized.adventureStars).toEqual({ 'manor-1': 3, 'stakes-5': 2 });
    expect(normalized.lastPlayed).toEqual({ mode: 'adventure', world: 'manor', stage: 2 });
  });

  it('handles storage quota errors cleanly and recovers via compact fallback when space is tight', () => {
    let attempts = 0;
    const tightStore: StorageLike = {
      getItem: () => null,
      setItem: (_k, val) => {
        attempts++;
        if (val.includes('lastPlayed')) {
          throw new Error('QuotaExceededError');
        }
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    const save = createDefaultSave();
    save.lastPlayed = { mode: 'adventure', world: 'caves', stage: 3 };
    expect(persistSaveData(save, tightStore)).toBe(true);
    expect(attempts).toBe(2);

    const fullStore: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(persistSaveData(save, fullStore)).toBe(false);
    const reset = resetSaveData(fullStore);
    expect(reset.equippedSkin).toBe('classic');
  });

  it('survives a blocked localStorage getter for load, persist, reset and preference updates', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: () => { throw new Error('SecurityError'); },
    });
    try {
      expect(() => loadSaveData()).not.toThrow();
      expect(loadSaveData().dailyChallenges).toEqual({ records: {}, rewardedDates: [] });
      expect(persistSaveData(createDefaultSave())).toBe(false);
      expect(() => resetSaveData()).not.toThrow();
      expect(updateUserPreferences(createDefaultSave(), { showFps: true }).showFps).toBe(true);
    } finally {
      if (original) Object.defineProperty(globalThis, 'localStorage', original);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    }
  });

  it('migrates old saves to empty daily records and round-trips daily records independently of ordinary progress', () => {
    const legacy = loadSaveData(makeMemoryStorage({ running_fred_save_v1: '{"version":1,"skullies":50}' }));
    expect(legacy.dailyChallenges).toEqual({ records: {}, rewardedDates: [] });
    const store = makeMemoryStorage();
    recordDailyChallengeResult(legacy, getDailyChallenge(new Date('2026-12-11T04:00:00Z')), {
      completed: true, distance: 612.4, coins: 34, stumbles: 1, maxCombo: 8,
    });
    expect(persistSaveData(legacy, store)).toBe(true);
    const loaded = loadSaveData(store);
    expect(loaded.dailyChallenges).toEqual(legacy.dailyChallenges);
    expect(loaded.skullies).toBe(150);
    expect(loaded.runArchive!.totalRuns).toBe(0);
    expect(loaded.adventureStars).toEqual({});
    expect(resetSaveData(store).dailyChallenges).toEqual({ records: {}, rewardedDates: [] });
  });

  it('drops daily records on quota fallback while retaining claimed dates with the wallet', () => {
    const save = createDefaultSave();
    const descriptor = getDailyChallenge(new Date('2026-12-11T04:00:00Z'));
    const score = { completed: true, distance: 612.4, coins: 34, stumbles: 1, maxCombo: 8 };
    recordDailyChallengeResult(save, descriptor, score);
    let stored = '';
    const tightStore: StorageLike = {
      getItem: () => stored || null,
      setItem: (_key, value) => {
        const data = JSON.parse(value);
        if (Object.keys(data.dailyChallenges?.records ?? {}).length) throw new Error('QuotaExceededError');
        stored = value;
      },
      removeItem: () => { stored = ''; },
    };
    expect(persistSaveData(save, tightStore)).toBe(true);
    expect(save.dailyChallenges!.records[descriptor.dateKey]).toBeDefined();
    const loaded = loadSaveData(tightStore);
    expect(loaded.dailyChallenges).toEqual({ records: {}, rewardedDates: ['2026-12-11'] });
    expect(loaded.skullies).toBe(180);
    expect(recordDailyChallengeResult(loaded, descriptor, score).firstClearReward).toBe(0);
    expect(loaded.skullies).toBe(180);
  });

  it('sanitizes NaN/Infinity summary values and auto-advances across world boundaries on stage 12 victory', () => {
    const save = createDefaultSave();
    save.skullies = 100;

    const corruptedSummary = recordRunResult(save, {
      mode: 'adventure',
      world: 'manor',
      stage: 12,
      victory: true,
      deathCause: null,
      deathByReaper: false,
      distance: Number.NaN,
      skulliesCollected: Number.POSITIVE_INFINITY,
      bonusSkullies: -50,
      starsEarned: 7,
      isNewBest: false,
    });
    expect(Number.isFinite(save.skullies)).toBe(true);
    expect(save.skullies).toBe(100 + 60); // Invalid collected currency stays zero; first clear still rewards 60.
    expect(corruptedSummary.starsEarned).toBe(3);
    expect(save.adventureStars['manor-12']).toBe(3);
    expect(save.unlockedStageByWorld.manor).toBe(13);
    expect(save.lastPlayed).toEqual({ mode: 'adventure', world: 'caves', stage: 1 });

    recordRunResult(save, {
      mode: 'adventure',
      world: 'caves',
      stage: 12,
      victory: true,
      deathCause: null,
      deathByReaper: false,
      distance: 860,
      skulliesCollected: 25,
      bonusSkullies: 220,
      starsEarned: 2,
      isNewBest: false,
    });
    expect(save.lastPlayed).toEqual({ mode: 'adventure', world: 'stakes', stage: 1 });

    // Purchase guards resist NaN / out-of-range states
    save.skullies = Number.NaN;
    expect(purchaseSkillUpgrade(save, 'magnet').ok).toBe(false);
    expect(save.skullies).toBe(0);
    expect(purchaseOrEquipSkin(save, 'ninja').ok).toBe(false);
  });

  it('unlocks all 14 trials levels by default and tracks stars + endless distance for trials world', () => {
    const fresh = createDefaultSave();
    expect(fresh.unlockedStageByWorld.trials).toBe(14);
    expect(fresh.unlockedEndlessWorlds).toContain('trials');

    const res = recordRunResult(fresh, {
      mode: 'adventure',
      world: 'trials',
      stage: 14,
      victory: true,
      deathCause: null,
      deathByReaper: false,
      distance: 960,
      skulliesCollected: 60,
      bonusSkullies: 320,
      starsEarned: 3,
      isNewBest: false,
    });
    expect(res.starsEarned).toBe(3);
    expect(fresh.adventureStars['trials-14']).toBe(3);
    expect(fresh.unlockedStageByWorld.trials).toBe(15);
    expect(fresh.lastPlayed).toEqual({ mode: 'adventure', world: 'trials', stage: 14 });

    const endlessRes = recordRunResult(fresh, {
      mode: 'endless',
      world: 'trials',
      stage: 1,
      victory: false,
      deathCause: 'SLICED',
      deathByReaper: false,
      distance: 1420,
      skulliesCollected: 80,
      bonusSkullies: 90,
      starsEarned: 0,
      isNewBest: false,
    });
    expect(endlessRes.isNewBest).toBe(true);
    expect(fresh.bestEndlessDistance.trials).toBe(1420);
  });

  it('populates default UserPreferences, clamps/sanitizes corrupt values, and persists updates via updateUserPreferences', () => {
    const fresh = createDefaultSave();
    expect(fresh.preferences).toEqual(DEFAULT_USER_PREFERENCES);

    const legacyLoaded = loadSaveData(makeMemoryStorage({
      running_fred_save_v1: JSON.stringify({ version: 1, skullies: 50 }),
    }));
    expect(legacyLoaded.preferences).toEqual(DEFAULT_USER_PREFERENCES);

    const corruptStore = makeMemoryStorage({
      running_fred_save_v1: JSON.stringify({
        version: 1,
        preferences: {
          bgmVolume: 4.2,
          sfxVolume: -0.75,
          cameraShake: 'yes',
          touchControls: 'gamepad',
          startCountdown: 123,
        },
      }),
    });
    const sanitized = loadSaveData(corruptStore);
    expect(sanitized.preferences).toEqual({
      bgmVolume: 1,
      sfxVolume: 0,
      cameraShake: true,
      touchControls: 'auto',
      startCountdown: true,
      showFps: false,
    });

    const nanStore = makeMemoryStorage({
      running_fred_save_v1: JSON.stringify({
        version: 1,
        preferences: {
          bgmVolume: null,
          sfxVolume: 'loud',
          cameraShake: false,
          touchControls: 'on',
          startCountdown: false,
        },
      }),
    });
    const loadedValidBools = loadSaveData(nanStore);
    expect(loadedValidBools.preferences).toEqual({
      bgmVolume: DEFAULT_USER_PREFERENCES.bgmVolume,
      sfxVolume: DEFAULT_USER_PREFERENCES.sfxVolume,
      cameraShake: false,
      touchControls: 'on',
      startCountdown: false,
      showFps: false,
    });

    const persistStore = makeMemoryStorage();
    const save = createDefaultSave();
    const updated = updateUserPreferences(
      save,
      {
        bgmVolume: 0.35,
        sfxVolume: 1.8,
        cameraShake: false,
        touchControls: 'off',
        startCountdown: false,
        showFps: true,
      },
      persistStore
    );
    expect(updated).toEqual({
      bgmVolume: 0.35,
      sfxVolume: 1,
      cameraShake: false,
      touchControls: 'off',
      startCountdown: false,
      showFps: true,
    });

    // NaN patch leaves previous valid volume intact rather than corrupting save
    const afterBadPatch = updateUserPreferences(save, { bgmVolume: Number.NaN }, persistStore);
    expect(afterBadPatch.bgmVolume).toBe(0.35);

    const reloaded = loadSaveData(persistStore);
    expect(reloaded.preferences).toEqual(afterBadPatch);

    // Reset restores default preferences as well
    const reset = resetSaveData(persistStore);
    expect(reset.preferences).toEqual(DEFAULT_USER_PREFERENCES);

    // Endless summary preserves previousBestEndless before updating bestEndlessDistance
    const run1 = recordRunResult(reset, {
      mode: 'endless',
      world: 'manor',
      stage: 1,
      victory: false,
      deathCause: 'CRUSHED',
      deathByReaper: false,
      distance: 410,
      skulliesCollected: 20,
      bonusSkullies: 0,
      starsEarned: 0,
      isNewBest: false,
    });
    expect(run1.previousBestEndless).toBe(0);
    expect(run1.isNewBest).toBe(true);

    const run2 = recordRunResult(reset, {
      mode: 'endless',
      world: 'manor',
      stage: 1,
      victory: false,
      deathCause: 'SLICED',
      deathByReaper: false,
      distance: 320,
      skulliesCollected: 12,
      bonusSkullies: 0,
      starsEarned: 0,
      isNewBest: false,
    });
    expect(run2.previousBestEndless).toBe(410);
    expect(run2.isNewBest).toBe(false);
  });

  it('sanitizes, purchases (within cap), and consumes stage-breakthrough Consumable pocket items', () => {
    const store = makeMemoryStorage();
    const def = createDefaultSave();
    expect(def.consumables).toEqual(DEFAULT_CONSUMABLES);

    // Corrupt consumable counts sanitize cleanly to [0..CONSUMABLE_MAX_STACK]
    expect(
      sanitizeConsumables({ revive_totem: 99, chrono_charm: -4, rocket_start: Number.NaN })
    ).toEqual({
      revive_totem: CONSUMABLE_MAX_STACK,
      chrono_charm: 0,
      rocket_start: DEFAULT_CONSUMABLES.rocket_start,
    });

    // Legacy save without consumables receives starter kit
    const legacy = loadSaveData(
      makeMemoryStorage({ running_fred_save_v1: JSON.stringify({ version: 1, skullies: 200 }) })
    );
    expect(legacy.consumables).toEqual(DEFAULT_CONSUMABLES);

    // Purchase respects skullies cost and max stack limit
    legacy.skullies = 500;
    const buyChrono = purchaseConsumable(legacy, 'chrono_charm');
    expect(buyChrono.ok).toBe(true);
    expect(buyChrono.count).toBe(2);
    expect(legacy.skullies).toBe(445);

    for (let i = 0; i < 3; i++) {
      expect(purchaseConsumable(legacy, 'chrono_charm').ok).toBe(true);
    }
    expect(legacy.consumables?.chrono_charm).toBe(CONSUMABLE_MAX_STACK);
    const overCap = purchaseConsumable(legacy, 'chrono_charm');
    expect(overCap.ok).toBe(false);

    // Consume decrements and persists cleanly
    persistSaveData(legacy, store);
    expect(consumePocketItem(legacy, 'chrono_charm', store)).toBe(true);
    const reloaded = loadSaveData(store);
    expect(reloaded.consumables?.chrono_charm).toBe(CONSUMABLE_MAX_STACK - 1);

    // Consuming when empty returns false cleanly
    legacy.consumables!.rocket_start = 0;
    expect(consumePocketItem(legacy, 'rocket_start', store)).toBe(false);
  });
});
