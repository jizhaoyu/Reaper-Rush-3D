import { describe, expect, it } from 'vitest';
import { createDefaultSave } from '../src/core/constants';
import { loadSaveData, persistSaveData, type StorageLike } from '../src/core/storage';
import { RunningFredGame } from '../src/game/RunningFredGame';

describe('场景选择与旧存档兼容', () => {
  it('精简布景独立保存，只接受布尔值，默认保留完整布景', () => {
    let value = '';
    const storage: StorageLike = {
      getItem: () => value,
      setItem: (_key, text) => { value = text; },
      removeItem: () => { value = ''; },
    };
    const save = createDefaultSave();
    expect(save.reducedScenery).toBe(false);
    persistSaveData({ ...save, reducedScenery: true }, storage);
    expect(loadSaveData(storage).reducedScenery).toBe(true);
    for (const reducedScenery of [undefined, 'false', 1]) {
      value = JSON.stringify({ ...save, reducedScenery });
      expect(loadSaveData(storage).reducedScenery).toBe(false);
    }
  });

  it('保存并恢复各世界的有效场景，丢弃跨世界及未知标识', () => {
    const data = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => { data.set(key, value); },
      removeItem: (key) => { data.delete(key); },
    };
    const save = { ...createDefaultSave(), sceneryByWorld: {
      manor: 'rose-garden', caves: 'frozen-mine', stakes: 'graveyard', trials: 'unknown',
    } };
    persistSaveData(save, storage);
    const restored = loadSaveData(storage);
    expect(restored.sceneryByWorld).toEqual({ manor: 'rose-garden', caves: 'frozen-mine' });
    expect(restored.adventureStars).toEqual(save.adventureStars);
    expect(restored.unlockedStageByWorld).toEqual(save.unlockedStageByWorld);
  });

  it('选择风貌不改变通关、金币和解锁状态，经典场景可随时恢复', () => {
    const game = Object.assign(Object.create(RunningFredGame.prototype) as RunningFredGame, {
      save: createDefaultSave(),
    });
    const before = structuredClone(game.save);
    expect(game.getSelectedScenery('manor')).toBe('original');
    game.selectScenery('manor', 'rose-garden');
    expect(game.getSelectedScenery('manor')).toBe('rose-garden');
    expect(game.getSelectedScenery('caves')).toBe('original');
    game.selectScenery('caves', 'rose-garden');
    expect(game.getSelectedScenery('caves')).toBe('original');
    game.selectScenery('manor', 'original');
    expect(game.getSelectedScenery('manor')).toBe('original');
    const { sceneryByWorld: _selection, ...after } = game.save;
    expect(after).toEqual(before);
  });
});
