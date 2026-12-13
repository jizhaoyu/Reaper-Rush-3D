import { sanitizeRunArchive } from './runArchive';
import { getWorldStageCount } from './worldProgression';
export { getWorldStageCount } from './worldProgression';
import type {
  ConsumableCounts,
  ConsumableId,
  DeathCause,
  PowerupKind,
  SaveData,
  SkillId,
  SkinId,
  TrapKind,
  UserPreferences,
  WorldId,
} from './types';

export const CONSUMABLE_MAX_STACK = 5;

export const DEFAULT_CONSUMABLES: ConsumableCounts = {
  revive_totem: 1,
  chrono_charm: 1,
  rocket_start: 1,
};

export interface ConsumableMeta {
  id: ConsumableId;
  name: string;
  hotkey: string;
  desc: string;
  icon: string;
  cost: number;
}

export const CONSUMABLE_CATALOG: ConsumableMeta[] = [
  {
    id: 'revive_totem',
    name: '不死复活图腾',
    hotkey: '自动生效',
    desc: '护盾/弹簧耗尽遭遇致命伤害时自动显灵复活并清场 2.4 秒无敌（每局至多触发 1 次）',
    icon: '💖',
    cost: 90,
  },
  {
    id: 'chrono_charm',
    name: '随身时空沙漏',
    hotkey: '按 1 / Q',
    desc: '在高压刀阵前随时触发 6 秒时空缓速（全部活动机关与滚石减速 56%），轻松看清破绽',
    icon: '⏳',
    cost: 55,
  },
  {
    id: 'rocket_start',
    name: '破障爆破手雷',
    hotkey: '按 2 / E',
    desc: '瞬间震碎前方 34 米内所有危险陷阱并+3💀/个，同时开启 2.8 秒无敌暴走冲锋',
    icon: '🚀',
    cost: 65,
  },
];

export const POWERUP_META: Record<
  PowerupKind,
  { name: string; icon: string; desc: string; hex: number }
> = {
  magnet: { name: '超级磁铁', icon: '🧲', desc: '8.5 秒内自动吸引附近的骷髅币', hex: 0x38d9ff },
  double_coins: { name: '黄金双倍', icon: '💰', desc: '10 秒内骷髅币基础收益翻倍', hex: 0xffe259 },
  fury_dash: { name: '狂暴冲刺', icon: '🔥', desc: '冲刺 4.5 秒，撞碎沿途障碍', hex: 0xff4c29 },
  shield_orb: { name: '圣光护盾球', icon: '🛡️', desc: '获得 1 层护盾，最多 2 层', hex: 0x62f5ff },
  chrono_hourglass: { name: '时空沙漏', icon: '⏳', desc: '6 秒内机关减速 56%', hex: 0x9b72ff },
  ghost_cloak: { name: '幽灵虚化斗篷', icon: '👻', desc: '5 秒内穿过陷阱，仍需跳过断桥', hex: 0x4ef5d6 },
  sky_wings: { name: '飞天羽翼', icon: '🪽', desc: '6 秒内缓降，可无限空中连跳', hex: 0xfff08a },
  shockwave_bomb: { name: '雷霆震荡波', icon: '💥', desc: '震碎前方 34 米内的机关', hex: 0xffa62b },
  spring_coil: { name: '救援弹簧', icon: '🌀', desc: '坠坑自救 +1 次，最多 4 次', hex: 0x9bf54b },
  combo_heart: { name: '连击之心', icon: '💗', desc: '8 秒内连击不超时，绊倒也能保住连击', hex: 0xff62ae },
  ward_bell: { name: '驱魂铃', icon: '🔔', desc: '震退死神，6 秒内反弹镰刀波', hex: 0x72a4ff },
  grip_boots: { name: '磐石战靴', icon: '🥾', desc: '恢复平衡，8 秒内免疫绊倒', hex: 0xff8155 },
};

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  bgmVolume: 0.72,
  sfxVolume: 1.0,
  cameraShake: true,
  touchControls: 'auto',
  startCountdown: true,
  showFps: false,
};

export const TRACK_WIDTH = 13.0;
export const TRACK_HALF_WIDTH = TRACK_WIDTH * 0.5;
export const PLAYER_MAX_X = 5.85;
export const TRACK_LANES = [-4.05, 0.0, 4.05] as const;
export const SEGMENT_LENGTH = 24;

export const PHYSICS = {
  FIXED_DT: 1 / 120,
  GRAVITY: 35.5,
  JUMP_VELOCITY: 13.8,
  DOUBLE_JUMP_BASE: 12.6,
  BIRD_FLAP_ADD_VY: 4.4,
  BIRD_FLAP_MIN_VY: 6.4,
  BIRD_FLAP_MAX_VY: 8.6,
  BIRD_FLAP_DURATION: 0.42,
  BIRD_FLAP_GRAVITY_SCALE: 0.64,
  JUMP_PAD_VELOCITY: 19.2,
  FAST_FALL_VELOCITY: -24.0,
  SLIDE_DURATION: 0.64,
  SLIDE_CLEARANCE_GRACE: 0.3,
  SLIDE_HEIGHT: 0.72,
  STAND_HEIGHT: 1.62,
  PLAYER_RADIUS: 0.36,
  LATERAL_ACCEL: 68.0,
  LATERAL_REVERSE_MULT: 2.35,
  LATERAL_MAX_SPEED: 14.8,
  LATERAL_DAMPING: 13.5,
  SHORT_HOP_GRAVITY_MULT: 1.78,
  COYOTE_TIME: 0.12,
  JUMP_BUFFER: 0.15,
  WALL_COYOTE_TIME: 0.14,
  WALL_RUN_MAX_TIME: 1.45,
  WALL_RUN_GRAVITY_SCALE: 0.22,
  WALL_CLIMB_ENTRY_VY: 4.8,
  WALL_CLIMB_HOLD_ACCEL: 3.3,
  WALL_CLIMB_MAX_Y: 4.5,
  WALL_MAX_CHAINS_PER_AIR: 2,
  WALL_BOUNCE_VX: 15.2,
  WALL_BOUNCE_VY: 12.2,
  GLIDE_MAX_FALL_SPEED: -3.1,
  GLIDER_GATE_DURATION: 4.2,
  BOOST_DURATION: 1.45,
  BOOST_MULTIPLIER: 1.24,
  MAGNET_ORB_DURATION: 8.5,
  DOUBLE_COINS_ORB_DURATION: 10.0,
  FURY_DASH_DURATION: 4.5,
  FURY_DASH_MULTIPLIER: 1.32,
  CHRONO_ORB_DURATION: 6.0,
  CHRONO_TRAP_TIME_SCALE: 0.44,
  GHOST_CLOAK_DURATION: 5.0,
  SKY_WINGS_DURATION: 6.0,
  SHOCKWAVE_RANGE_M: 34.0,
  SHOCKWAVE_BOOST_DURATION: 2.0,
  SHIELD_ORB_MAX_CHARGES: 2,
  SPRING_COIL_MAX_CHARGES: 4,
  COMBO_HEART_DURATION: 8,
  WARD_BELL_DURATION: 6,
  WARD_BELL_PUSHBACK_M: 4,
  GRIP_BOOTS_DURATION: 8,
  PIT_DEATH_Y: -5.4,
  BASE_RUN_SPEED: 12.4,
  MAX_RUN_SPEED: 20.8,
  ENDLESS_RAMP_DISTANCE: 850,
  ENDLESS_TIER_INTERVAL_M: 500,
  ENDLESS_MAX_SPEED: 23.8,
  ENDLESS_HARD_SPEED_CAP: 26.8,
};

export const ENDLESS_SPEED_PROFILE: Record<WorldId, { base: number; max: number }> = {
  manor: { base: 12.4, max: 22.8 },
  caves: { base: 13.0, max: 23.5 },
  stakes: { base: 13.6, max: 24.0 },
  trials: { base: 14.0, max: 24.6 },
};

export interface SkillMeta {
  id: SkillId;
  name: string;
  desc: string;
  icon: string;
  costs: [number, number, number]; // Lv1, Lv2, Lv3
}

export const SKILL_CATALOG: SkillMeta[] = [
  {
    id: 'doubleJump',
    name: '二段跳',
    desc: '空中再跃一次，二段跳后可再按空格/W展臂轻振一次翅膀微幅腾空；升级提高高度与空控',
    icon: '🦘',
    costs: [0, 120, 260],
  },
  {
    id: 'shield',
    name: '圣光护盾',
    desc: '抵挡一次致命机关并将其震碎；高级可随里程自动充能',
    icon: '🛡️',
    costs: [150, 300, 520],
  },
  {
    id: 'safetySpring',
    name: '安全弹簧',
    desc: '坠入深渊瞬间从脚底弹射回安全赛道，每级增加可用次数',
    icon: '🌀',
    costs: [140, 280, 480],
  },
  {
    id: 'magnet',
    name: '骷髅币磁铁',
    desc: '自动吸附附近银/金骷髅币，升级大幅扩大吸附半径',
    icon: '🧲',
    costs: [110, 240, 420],
  },
  {
    id: 'fastRecovery',
    name: '快速起身',
    desc: '缩短绊倒硬直并大幅减轻死神迫近惩罚',
    icon: '⚡',
    costs: [90, 200, 360],
  },
];

export interface SkinMeta {
  id: SkinId;
  name: string;
  tagline: string;
  cost: number;
  shirtHex: number;
  pantsHex: number;
  accentHex: number;
}

export const SKIN_CATALOG: SkinMeta[] = [
  {
    id: 'classic',
    name: '经典费雷德',
    tagline: '回收标白T + 牛仔裤，倒霉蛋本尊',
    cost: 0,
    shirtHex: 0xf2f4f7,
    pantsHex: 0x21458f,
    accentHex: 0xf26812,
  },
  {
    id: 'pirate',
    name: '海盗费雷德',
    tagline: '黑金骷髅三角帽 + 单眼罩 + 绯红腰带',
    cost: 180,
    shirtHex: 0xc9262c,
    pantsHex: 0x1d1b24,
    accentHex: 0xf5bf33,
  },
  {
    id: 'ninja',
    name: '忍者费雷德',
    tagline: '暗影面罩 + 绯红飘带 + 背后双太刀',
    cost: 320,
    shirtHex: 0x191d30,
    pantsHex: 0x121422,
    accentHex: 0xd91a2e,
  },
  {
    id: 'punk',
    name: '朋克费雷德',
    tagline: '荧光紫红莫西干鸡冠头 + 铆钉皮甲',
    cost: 480,
    shirtHex: 0x1d1a24,
    pantsHex: 0x3b1847,
    accentHex: 0xeb1fae,
  },
  {
    id: 'knight',
    name: '铁甲骑士费雷德',
    tagline: '精钢面甲头盔 + 猩红翎毛与披风',
    cost: 680,
    shirtHex: 0xbac4d4,
    pantsHex: 0x5d677a,
    accentHex: 0xc91c22,
  },
];

export const WORLD_META: Record<
  WorldId,
  { name: string; enName: string; desc: string; unlockCost: number; accent: string }
> = {
  manor: {
    name: '惊悚古堡',
    enName: 'Grizzly Manor',
    desc: '露天城垛与高耸哥特穹顶交替，圆锯、摆锤与地刺伺机而动',
    unlockCost: 0,
    accent: '#ff7b29',
  },
  caves: {
    name: '危险洞窟',
    enName: 'Danger Caves',
    desc: '露天火山裂谷与熔岩巨窟之上，喷火口、滚石、钟乳石密布',
    unlockCost: 160,
    accent: '#ff3d3d',
  },
  stakes: {
    name: '高空尖塔',
    enName: 'High Stakes',
    desc: '月夜哥特城堡屋脊，连环飞檐走壁、弩箭雨与高空滑翔峡谷',
    unlockCost: 300,
    accent: '#4cc9f0',
  },
  trials: {
    name: '秘境试炼',
    enName: 'Grim Trials',
    desc: '十四场机关试炼：铡刀、墙刺、光束、滚筒与冰火长廊逐步组合，直达终焉王座',
    unlockCost: 0,
    accent: '#2ce6a2',
  },
};

export const TRAP_DEATH_CAUSE: Record<TrapKind, DeathCause | null> = {
  sawblade: 'SLICED',
  mace: 'CRUSHED',
  spikes: 'IMPALED',
  falling_ceiling: 'CRUSHED',
  barrel: null, // 非必死：爆桶震飞减速并让死神大幅逼近
  boost_pad: null,
  jump_pad: null,
  low_beam: null, // 非必死：撞头眩晕绊倒，减速并让死神逼近
  flame_vent: 'BURNED',
  rolling_boulder: 'CRUSHED',
  stalactite: 'IMPALED',
  beartrap: null, // 非必死：夹脚弹跳绊倒，减速并让死神逼近
  crossbow: 'IMPALED',
  glider_gate: null,
  stumble_crate: null,
  guillotine: 'SLICED',
  wall_spike: 'IMPALED',
  laser_bar: 'BURNED',
  spiked_roller: 'CRUSHED',
};

export const SAVE_STORAGE_KEY = 'running_fred_save_v1';

export function createDefaultSave(): SaveData {
  return {
    version: 1,
    skullies: 80, // 贴心开局赠币，方便玩家体验商店
    skills: {
      doubleJump: 1,
      shield: 0,
      safetySpring: 0,
      magnet: 0,
      fastRecovery: 0,
    },
    unlockedSkins: ['classic'],
    equippedSkin: 'classic',
    adventureStars: {},
    unlockedStageByWorld: {
      manor: 1,
      caves: 1,
      stakes: 1,
      trials: getWorldStageCount('trials'), // 延续特色试炼直接开放选关的规则。
    },
    unlockedEndlessWorlds: ['manor', 'caves', 'stakes', 'trials'],
    bestEndlessDistance: {
      manor: 0,
      caves: 0,
      stakes: 0,
      trials: 0,
    },
    mildMode: false,
    muted: false,
    graphicsQuality: 'high',
    reducedScenery: false,
    preferences: { ...DEFAULT_USER_PREFERENCES },
    consumables: { ...DEFAULT_CONSUMABLES },
    runArchive: sanitizeRunArchive(undefined),
    dailyChallenges: { records: {}, rewardedDates: [] },
  };
}
