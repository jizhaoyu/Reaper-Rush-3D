import { describe, expect, it, vi } from 'vitest';
import { RunningFredGame } from '../src/game/RunningFredGame';
import { FailurePracticeSession } from '../src/player/failurePractice';
import { ParkourPhysics } from '../src/player/parkourPhysics';
import { createDefaultSave } from '../src/core/constants';
import { getDailyChallenge } from '../src/core/dailyChallenge';
import type { RunSummary } from '../src/core/types';

const session = () => new FailurePracticeSession({ player: new ParkourPhysics(createDefaultSave().skills),
  elapsed: 10, trapClock: 8, segments: [], traps: [] }, 30);
const summary: RunSummary = { mode: 'adventure', world: 'manor', stage: 1, victory: true,
  deathCause: null, deathByReaper: false, distance: 40, skulliesCollected: 100,
  bonusSkullies: 100, starsEarned: 3, isNewBest: false };
function harness(extra: Record<string, unknown> = {}) {
  return Object.assign(Object.create(RunningFredGame.prototype), {
    save: createDefaultSave(), failurePractice: session(), activeDaily: null, practice: null,
    screen: 'PLAYING', physics: new ParkourPhysics(createDefaultSave().skills),
    countdownTimer: 0, startRun: vi.fn(), hooks: { onToast: vi.fn() }, ...extra,
  });
}
describe('专项短练运行隔离', () => {
  it('手动道具、图腾和结算均不产生持久化收益或消耗', () => {
    const game = harness();
    const before = JSON.stringify(game.save);
    game.usePocketConsumable('chrono_charm');
    game.usePocketConsumable('rocket_start');
    expect(game.tryAutoReviveTotem()).toBe(false);
    expect(game.settleRun(summary).walletCredit).toBe(0);
    expect(JSON.stringify(game.save)).toBe(before);
  });
  it('R重练保留短练会话，不切回基础训练或正式计分', () => {
    const game = harness({ mode: 'adventure', world: 'caves', stage: 3 });
    game.failurePractice.streak = 3;
    game.failurePractice.complete = true;
    game.restartRun();
    expect(game.startRun).toHaveBeenCalledWith('adventure', 'caves', 3, { failurePractice: game.failurePractice });
    expect(game.failurePractice.streak).toBe(0);
    expect(game.failurePractice.complete).toBe(false);
  });
  it('返回普通完整原路线使用原seed；每日使用冻结的原日期描述', () => {
    const origin = { mode: 'adventure', world: 'caves', stage: 3, daily: null };
    const game = harness({ failureReturn: origin });
    game.returnToFullRun();
    expect(game.startRun).toHaveBeenCalledWith('adventure', 'caves', 3, { reuseRoute: true });
    const daily = getDailyChallenge(new Date('2026-12-11T04:00:00Z'));
    game.failureReturn = { ...origin, daily };
    game.returnToFullRun();
    expect(game.startRun).toHaveBeenLastCalledWith('adventure', daily.world, daily.stage, { daily });
  });
});

function movementHarness(extra: Record<string, unknown> = {}) {
  const noop = vi.fn();
  return harness({
    input: { consumeFrame: () => ({ moveX: 0, jumpPressed: false, jumpHeld: false, slidePressed: false, slideHeld: false }) },
    trapAnimClock: 0, runElapsed: 10, sound: { playPowerup: noop, playShieldBreak: noop },
    trackRenderer: {
      getSegmentAtZ: () => ({ floor: 'solid', zStart: 0, hasLeftWall: true, hasRightWall: true }),
      isStandingBlocked: () => false,
      updateAnimationsAndCollect: () => ({ powerupsCollected: [] }),
      checkTrapCollisions: () => ({ hitStumble: true, hitFatal: 'IMPALED', hitTrap: {} }),
      shatterTrap: vi.fn(),
    },
    fredAvatar: { root: { position: { set: noop } }, updateGroundShadow: noop, syncGameplayState: noop },
    grimmyVisual: { root: {} }, ambientWorldFx: { update: noop }, parkourFx: { update: noop },
    scanAheadHazardAndHint: noop, triggerShockwaveClear: vi.fn(),
    ...extra,
  });
}

describe('专项短练使用正式道具与碰撞规则', () => {
  it('无敌窗口内碰撞不算失败，结束后正常重练', () => {
    const game = movementHarness();
    game.physics.invulnTimer = 0.5;
    game.fixedUpdateFailurePractice(1 / 120);
    expect(game.startRun).not.toHaveBeenCalled();
    game.physics.invulnTimer = 0;
    game.fixedUpdateFailurePractice(1 / 120);
    expect(game.startRun).toHaveBeenCalledOnce();
  });
  it('冲击波拾取当帧清场并按原规则提供无敌窗口', () => {
    const game = movementHarness();
    game.trackRenderer.updateAnimationsAndCollect = () => ({ powerupsCollected: [{ kind: 'shockwave_bomb' }] });
    game.fixedUpdateFailurePractice(1 / 120);
    expect(game.triggerShockwaveClear).toHaveBeenCalledOnce();
    expect(game.physics.invulnTimer).toBeGreaterThan(0);
    expect(game.startRun).not.toHaveBeenCalled();
  });
  it('护盾按正式碰撞规则消耗本次练习的层数并震碎机关', () => {
    const game = movementHarness();
    game.trackRenderer.checkTrapCollisions = () => ({ hitStumble: false, hitFatal: 'IMPALED', hitTrap: {} });
    game.physics.shieldCharges = 1;
    game.fixedUpdateFailurePractice(1 / 120);
    expect(game.physics.shieldCharges).toBe(0);
    expect(game.trackRenderer.shatterTrap).toHaveBeenCalledOnce();
    expect(game.startRun).not.toHaveBeenCalled();
  });
});
