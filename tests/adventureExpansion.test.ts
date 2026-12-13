import { describe, expect, it } from 'vitest';
import { createDefaultSave, getWorldStageCount, SAVE_STORAGE_KEY } from '../src/core/constants';
import { loadSaveData, persistSaveData, recordRunResult, resolveQuickPlayTarget, type StorageLike } from '../src/core/storage';
import type { RunSummary, WorldId } from '../src/core/types';
import { ADVENTURE_LEVELS, getLevelsForWorld } from '../src/world/levelBlueprints';

const counts: Record<WorldId, number> = { manor: 12, caves: 12, stakes: 12, trials: 14 };
const worlds = Object.keys(counts) as WorldId[];

function memory(raw: unknown = {}): StorageLike {
  const data = new Map([[SAVE_STORAGE_KEY, JSON.stringify(raw)]]);
  return { getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); }, removeItem: (key) => { data.delete(key); } };
}

function victory(world: WorldId, stage: number): RunSummary {
  return { mode: 'adventure', world, stage, victory: true, deathCause: null, deathByReaper: false,
    distance: 1300, skulliesCollected: 12, bonusSkullies: 10, starsEarned: 3, isNewBest: false };
}

describe('50-stage adventure expansion', () => {
  it('defines exactly 50 uniquely identified, consecutively numbered stages with 150 possible stars', () => {
    expect(ADVENTURE_LEVELS).toHaveLength(50);
    expect(new Set(ADVENTURE_LEVELS.map((level) => level.id)).size).toBe(50);
    expect(new Set(ADVENTURE_LEVELS.map((level) => level.seed)).size).toBe(50);
    for (const world of worlds) {
      expect(getWorldStageCount(world)).toBe(counts[world]);
      expect(getLevelsForWorld(world).map((level) => level.stage)).toEqual(
        Array.from({ length: counts[world] }, (_, index) => index + 1));
    }
    expect(ADVENTURE_LEVELS.length * 3).toBe(150);
  });

  it('persists all 50 star entries while rejecting malformed or out-of-range stage keys', () => {
    const stars = Object.fromEntries(worlds.flatMap((world) =>
      Array.from({ length: counts[world] }, (_, i) => [`${world}-${i + 1}`, 3])));
    const save = loadSaveData(memory({ adventureStars: { ...stars,
      'manor-13': 3, 'trials-15': 3, 'trials-01': 3, 'caves-0': 3, 'unknown-1': 3, 'stakes-2x': 3 } }));
    expect(save.adventureStars).toEqual(stars);
    const store = memory();
    expect(persistSaveData(save, store)).toBe(true);
    expect(loadSaveData(store).adventureStars).toEqual(stars);
  });

  it('unlocks the first added stage after an old finale and resumes it after reloading', () => {
    const save = loadSaveData(memory({ unlockedStageByWorld: { manor: 5, caves: 2, stakes: 1, trials: 7 } }));
    recordRunResult(save, victory('manor', 5));
    expect(save.unlockedStageByWorld.manor).toBe(6);
    expect(resolveQuickPlayTarget(save)).toEqual({ mode: 'adventure', world: 'manor', stage: 6 });
    const store = memory();
    persistSaveData(save, store);
    expect(resolveQuickPlayTarget(loadSaveData(store))).toEqual({ mode: 'adventure', world: 'manor', stage: 6 });
  });

  it('advances within the enlarged worlds and crosses world boundaries only at their new finales', () => {
    const save = createDefaultSave();
    for (const [index, world] of worlds.entries()) {
      for (let stage = 1; stage <= counts[world]; stage++) {
        recordRunResult(save, victory(world, stage));
        expect(save.adventureStars[`${world}-${stage}`]).toBe(3);
        const nextWorld = worlds[index + 1];
        const expected = stage < counts[world] ? { world, stage: stage + 1 }
          : nextWorld ? { world: nextWorld, stage: 1 } : { world, stage };
        expect(save.lastPlayed).toMatchObject(expected);
      }
      expect(save.unlockedStageByWorld[world]).toBe(counts[world] + 1);
    }
    expect(Object.values(save.adventureStars).reduce((sum, stars) => sum + stars, 0)).toBe(150);
  });

  it('keeps high-stage history, stars and resume targets through a save round trip', () => {
    const save = createDefaultSave();
    const store = memory();
    for (const world of worlds) {
      const stage = counts[world];
      recordRunResult(save, victory(world, stage));
      persistSaveData(save, store);
      const loaded = loadSaveData(store);
      expect(loaded.adventureStars[`${world}-${stage}`]).toBe(3);
      expect(loaded.runArchive!.recentRuns[0]).toMatchObject({ world, stage });
      expect(loaded.unlockedStageByWorld[world]).toBe(stage + 1);
      if (world === 'trials') expect(resolveQuickPlayTarget(loaded)).toEqual({ mode: 'adventure', world, stage });
    }
  });

  it('retains old currency, inventory, skins, world progress and records while extending the free trial selection', () => {
    const old = { ...createDefaultSave(), skullies: 4321, equippedSkin: 'pirate',
      unlockedSkins: ['classic', 'pirate'], adventureStars: { 'manor-5': 3, 'trials-7': 2 },
      unlockedStageByWorld: { manor: 6, caves: 4, stakes: 2, trials: 7 },
      consumables: { revive_totem: 2, chrono_charm: 3, rocket_start: 4 },
      lastPlayed: { mode: 'adventure', world: 'caves', stage: 4 } };
    const loaded = loadSaveData(memory(old));
    expect(loaded).toMatchObject({ ...old, unlockedStageByWorld: { ...old.unlockedStageByWorld, trials: 14 } });
    expect(createDefaultSave().unlockedStageByWorld.trials).toBe(14);
  });

  it('resumes advanced legacy progress without a lastPlayed field or a five-stage cap', () => {
    const save = createDefaultSave();
    save.unlockedStageByWorld.stakes = 11;
    expect(resolveQuickPlayTarget(save)).toEqual({ mode: 'adventure', world: 'stakes', stage: 11 });
    save.unlockedStageByWorld.caves = 10;
    recordRunResult(save, victory('manor', 12));
    expect(resolveQuickPlayTarget(save)).toEqual({ mode: 'adventure', world: 'caves', stage: 10 });
  });
});
