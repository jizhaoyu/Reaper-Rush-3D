import {
  CONSUMABLE_CATALOG,
  CONSUMABLE_MAX_STACK,
  DEFAULT_CONSUMABLES,
  DEFAULT_USER_PREFERENCES,
  SAVE_STORAGE_KEY,
  SKILL_CATALOG,
  SKIN_CATALOG,
  createDefaultSave,
  getWorldStageCount,
} from './constants';
import { recordArchiveRun, sanitizeRunArchive } from './runArchive';
import { sanitizeDailyChallenges } from './dailyChallenge';
import { getSceneryForWorld } from '../world/sceneryCatalog';
import type {
  ConsumableCounts,
  ConsumableId,
  GraphicsQuality,
  RunSummary,
  SaveData,
  SkillId,
  SkinId,
  TouchControlsMode,
  UserPreferences,
  WorldId,
} from './types';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage ?? null;
    }
  } catch {
    // Browser privacy restrictions can throw while reading the property itself.
  }
  return null;
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(val)));
}

function clampUnit(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(0, Math.min(1, val));
}

function isTouchControlsMode(val: unknown): val is TouchControlsMode {
  return val === 'auto' || val === 'on' || val === 'off';
}

export function sanitizeConsumables(
  raw: unknown,
  fallback: ConsumableCounts = DEFAULT_CONSUMABLES
): ConsumableCounts {
  if (!isPlainObject(raw)) {
    return { ...fallback };
  }
  return {
    revive_totem: clampInt(raw.revive_totem, 0, CONSUMABLE_MAX_STACK, fallback.revive_totem),
    chrono_charm: clampInt(raw.chrono_charm, 0, CONSUMABLE_MAX_STACK, fallback.chrono_charm),
    rocket_start: clampInt(raw.rocket_start, 0, CONSUMABLE_MAX_STACK, fallback.rocket_start),
  };
}

export function sanitizeUserPreferences(
  raw: unknown,
  fallback: UserPreferences = DEFAULT_USER_PREFERENCES
): UserPreferences {
  if (!isPlainObject(raw)) {
    return { ...fallback };
  }
  return {
    bgmVolume: clampUnit(raw.bgmVolume, fallback.bgmVolume),
    sfxVolume: clampUnit(raw.sfxVolume, fallback.sfxVolume),
    cameraShake: typeof raw.cameraShake === 'boolean' ? raw.cameraShake : fallback.cameraShake,
    touchControls: isTouchControlsMode(raw.touchControls) ? raw.touchControls : fallback.touchControls,
    startCountdown: typeof raw.startCountdown === 'boolean' ? raw.startCountdown : fallback.startCountdown,
    showFps: typeof raw.showFps === 'boolean' ? raw.showFps : Boolean(fallback.showFps),
  };
}

const VALID_WORLDS: readonly WorldId[] = ['manor', 'caves', 'stakes', 'trials'];
const STAGE_STAR_KEY_RE = /^(manor|caves|stakes|trials)-([1-9]\d*)$/;

export function loadSaveData(storage: StorageLike | null = getDefaultStorage()): SaveData {
  const def = createDefaultSave();
  def.dailyChallenges = sanitizeDailyChallenges(def.dailyChallenges);
  if (!storage) return def;
  try {
    const raw = storage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return def;
    const parsedUnknown: unknown = JSON.parse(raw);
    if (!isPlainObject(parsedUnknown)) return def;
    const parsed = parsedUnknown as Partial<SaveData>;

    const validSkins = new Set<SkinId>(SKIN_CATALOG.map((s) => s.id));
    const unlockedSkins = Array.isArray(parsed.unlockedSkins)
      ? Array.from(new Set<SkinId>(['classic', ...parsed.unlockedSkins.filter((s): s is SkinId => validSkins.has(s as SkinId))]))
      : def.unlockedSkins;

    const equippedSkin: SkinId =
      typeof parsed.equippedSkin === 'string' && unlockedSkins.includes(parsed.equippedSkin as SkinId)
        ? (parsed.equippedSkin as SkinId)
        : 'classic';

    const skillsRaw = (isPlainObject(parsed.skills) ? parsed.skills : {}) as Partial<SaveData['skills']> & {
      chickenFlap?: number;
    };
    const legacyFlapLv = clampInt(skillsRaw.chickenFlap, 0, 3, 0);
    const refundSkullies = [0, 100, 320, 720][legacyFlapLv] ?? 0;
    const skills: SaveData['skills'] = {
      doubleJump: clampInt(skillsRaw.doubleJump, 1, 3, def.skills.doubleJump),
      shield: clampInt(skillsRaw.shield, 0, 3, def.skills.shield),
      safetySpring: clampInt(skillsRaw.safetySpring, 0, 3, def.skills.safetySpring),
      magnet: clampInt(skillsRaw.magnet, 0, 3, def.skills.magnet),
      fastRecovery: clampInt(skillsRaw.fastRecovery, 0, 3, def.skills.fastRecovery),
    };

    const rawUnlockedStages: Record<string, unknown> = isPlainObject(parsed.unlockedStageByWorld)
      ? parsed.unlockedStageByWorld
      : {};
    const rawBestEndless: Record<string, unknown> = isPlainObject(parsed.bestEndlessDistance)
      ? parsed.bestEndlessDistance
      : {};
    const unlockedStageByWorld: Record<WorldId, number> = { ...def.unlockedStageByWorld };
    const bestEndlessDistance: Record<WorldId, number> = { ...def.bestEndlessDistance };
    for (const w of VALID_WORLDS) {
      const stageCap = getWorldStageCount(w);
      unlockedStageByWorld[w] = clampInt(rawUnlockedStages[w], 1, stageCap + 1, def.unlockedStageByWorld[w]);
      if (w === 'trials') unlockedStageByWorld[w] = Math.max(stageCap, unlockedStageByWorld[w]);
      bestEndlessDistance[w] = clampInt(rawBestEndless[w], 0, 999999, 0);
    }

    const adventureStars: Record<string, number> = {};
    if (isPlainObject(parsed.adventureStars)) {
      for (const [k, v] of Object.entries(parsed.adventureStars)) {
        const match = STAGE_STAR_KEY_RE.exec(k);
        if (!match || Number(match[2]) > getWorldStageCount(match[1] as WorldId)) continue;
        const clamped = clampInt(v, 0, 3, 0);
        if (clamped > 0) {
          adventureStars[k] = clamped;
        }
      }
    }

    const unlockedEndlessWorlds: WorldId[] = Array.isArray(parsed.unlockedEndlessWorlds)
      ? Array.from(
          new Set<WorldId>([
            'manor',
            ...parsed.unlockedEndlessWorlds.filter((w): w is WorldId => VALID_WORLDS.includes(w as WorldId)),
          ])
        )
      : def.unlockedEndlessWorlds;

    let lastPlayed: SaveData['lastPlayed'];
    if (isPlainObject(parsed.lastPlayed)) {
      const lpMode = parsed.lastPlayed.mode === 'endless' ? 'endless' : 'adventure';
      const lpWorld = VALID_WORLDS.includes(parsed.lastPlayed.world as WorldId)
        ? (parsed.lastPlayed.world as WorldId)
        : 'manor';
      const maxUnlocked = Math.min(getWorldStageCount(lpWorld), unlockedStageByWorld[lpWorld] || 1);
      const lpStage = lpMode === 'endless' ? 1 : clampInt(parsed.lastPlayed.stage, 1, maxUnlocked, 1);
      lastPlayed = { mode: lpMode, world: lpWorld, stage: lpStage };
    }

    const graphicsQuality: GraphicsQuality = parsed.graphicsQuality === 'medium' ? 'medium' : 'high';
    const preferences = sanitizeUserPreferences(parsed.preferences, def.preferences);
    const consumables = sanitizeConsumables(parsed.consumables, def.consumables);
    const baseSkullies = clampInt(parsed.skullies, 0, 9999999, def.skullies);
    const sceneryByWorld: SaveData['sceneryByWorld'] = {};
    if (isPlainObject(parsed.sceneryByWorld)) {
      for (const world of VALID_WORLDS) {
        const id = parsed.sceneryByWorld[world];
        const scenery = getSceneryForWorld(world, typeof id === 'string' ? id : undefined);
        if (scenery) sceneryByWorld[world] = scenery.id;
      }
    }

    return {
      version: 1,
      skullies: Math.min(9999999, baseSkullies + refundSkullies),
      skills,
      unlockedSkins,
      equippedSkin,
      adventureStars,
      unlockedStageByWorld,
      unlockedEndlessWorlds,
      bestEndlessDistance,
      mildMode: Boolean(parsed.mildMode),
      muted: Boolean(parsed.muted),
      graphicsQuality,
      preferences,
      consumables,
      lastPlayed,
      runArchive: sanitizeRunArchive(parsed.runArchive),
      dailyChallenges: sanitizeDailyChallenges(parsed.dailyChallenges),
      sceneryByWorld,
      reducedScenery: parsed.reducedScenery === true,
    };
  } catch {
    return def;
  }
}

export function persistSaveData(data: SaveData, storage: StorageLike | null = getDefaultStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    // Optional navigation/history can be dropped, but claimed IDs must stay with the wallet to prevent duplicate rewards.
    try {
      const { lastPlayed: _omit, ...compact } = data;
      storage.setItem(SAVE_STORAGE_KEY, JSON.stringify({
        ...compact,
        runArchive: data.runArchive ? { ...data.runArchive, recentRuns: [] } : undefined,
        dailyChallenges: data.dailyChallenges ? { records: {}, rewardedDates: data.dailyChallenges.rewardedDates } : undefined,
      }));
      return true;
    } catch {
      return false;
    }
  }
}

export function resetSaveData(storage: StorageLike | null = getDefaultStorage()): SaveData {
  const def = createDefaultSave();
  def.dailyChallenges = sanitizeDailyChallenges(def.dailyChallenges);
  if (storage) {
    try {
      storage.removeItem(SAVE_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
    persistSaveData(def, storage);
  }
  return def;
}

export function updateUserPreferences(
  save: SaveData,
  patch: Partial<UserPreferences>,
  storage: StorageLike | null = getDefaultStorage()
): UserPreferences {
  const current = sanitizeUserPreferences(save.preferences);
  const next = sanitizeUserPreferences({ ...current, ...patch }, current);
  save.preferences = next;
  persistSaveData(save, storage);
  return next;
}

export function purchaseConsumable(
  save: SaveData,
  itemId: ConsumableId
): { ok: boolean; count: number; reason?: string } {
  const meta = CONSUMABLE_CATALOG.find((c) => c.id === itemId);
  if (!meta) {
    return { ok: false, count: 0, reason: '未知道具' };
  }
  const bag = sanitizeConsumables(save.consumables);
  const cur = bag[itemId];
  if (cur >= CONSUMABLE_MAX_STACK) {
    save.consumables = bag;
    return { ok: false, count: cur, reason: `最多可囤积 ${CONSUMABLE_MAX_STACK} 个` };
  }
  const wallet = clampInt(save.skullies, 0, 9999999, 0);
  save.skullies = wallet;
  if (wallet < meta.cost) {
    return { ok: false, count: cur, reason: `骷髅币不足（需要 ${meta.cost}）` };
  }
  save.skullies = wallet - meta.cost;
  bag[itemId] = cur + 1;
  save.consumables = bag;
  return { ok: true, count: bag[itemId] };
}

export function consumePocketItem(
  save: SaveData,
  itemId: ConsumableId,
  storage: StorageLike | null = getDefaultStorage()
): boolean {
  const bag = sanitizeConsumables(save.consumables);
  if (bag[itemId] <= 0) {
    save.consumables = bag;
    return false;
  }
  bag[itemId] -= 1;
  save.consumables = bag;
  persistSaveData(save, storage);
  return true;
}

export function getSkillNextCost(save: SaveData, skillId: SkillId): number | null {
  const meta = SKILL_CATALOG.find((s) => s.id === skillId);
  if (!meta) return null;
  const minLv = skillId === 'doubleJump' ? 1 : 0;
  const cur = clampInt(save.skills?.[skillId], minLv, 3, minLv);
  if (cur >= 3) return null;
  return meta.costs[cur];
}

export function purchaseSkillUpgrade(
  save: SaveData,
  skillId: SkillId
): { ok: boolean; reason?: string; newLevel: number } {
  const meta = SKILL_CATALOG.find((s) => s.id === skillId);
  if (!meta) {
    return { ok: false, reason: '无效技能', newLevel: 0 };
  }
  const minLv = skillId === 'doubleJump' ? 1 : 0;
  const cur = clampInt(save.skills[skillId], minLv, 3, minLv);
  save.skills[skillId] = cur;
  if (cur >= 3) {
    return { ok: false, reason: '已升至满级', newLevel: cur };
  }
  const cost = meta.costs[cur];
  const wallet = clampInt(save.skullies, 0, 9999999, 0);
  save.skullies = wallet;
  if (wallet < cost) {
    return { ok: false, reason: `骷髅币不足（需要 ${cost}）`, newLevel: cur };
  }
  save.skullies = wallet - cost;
  save.skills[skillId] = cur + 1;
  return { ok: true, newLevel: save.skills[skillId] };
}

export function purchaseOrEquipSkin(
  save: SaveData,
  skinId: SkinId
): { ok: boolean; purchased: boolean; reason?: string } {
  const meta = SKIN_CATALOG.find((s) => s.id === skinId);
  if (!meta) {
    return { ok: false, purchased: false, reason: '未知皮肤' };
  }
  if (save.unlockedSkins.includes(skinId)) {
    save.equippedSkin = skinId;
    return { ok: true, purchased: false };
  }
  const wallet = clampInt(save.skullies, 0, 9999999, 0);
  save.skullies = wallet;
  if (wallet < meta.cost) {
    return { ok: false, purchased: false, reason: `骷髅币不足（需要 ${meta.cost}）` };
  }
  save.skullies = wallet - meta.cost;
  save.unlockedSkins = Array.from(new Set<SkinId>([...save.unlockedSkins, skinId]));
  save.equippedSkin = skinId;
  return { ok: true, purchased: true };
}

export function recordRunResult(save: SaveData, summary: RunSummary): RunSummary {
  const safeWorld: WorldId = VALID_WORLDS.includes(summary.world) ? summary.world : 'manor';
  const maxStage = getWorldStageCount(safeWorld);
  const safeStage = clampInt(summary.stage, 1, maxStage, 1);
  const safeCollected = clampInt(summary.skulliesCollected, 0, 9999999, 0);
  const safeBonus = clampInt(summary.bonusSkullies, 0, 9999999, 0);
  const safeDistance = clampInt(summary.distance, 0, 999999, 0);
  const safeStars = clampInt(summary.starsEarned, 0, 3, 0);

  const totalEarned = Math.min(9999999, safeCollected + safeBonus);
  const currentWallet = clampInt(save.skullies, 0, 9999999, 0);
  save.skullies = Math.min(9999999, currentWallet + totalEarned);

  let isNewBest = false;
  let previousBestEndless = summary.previousBestEndless;
  if (summary.mode === 'adventure' && summary.victory) {
    const key = `${safeWorld}-${safeStage}`;
    const prevStars = clampInt(save.adventureStars[key], 0, 3, 0);
    if (safeStars > prevStars) {
      save.adventureStars[key] = safeStars;
    }
    const nextStage = Math.min(maxStage + 1, safeStage + 1);
    if (nextStage > clampInt(save.unlockedStageByWorld[safeWorld], 1, maxStage + 1, 1)) {
      save.unlockedStageByWorld[safeWorld] = nextStage;
    }
    if (!save.unlockedEndlessWorlds.includes(safeWorld)) {
      save.unlockedEndlessWorlds.push(safeWorld);
    }
    // Auto-advance lastPlayed to the next stage (or next world's stage 1 if final stage cleared!)
    if (safeStage < maxStage) {
      save.lastPlayed = { mode: 'adventure', world: safeWorld, stage: safeStage + 1 };
    } else if (safeWorld === 'manor') {
      save.lastPlayed = {
        mode: 'adventure',
        world: 'caves',
        stage: Math.min(getWorldStageCount('caves'), clampInt(save.unlockedStageByWorld.caves, 1, getWorldStageCount('caves') + 1, 1)),
      };
    } else if (safeWorld === 'caves') {
      save.lastPlayed = {
        mode: 'adventure',
        world: 'stakes',
        stage: Math.min(getWorldStageCount('stakes'), clampInt(save.unlockedStageByWorld.stakes, 1, getWorldStageCount('stakes') + 1, 1)),
      };
    } else if (safeWorld === 'stakes') {
      save.lastPlayed = { mode: 'adventure', world: 'trials', stage: 1 };
    } else {
      save.lastPlayed = { mode: 'adventure', world: 'trials', stage: maxStage };
    }
  } else if (summary.mode === 'adventure') {
    save.lastPlayed = { mode: 'adventure', world: safeWorld, stage: safeStage };
  } else if (summary.mode === 'endless') {
    save.lastPlayed = { mode: 'endless', world: safeWorld, stage: 1 };
    const prevBest = clampInt(save.bestEndlessDistance[safeWorld], 0, 999999, 0);
    previousBestEndless = summary.previousBestEndless ?? prevBest;
    if (safeDistance > prevBest) {
      save.bestEndlessDistance[safeWorld] = safeDistance;
      isNewBest = true;
    }
  }

  return recordArchiveRun(save, {
    ...summary,
    world: safeWorld,
    stage: safeStage,
    distance: safeDistance,
    skulliesCollected: safeCollected,
    bonusSkullies: safeBonus,
    walletCredit: save.skullies - currentWallet,
    starsEarned: safeStars,
    isNewBest,
    previousBestEndless,
  });
}

/** Resolve the smartest resume target for the Main Menu Quick-Play button. */
export function resolveQuickPlayTarget(save: SaveData): {
  mode: SaveData['lastPlayed'] extends undefined ? never : 'adventure' | 'endless';
  world: WorldId;
  stage: number;
} {
  if (save.lastPlayed) {
    const { mode, world, stage } = save.lastPlayed;
    if (mode === 'endless') {
      return { mode: 'endless', world, stage: 1 };
    }
    const maxUnlocked = Math.min(getWorldStageCount(world), save.unlockedStageByWorld[world] || 1);
    return { mode: 'adventure', world, stage: Math.max(1, Math.min(maxUnlocked, stage)) };
  }
  // Fallback for legacy saves without lastPlayed: pick most advanced unlocked world/stage
  const order: WorldId[] = ['stakes', 'caves', 'manor'];
  for (const w of order) {
    const u = save.unlockedStageByWorld[w] || 1;
    if (u > 1) {
      return { mode: 'adventure', world: w, stage: Math.min(getWorldStageCount(w), u) };
    }
  }
  return { mode: 'adventure', world: 'manor', stage: 1 };
}
