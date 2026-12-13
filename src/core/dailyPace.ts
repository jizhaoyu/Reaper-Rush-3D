import { sanitizeDailyChallenges, type DailyChallengeDescriptor, type DailyChallengeScore } from './dailyChallenge';
import type { SaveData } from './types';

export interface DailyPaceView {
  label: string;
  detail: string;
  markerRatio?: number;
  state: 'first' | 'chasing' | 'passed' | 'completed';
}

/** Snapshot once at run start: later settlement or imported saves cannot move a live target. */
export function captureDailyBest(save: SaveData, descriptor: DailyChallengeDescriptor | null): Readonly<DailyChallengeScore> | null {
  if (!descriptor) return null;
  const best = sanitizeDailyChallenges(save.dailyChallenges).records[descriptor.dateKey]?.best;
  return best ? Object.freeze({ ...best }) : null;
}

/** O(1) HUD projection; use unrounded physics distance for the strict crossing boundary. */
export function getDailyPace(
  best: Readonly<DailyChallengeScore> | null,
  current: DailyChallengeScore,
  finishDistance: number
): DailyPaceView {
  if (!best) {
    return {
      state: 'first',
      label: '建立今日个人最佳',
      detail: `距终点 ${Math.max(0, Math.ceil(finishDistance - current.distance))} m`,
    };
  }
  if (best.completed) {
    return {
      state: 'completed',
      label: '挑战通关最佳 · 优先多收集',
      detail: `收集 ${current.coins}/${best.coins + 1} 枚 · 绊倒 ${current.stumbles}（最佳 ${best.stumbles}） · 连击 ${current.maxCombo}（最佳 ${best.maxCombo}）`,
    };
  }
  const markerRatio = finishDistance > 0 ? Math.max(0, Math.min(1, best.distance / finishDistance)) : 0;
  if (current.distance > best.distance) {
    return {
      state: 'passed', markerRatio,
      label: '已超越今日最佳距离',
      detail: `继续冲向终点 · 还剩 ${Math.max(0, Math.ceil(finishDistance - current.distance))} m`,
    };
  }
  return {
    state: 'chasing', markerRatio,
    label: `今日最佳 ${best.distance.toFixed(1)} m`,
    detail: current.distance === best.distance
      ? '已追平，再向前一点即可超越'
      : `再跑 ${Math.ceil(best.distance - current.distance)} m 即可超越`,
  };
}
