import { describe, expect, it } from 'vitest';
import { RunningFredGame } from '../src/game/RunningFredGame';
import { createDefaultSave } from '../src/core/constants';
import type { RunSummary } from '../src/core/types';
import { ReaperWaveManager } from '../src/entities/reaperWave';
import { getDailyChallenge } from '../src/core/dailyChallenge';

const descriptor = getDailyChallenge(new Date('2026-12-11T04:00:00Z'));
const summary: RunSummary = { mode: 'adventure', world: 'manor', stage: 2, victory: true,
  deathCause: null, deathByReaper: false, distance: 612, skulliesCollected: 500,
  bonusSkullies: 140, starsEarned: 3, isNewBest: false, maxCombo: 8, runStumbles: 0,
  silverCoinsHit: 15, goldCoinsHit: 2 };

function gameHarness(extra: Record<string, unknown> = {}) {
  return Object.assign(Object.create(RunningFredGame.prototype), {
    save: createDefaultSave(), activeDaily: descriptor, practice: null,
    screen: 'PLAYING', physics: {}, countdownTimer: 0,
    ...extra,
  });
}

describe('每日运行集成隔离', () => {
  it('每日统一技能不读取玩家升级，并阻断随身道具及自动图腾', () => {
    const game = gameHarness();
    game.save.skills = { doubleJump: 3, shield: 3, safetySpring: 3, magnet: 3, fastRecovery: 3 };
    expect(game.getRunSkills()).toEqual({ doubleJump: 1, shield: 0, safetySpring: 0, magnet: 0, fastRecovery: 0 });
    const inventory = JSON.stringify(game.save.consumables);
    game.usePocketConsumable('chrono_charm');
    game.usePocketConsumable('rocket_start');
    expect(game.tryAutoReviveTotem()).toBe(false);
    expect(JSON.stringify(game.save.consumables)).toBe(inventory);
    game.activeDaily = null;
    expect(game.getRunSkills()).toBe(game.save.skills);
  });

  it('每日结算只给首次100，不触碰普通进度或档案', () => {
    const game = gameHarness();
    const before = structuredClone(game.save);
    const result = game.settleRun(summary);
    expect(result.dailyChallenge.score.coins).toBe(17);
    expect(result.dailyChallenge.score.distance).toBe(612.4);
    expect(result.dailyChallenge.firstClearReward).toBe(100);
    expect(result.skulliesCollected).toBe(0);
    expect(result.bonusSkullies).toBe(100);
    expect(result.walletCredit).toBe(100);
    expect(game.save.skullies).toBe(before.skullies + 100);
    for (const field of ['skills', 'consumables', 'adventureStars', 'unlockedStageByWorld', 'bestEndlessDistance', 'runArchive', 'lastPlayed']) {
      expect(game.save[field]).toEqual(before[field as keyof typeof before]);
    }
    expect(game.settleRun(summary).walletCredit).toBe(0);
    expect(game.save.skullies).toBe(before.skullies + 100);
  });

  it('失败结算零收益，跨日重试和换路线请求仍使用冻结描述', () => {
    const started: unknown[][] = [];
    const game = gameHarness({ startRun: (...args: unknown[]) => started.push(args) });
    expect(game.settleRun({ ...summary, victory: false, deathCause: 'FALL' }).walletCredit).toBe(0);
    game.restartRun();
    game.startNewRoute();
    expect(started).toHaveLength(2);
    for (const args of started) expect(args).toEqual(['adventure', 'manor', 2, { daily: descriptor }]);
  });

  it('攻击随机源与重置时钟使相同操作下的每日攻击序列一致', () => {
    const manager = new ReaperWaveManager();
    const sequence = () => {
      let seed = 1234;
      manager.reset(0.1, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; });
      const events: string[] = [];
      for (let i = 0; i < 5000; i++) {
        const event = manager.update(1 / 120, true, 0, 2, -i / 10, 12, 7, true);
        if (event.launched) events.push(`${i}:${manager.laneX}`);
      }
      return events;
    };
    const first = sequence();
    expect(first.length).toBeGreaterThan(2);
    expect(sequence()).toEqual(first);
    manager.dispose();
  });
});
