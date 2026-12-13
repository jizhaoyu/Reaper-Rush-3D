import { getAdventureFinishDistance } from './starRating';
import type { SaveData, SkillLevels, WorldId } from './types';

export interface DailyChallengeDescriptor {
  dateKey: string;
  rulesVersion: 1;
  world: WorldId;
  stage: 2;
  seed: number;
  attackSeed: number;
  lengthMeters: 600;
  finishDistance: number;
}

export interface DailyChallengeScore {
  completed: boolean;
  distance: number;
  coins: number;
  stumbles: number;
  maxCombo: number;
}

export interface DailyChallengeRecord {
  descriptor: DailyChallengeDescriptor;
  best: DailyChallengeScore;
  attempts: number;
}

export interface DailyChallengeSave {
  records: Record<string, DailyChallengeRecord>;
  rewardedDates: string[];
}

export interface DailyChallengeSettlement {
  descriptor: DailyChallengeDescriptor;
  score: DailyChallengeScore;
  best: DailyChallengeScore;
  previousBest?: DailyChallengeScore;
  isNewBest: boolean;
  firstClearReward: number;
  walletCredit: number;
}

export const DAILY_SKILLS: SkillLevels = Object.freeze({
  doubleJump: 1,
  shield: 0,
  safetySpring: 0,
  magnet: 0,
  fastRecovery: 0,
});

const WORLD_ROTATION: readonly WorldId[] = ['manor', 'caves', 'stakes', 'trials'];
const ANCHOR_DATE = '2026-12-11';
const ANCHOR_MS = Date.parse(`${ANCHOR_DATE}T00:00:00Z`);
const DAY_MS = 86400000;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const MAX_WALLET = 9999999;
const MAX_SCORE_COUNT = 999999;
const MAX_ATTEMPTS = 999999999;
const RECORD_LIMIT = 30;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeNumber(value: unknown, max: number, integer = true): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, integer ? Math.floor(value) : value));
}

function isDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0) || 1;
}

function descriptorForDate(dateKey: string): DailyChallengeDescriptor {
  const daysSinceAnchor = Math.round((Date.parse(`${dateKey}T00:00:00Z`) - ANCHOR_MS) / DAY_MS);
  const worldIndex = ((daysSinceAnchor % WORLD_ROTATION.length) + WORLD_ROTATION.length) % WORLD_ROTATION.length;
  const seedText = `${dateKey}1`;
  return {
    dateKey,
    rulesVersion: 1,
    world: WORLD_ROTATION[worldIndex],
    stage: 2,
    seed: fnv1a(seedText),
    // A separate hash domain keeps attack consumption from perturbing the route stream.
    attackSeed: fnv1a(`${seedText}:attack`),
    lengthMeters: 600,
    finishDistance: getAdventureFinishDistance(600),
  };
}

/** The fixed UTC+8 offset is Shanghai civil time for the challenge calendar. */
export function getDailyChallenge(now = new Date()): DailyChallengeDescriptor {
  const shifted = new Date(now.getTime() + SHANGHAI_OFFSET_MS);
  const dateKey = Number.isFinite(shifted.getTime()) ? shifted.toISOString().slice(0, 10) : ANCHOR_DATE;
  return descriptorForDate(isDateKey(dateKey) ? dateKey : ANCHOR_DATE);
}

/** Mulberry32: each consumer owns its state, including independently seeded reaper attacks. */
export function createSeededRandom(seed: number): () => number {
  let state = (Number.isFinite(seed) ? seed >>> 0 : 0) || 0x6d2b79f5;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function sanitizeDescriptor(raw: unknown, dateKey: string): DailyChallengeDescriptor | null {
  if (!isObject(raw)) return null;
  const expected = descriptorForDate(dateKey);
  // Recompute identity rather than accepting edited seeds or a mismatched version under the same date.
  for (const field of Object.keys(expected) as (keyof DailyChallengeDescriptor)[]) {
    if (raw[field] !== expected[field]) return null;
  }
  return expected;
}

function sanitizeScore(raw: Record<string, unknown>, finishDistance: number): DailyChallengeScore {
  return {
    completed: raw.completed === true,
    distance: safeNumber(raw.distance, finishDistance, false),
    coins: safeNumber(raw.coins, MAX_SCORE_COUNT),
    stumbles: safeNumber(raw.stumbles, MAX_SCORE_COUNT),
    maxCombo: safeNumber(raw.maxCombo, MAX_SCORE_COUNT),
  };
}

function latestRecords(records: Record<string, DailyChallengeRecord>): Record<string, DailyChallengeRecord> {
  return Object.fromEntries(Object.entries(records).sort(([left], [right]) => right.localeCompare(left)).slice(0, RECORD_LIMIT));
}

/** O(n log n) on imported history; the returned playable history is capped at 30 dates. */
export function sanitizeDailyChallenges(raw: unknown): DailyChallengeSave {
  const source = isObject(raw) ? raw : {};
  const records: Record<string, DailyChallengeRecord> = {};
  if (isObject(source.records)) {
    for (const [dateKey, rawRecord] of Object.entries(source.records)) {
      if (!isDateKey(dateKey) || !isObject(rawRecord) || !isObject(rawRecord.best)) continue;
      const descriptor = sanitizeDescriptor(rawRecord.descriptor, dateKey);
      if (!descriptor) continue;
      records[dateKey] = {
        descriptor,
        best: sanitizeScore(rawRecord.best, descriptor.finishDistance),
        attempts: Math.max(1, safeNumber(rawRecord.attempts, MAX_ATTEMPTS)),
      };
    }
  }
  // Claims deliberately outlive the 30-date history, including compact storage fallbacks.
  const rewardedDates = Array.isArray(source.rewardedDates)
    ? Array.from(new Set(source.rewardedDates.filter(isDateKey))).sort()
    : [];
  return { records: latestRecords(records), rewardedDates };
}

export interface DailyScoreComparison {
  comparison: -1 | 0 | 1;
  metric: keyof DailyChallengeScore | null;
  /** Positive means an improvement, including fewer stumbles. */
  delta: number;
}

/** O(1). Settlement and player feedback share the first decisive ranked metric. */
export function compareDailyScores(score: DailyChallengeScore, previous: DailyChallengeScore): DailyScoreComparison {
  const differences: readonly [keyof DailyChallengeScore, number][] = [
    ['completed', Number(score.completed) - Number(previous.completed)],
    // Completed runs rank collection rather than their reported finish-line distance.
    ['distance', score.completed ? 0 : score.distance - previous.distance],
    ['coins', score.coins - previous.coins],
    ['stumbles', previous.stumbles - score.stumbles],
    ['maxCombo', score.maxCombo - previous.maxCombo],
  ];
  for (const [metric, delta] of differences) {
    if (delta !== 0) return { comparison: delta > 0 ? 1 : -1, metric, delta };
  }
  return { comparison: 0, metric: null, delta: 0 };
}

/** Only the daily archive and its one-time reward wallet credit belong to this settlement. */
export function recordDailyChallengeResult(
  save: SaveData,
  descriptor: DailyChallengeDescriptor,
  score: DailyChallengeScore
): DailyChallengeSettlement {
  const frozenDescriptor = isDateKey(descriptor.dateKey) ? sanitizeDescriptor(descriptor, descriptor.dateKey) : null;
  if (!frozenDescriptor) throw new Error('Invalid daily challenge descriptor');
  const daily = sanitizeDailyChallenges(save.dailyChallenges);
  const safeScore = sanitizeScore({ ...score }, frozenDescriptor.finishDistance);
  const previous = daily.records[frozenDescriptor.dateKey];
  const previousBest = previous ? { ...previous.best } : undefined;
  const isNewBest = !previousBest || compareDailyScores(safeScore, previousBest).comparison > 0;
  const best = isNewBest ? safeScore : previousBest!;
  daily.records[frozenDescriptor.dateKey] = {
    descriptor: { ...frozenDescriptor },
    best: { ...best },
    attempts: Math.min(MAX_ATTEMPTS, (previous?.attempts ?? 0) + 1),
  };
  daily.records = latestRecords(daily.records);

  const firstClearReward = safeScore.completed && !daily.rewardedDates.includes(frozenDescriptor.dateKey) ? 100 : 0;
  if (firstClearReward) {
    daily.rewardedDates.push(frozenDescriptor.dateKey);
    daily.rewardedDates.sort();
  }
  const walletBefore = safeNumber(save.skullies, MAX_WALLET);
  save.skullies = Math.min(MAX_WALLET, walletBefore + firstClearReward);
  save.dailyChallenges = daily;
  return {
    descriptor: { ...frozenDescriptor },
    score: { ...safeScore },
    best: { ...best },
    previousBest,
    isNewBest,
    firstClearReward,
    walletCredit: save.skullies - walletBefore,
  };
}
