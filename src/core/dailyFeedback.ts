import { WORLD_META } from './constants';
import {
  compareDailyScores,
  sanitizeDailyChallenges,
  type DailyChallengeDescriptor,
  type DailyChallengeSettlement,
} from './dailyChallenge';

export interface DailyEntryStatus {
  title: string;
  detail: string;
  state: 'fresh' | 'attempted' | 'completed' | 'claimed';
}

export interface DailyResultFeedback {
  title: string;
  detail: string;
  tone: 'better' | 'behind' | 'equal' | 'first';
}

/** Read-only: retained reward claims still take priority after compact storage drops history. */
export function getDailyEntryStatus(descriptor: DailyChallengeDescriptor, raw: unknown): DailyEntryStatus {
  const daily = sanitizeDailyChallenges(raw);
  const title = `每日挑战 · ${WORLD_META[descriptor.world].name}`;
  const best = daily.records[descriptor.dateKey]?.best;
  if (daily.rewardedDates.includes(descriptor.dateKey)) {
    return { title, detail: '奖励已领取 · 再创最佳', state: 'claimed' };
  }
  if (best?.completed) return { title, detail: '已完成 · 首通 +100', state: 'completed' };
  if (best) return { title, detail: `最佳 ${best.distance.toFixed(1)} m · 继续挑战`, state: 'attempted' };
  return { title, detail: '统一技能 · 首通 +100', state: 'fresh' };
}

function distanceGapPhrase(verb: string, distance: number): string {
  // Preserve the 0.1 m boundary when subtraction introduces a floating-point tail.
  return distance < 0.1 - 1e-9 ? `${verb}不到 0.1 m` : `${verb} ${distance.toFixed(1)} m`;
}

export function getDailyResultFeedback(settlement: DailyChallengeSettlement): DailyResultFeedback {
  const { descriptor, score, previousBest } = settlement;
  const remaining = distanceGapPhrase('还差', Math.max(0, descriptor.finishDistance - score.distance));
  if (!previousBest) {
    return {
      title: '首次挑战记录已保存', tone: 'first',
      detail: score.completed
        ? '首次记录已保存；下次争取更多收集，并减少绊倒。'
        : `首次记录已保存；距离终点${remaining}，下次先冲过终点。`,
    };
  }

  const { comparison, metric, delta } = compareDailyScores(score, previousBest);
  if (comparison === 0) {
    return { title: '与个人最佳持平', tone: 'equal', detail: '决定成绩的项目全部持平；下次争取多收集 1 枚。' };
  }

  const better = comparison > 0;
  const amount = Math.abs(delta);
  let detail: string;
  switch (metric) {
    case 'completed':
      detail = better
        ? '本次完成挑战，超过此前未完成的记录；下次争取更多收集。'
        : `个人最佳已完成挑战；本次距离终点${remaining}。先冲过终点，再比较收集。`;
      break;
    case 'distance':
      detail = better
        ? `比上次最佳${distanceGapPhrase('多跑', amount)}；下次先冲过终点。`
        : `比个人最佳${distanceGapPhrase('少跑', amount)}；先超过 ${previousBest.distance.toFixed(1)} m，再比较收集。`;
      break;
    case 'coins':
      detail = better
        ? `比上次最佳多收集 ${amount} 枚；收集优先于绊倒和连击。`
        : `比个人最佳少收集 ${amount} 枚；先补足收集，再争取更少绊倒。`;
      break;
    case 'stumbles':
      detail = better
        ? `收集相同，比上次最佳少绊倒 ${amount} 次；下一次继续保持。`
        : `收集相同，比个人最佳多绊倒 ${amount} 次；先减少绊倒，再提高连击。`;
      break;
    case 'maxCombo':
      detail = `收集和绊倒相同，最高连击比个人最佳${better ? '多' : '少'} ${amount} 次；下次尝试连续衔接特技。`;
      break;
    default:
      // The comparison contract permits null only for equality, handled above.
      detail = '下次争取更多收集，并减少绊倒。';
  }
  return { title: better ? '刷新个人最佳' : '继续挑战个人最佳', detail, tone: better ? 'better' : 'behind' };
}
