import { describe, expect, it, vi } from 'vitest';
import { RunningFredGame } from '../src/game/RunningFredGame';
import { createDefaultSave } from '../src/core/constants';
import { getDailyChallenge, recordDailyChallengeResult } from '../src/core/dailyChallenge';
import { RunRoute } from '../src/core/runRoute';
import { StyleComboTracker } from '../src/player/styleCombo';
import { FailurePracticeHistory, FailurePracticeSession } from '../src/player/failurePractice';

const descriptor = getDailyChallenge(new Date('2026-12-11T04:00:00Z'));
const score = { completed: false, distance: 240.75, coins: 8, stumbles: 1, maxCombo: 3 };
const noop = () => {};

/** Real run setup/physics/score/HUD projection, with only rendering and audio boundaries detached. */
function gameHarness() {
  const sound = new Proxy({}, { get: () => noop });
  return Object.assign(Object.create(RunningFredGame.prototype), {
    save: createDefaultSave(), trackReady: true, sound,
    hooks: { onToast: noop, onSaveChanged: noop, onScreenChange: noop, onHudUpdate: noop },
    runRoute: new RunRoute(), styleCombo: new StyleComboTracker(), failureHistory: new FailurePracticeHistory(),
    showcaseGroup: {}, trackRenderer: { clear: noop, setScenery: vi.fn(), activeSegments: [] }, deathSystem: { clear: noop }, parkourFx: { clear: noop },
    reaperWave: { reset: noop, phase: 'IDLE', laneX: 0 },
    fredAvatar: { setVisible: noop, setSkin: noop, setFacingForGameplay: noop, root: { position: { set: noop } } },
    grimmyVisual: { resetForRun: noop, root: {} },
    input: { reset: noop, lastInputSource: 'keyboard' },
    loop: { timeScale: 1, setRenderFps: noop, resetClock: noop, fps: 60 },
    camera: { fov: 60, updateProjectionMatrix: noop },
    announcedSegments: new Set<number>(), applyWorldTheme: noop, spawnNextSegment: noop,
  });
}

describe('每日追逐运行隔离', () => {
  it('开局冻结当日最佳，局中存档更新不会移动目标或写入额外存档', () => {
    const game = gameHarness();
    recordDailyChallengeResult(game.save, descriptor, score);
    const before = structuredClone(game.save);
    game.startDailyChallenge(descriptor);
    expect(game.save).toEqual(before);
    game.physics.distance = 240.1;
    expect(game.getSnapshot().dailyPace.state).toBe('chasing');
    recordDailyChallengeResult(game.save, descriptor, { ...score, distance: 300 });
    game.physics.distance = 241;
    expect(game.getSnapshot().dailyPace.state).toBe('passed');
  });

  it('跨日重试仍用原日期，重新读取该日刚结算的最佳', () => {
    const game = gameHarness();
    recordDailyChallengeResult(game.save, descriptor, score);
    game.startDailyChallenge(descriptor);
    const tomorrow = getDailyChallenge(new Date('2026-12-12T04:00:00Z'));
    recordDailyChallengeResult(game.save, tomorrow, { ...score, distance: 500 });
    recordDailyChallengeResult(game.save, descriptor, { ...score, distance: 300 });
    game.restartRun();
    const snapshot = game.getSnapshot();
    expect(snapshot.dailyDate).toBe('2026-12-11');
    expect(snapshot.dailyPace.markerRatio).toBeCloseTo(300 / 612.4);
    game.physics.distance = 280;
    expect(game.getSnapshot().dailyPace.state).toBe('chasing');
  });

  it('首次、已通关与普通冒险/无尽/训练之间正确清除每日目标', () => {
    const game = gameHarness();
    game.startDailyChallenge(descriptor);
    expect(game.getSnapshot().dailyPace.state).toBe('first');
    recordDailyChallengeResult(game.save, descriptor, { ...score, completed: true, distance: 612.4 });
    game.restartRun();
    expect(game.getSnapshot().dailyPace.state).toBe('completed');
    game.startRun('adventure', 'manor', 1);
    expect(game.getSnapshot().dailyPace).toBeUndefined();
    game.startDailyChallenge(descriptor);
    game.startRun('endless', 'manor', 1);
    expect(game.getSnapshot().dailyPace).toBeUndefined();
    game.startDailyChallenge(descriptor);
    game.startPractice();
    expect(game.getSnapshot().dailyPace).toBeUndefined();
  });

  it('自选风貌用于冒险与无尽，每日挑战及其失败点复练保持经典场景', () => {
    const game = gameHarness();
    game.save.sceneryByWorld = { manor: 'rose-garden', caves: 'frozen-mine', stakes: 'aurora-peaks', trials: 'astral-temple' };
    game.startRun('adventure', 'manor', 1);
    expect(game.trackRenderer.setScenery).toHaveBeenLastCalledWith('rose-garden');
    game.startRun('endless', 'manor', 1);
    expect(game.trackRenderer.setScenery).toHaveBeenLastCalledWith('rose-garden');
    game.startPractice();
    expect(game.trackRenderer.setScenery).toHaveBeenLastCalledWith('original');
    game.startDailyChallenge(descriptor);
    expect(game.trackRenderer.setScenery).toHaveBeenLastCalledWith('original');
    game.screen = 'DEAD';
    game.pendingFailurePractice = new FailurePracticeSession({
      player: game.physics, elapsed: 0, trapClock: 0, segments: [], traps: [],
    }, 40);
    game.startFailurePractice();
    expect(game.trackRenderer.setScenery).toHaveBeenLastCalledWith('original');
    game.returnToFullRun();
    expect(game.trackRenderer.setScenery).toHaveBeenLastCalledWith('original');
    expect(game.getSnapshot().dailyDate).toBe(descriptor.dateKey);
  });
});
