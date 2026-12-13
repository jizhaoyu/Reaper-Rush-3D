import type { AchievementId, RunArchive, RunRecord, RunSummary, SaveData, WorldId } from './types';
import { getWorldStageCount } from './worldProgression';

type ArchiveMetric = Exclude<keyof RunArchive, 'unlockedAchievements' | 'recentRuns'>;

interface RunAchievement {
  id: AchievementId;
  title: string;
  description: string;
  icon: string;
  metric: ArchiveMetric;
  target: number;
  reward: number;
}

export const RUN_ACHIEVEMENTS: readonly RunAchievement[] = [
  { id: 'first_clear', title: '逃出生天', description: '首次通关任意冒险关卡', icon: '🚪', metric: 'totalClears', target: 1, reward: 60 },
  { id: 'distance_1000', title: '千米逃亡', description: '正式游玩累计奔跑 1,000 米', icon: '👟', metric: 'totalDistance', target: 1000, reward: 120 },
  { id: 'coins_250', title: '金币猎手', description: '累计收集 250 枚赛道金币', icon: '🪙', metric: 'totalCoins', target: 250, reward: 100 },
  { id: 'combo_8', title: '特技连发', description: '单局最高连击达到 8 次', icon: '🔥', metric: 'bestCombo', target: 8, reward: 140 },
  { id: 'near_miss_15', title: '刀尖起舞', description: '累计完成 15 次极限擦肩', icon: '⚡', metric: 'totalNearMisses', target: 15, reward: 100 },
  { id: 'endless_500', title: '长夜奔袭', description: '任意无尽世界单局跑过 500 米', icon: '🌙', metric: 'bestEndlessDistance', target: 500, reward: 100 },
];

const ACHIEVEMENT_IDS = new Set<unknown>(RUN_ACHIEVEMENTS.map((achievement) => achievement.id));
const VALID_WORLDS: readonly WorldId[] = ['manor', 'caves', 'stakes', 'trials'];
const MAX_TOTAL = 999999999;
const MAX_WALLET = 9999999;
const MAX_RUN_VALUE = 999999;
const MAX_DATE_MS = 8640000000000000;
const HISTORY_LIMIT = 8;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeCount(value: unknown, max = MAX_TOTAL): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.floor(value)));
}

function sanitizeRecord(raw: unknown): RunRecord | null {
  if (!isObject(raw) || (raw.mode !== 'adventure' && raw.mode !== 'endless')) return null;
  if (!VALID_WORLDS.includes(raw.world as WorldId)) return null;
  if (typeof raw.finishedAt !== 'number' || !Number.isFinite(raw.finishedAt) || raw.finishedAt < 0) return null;
  const world = raw.world as WorldId;
  const victory = raw.mode === 'adventure' && raw.victory === true;
  return {
    mode: raw.mode,
    world,
    stage: raw.mode === 'endless' ? 1 : Math.max(1, safeCount(raw.stage, getWorldStageCount(world))),
    victory,
    distance: safeCount(raw.distance, MAX_RUN_VALUE),
    earnedSkullies: safeCount(raw.earnedSkullies, MAX_WALLET),
    maxCombo: safeCount(raw.maxCombo, MAX_RUN_VALUE),
    nearMissCount: safeCount(raw.nearMissCount, MAX_RUN_VALUE),
    starsEarned: victory ? safeCount(raw.starsEarned, 3) : 0,
    finishedAt: safeCount(raw.finishedAt, MAX_DATE_MS),
  };
}

/** Keep the archive optional in v1 saves and recover its fields independently of the economy. */
export function sanitizeRunArchive(raw: unknown): RunArchive {
  const source = isObject(raw) ? raw : {};
  const unlockedAchievements: AchievementId[] = [];
  if (Array.isArray(source.unlockedAchievements)) {
    for (const id of source.unlockedAchievements) {
      if (ACHIEVEMENT_IDS.has(id) && !unlockedAchievements.includes(id as AchievementId)) {
        unlockedAchievements.push(id as AchievementId);
      }
      if (unlockedAchievements.length === RUN_ACHIEVEMENTS.length) break;
    }
  }
  const recentRuns: RunRecord[] = [];
  if (Array.isArray(source.recentRuns)) {
    for (const rawRecord of source.recentRuns) {
      const record = sanitizeRecord(rawRecord);
      if (record) recentRuns.push(record);
      if (recentRuns.length === HISTORY_LIMIT) break;
    }
  }
  return {
    totalRuns: safeCount(source.totalRuns),
    totalDistance: safeCount(source.totalDistance),
    totalCoins: safeCount(source.totalCoins),
    totalClears: safeCount(source.totalClears),
    totalNearMisses: safeCount(source.totalNearMisses),
    bestCombo: safeCount(source.bestCombo, MAX_RUN_VALUE),
    bestEndlessDistance: safeCount(source.bestEndlessDistance, MAX_RUN_VALUE),
    unlockedAchievements,
    recentRuns,
  };
}

/** Called once per formal settlement, after the existing run rewards have been credited. */
export function recordArchiveRun(save: SaveData, summary: RunSummary, now = Date.now()): RunSummary {
  const archive = sanitizeRunArchive(save.runArchive);
  const distance = safeCount(summary.distance, MAX_RUN_VALUE);
  const maxCombo = safeCount(summary.maxCombo, MAX_RUN_VALUE);
  const nearMissCount = safeCount(summary.nearMissCount, MAX_RUN_VALUE);
  const coins = safeCount(summary.silverCoinsHit, MAX_RUN_VALUE) + safeCount(summary.goldCoinsHit, MAX_RUN_VALUE);
  archive.totalRuns = safeCount(archive.totalRuns + 1);
  archive.totalDistance = safeCount(archive.totalDistance + distance);
  archive.totalCoins = safeCount(archive.totalCoins + coins);
  archive.totalNearMisses = safeCount(archive.totalNearMisses + nearMissCount);
  archive.totalClears = safeCount(archive.totalClears + (summary.mode === 'adventure' && summary.victory ? 1 : 0));
  archive.bestCombo = Math.max(archive.bestCombo, maxCombo);
  if (summary.mode === 'endless') archive.bestEndlessDistance = Math.max(archive.bestEndlessDistance, distance);

  const newAchievements: AchievementId[] = [];
  let achievementBonus = 0;
  for (const achievement of RUN_ACHIEVEMENTS) {
    if (archive[achievement.metric] < achievement.target || archive.unlockedAchievements.includes(achievement.id)) continue;
    archive.unlockedAchievements.push(achievement.id);
    newAchievements.push(achievement.id);
    achievementBonus += achievement.reward;
  }
  // Claimed IDs and wallet updates share the same save write, so reopening the archive never pays twice.
  const walletBeforeAchievements = safeCount(save.skullies, MAX_WALLET);
  save.skullies = safeCount(walletBeforeAchievements + achievementBonus, MAX_WALLET);
  const baseCredit = summary.walletCredit === undefined
    ? safeCount(safeCount(summary.skulliesCollected, MAX_WALLET) + safeCount(summary.bonusSkullies, MAX_WALLET), MAX_WALLET)
    : safeCount(summary.walletCredit, MAX_WALLET);
  const walletCredit = safeCount(baseCredit + save.skullies - walletBeforeAchievements, MAX_WALLET);
  const record = sanitizeRecord({
    mode: summary.mode,
    world: summary.world,
    stage: summary.stage,
    victory: summary.victory,
    distance,
    earnedSkullies: walletCredit,
    maxCombo,
    nearMissCount,
    starsEarned: summary.starsEarned,
    finishedAt: safeCount(now, MAX_DATE_MS),
  });
  if (record) archive.recentRuns = [record, ...archive.recentRuns].slice(0, HISTORY_LIMIT);
  save.runArchive = archive;
  return { ...summary, achievementBonus, newAchievements, walletCredit };
}
