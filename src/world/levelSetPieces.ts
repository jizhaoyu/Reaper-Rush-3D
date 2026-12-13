import { PLAYER_MAX_X, SEGMENT_LENGTH, TRACK_HALF_WIDTH, TRACK_LANES } from '../core/constants';
import type { CoinPlacement, FloorPattern, TrackSegmentSpec, TrapKind, TrapPlacement, WorldId } from '../core/types';
import { getAdventureLevel } from './levelBlueprints';

function laneCoinLine(
  prefix: string,
  laneIdx: 0 | 1 | 2,
  zList: number[],
  y = 0.95,
  goldLast = true
): CoinPlacement[] {
  return zList.map((zOffset, k) => ({
    id: `${prefix}-${k}`,
    x: TRACK_LANES[laneIdx],
    y,
    zOffset,
    gold: goldLast && k === zList.length - 1,
  }));
}

function wallRunArcCoins(prefix: string, side: 'left' | 'right', highBonus = false): CoinPlacement[] {
  const sideX = side === 'left' ? -(PLAYER_MAX_X - 0.35) : PLAYER_MAX_X - 0.35;
  const baseY = highBonus ? 3.25 : 2.15;
  const ampY = highBonus ? 1.85 : 1.75;
  return [0, 1, 2, 3, 4].map((k) => ({
    id: `${prefix}-${k}`,
    x: sideX,
    y: baseY + Math.sin((k / 4) * Math.PI) * ampY,
    zOffset: 4 + k * 4,
    gold: highBonus ? true : k === 2 || k === 4,
  }));
}

/** Cross-corridor diagonal coin bridge guiding L -> R (or R -> L) mid-air wall-kick chains! */
function pingPongCrossCoins(prefix: string, fromSide: 'left' | 'right'): CoinPlacement[] {
  const startX = fromSide === 'left' ? -(PLAYER_MAX_X - 0.4) : PLAYER_MAX_X - 0.4;
  const endX = -startX;
  return [0, 1, 2, 3, 4].map((k) => {
    const u = k / 4;
    return {
      id: `${prefix}-${k}`,
      x: startX + (endX - startX) * u,
      y: 3.1 + Math.sin(u * Math.PI) * 2.15,
      zOffset: 4 + k * 4,
      gold: true,
    };
  });
}

function gliderArcCoins(prefix: string, phase = 0): CoinPlacement[] {
  // Starts right inside the glider gate (z=2.5, y=1.35) and ascends smoothly to cruise altitude (y=3.15m)
  const zList = [2.5, 5.5, 9.0, 13.0, 17.0, 21.0];
  const yList = [1.35, 2.05, 2.75, 3.15, 3.20, 3.05];
  return zList.map((zOffset, k) => {
    const u = Math.min(1, k / 2);
    return {
      id: `${prefix}-${k}`,
      x: u * Math.sin(k * 0.85 + phase) * 2.6,
      y: yList[k],
      zOffset,
      gold: k >= 2,
    };
  });
}

function slideCueCoins(prefix: string, x: number, zCenter: number, goldCenter = false): CoinPlacement[] {
  return [
    { id: `${prefix}-s0`, x, y: 0.45, zOffset: zCenter - 1.8, gold: false },
    { id: `${prefix}-s1`, x, y: 0.45, zOffset: zCenter, gold: goldCenter },
    { id: `${prefix}-s2`, x, y: 0.45, zOffset: zCenter + 1.8, gold: false },
  ];
}

function rollerJumpArcCoins(prefix: string, x: number, zCenter: number): CoinPlacement[] {
  return [
    { id: `${prefix}-rj0`, x, y: 0.95, zOffset: zCenter - 3.2, gold: false },
    { id: `${prefix}-rj1`, x, y: 1.78, zOffset: zCenter - 1.5, gold: false },
    { id: `${prefix}-rj2`, x, y: 2.38, zOffset: zCenter, gold: true },
    { id: `${prefix}-rj3`, x, y: 1.78, zOffset: zCenter + 1.5, gold: false },
    { id: `${prefix}-rj4`, x, y: 0.95, zOffset: zCenter + 3.2, gold: false },
  ];
}

function jumpPadArcCoins(prefix: string, startX: number, endX: number, zPad: number): CoinPlacement[] {
  return [0, 1, 2, 3, 4].map((k) => {
    const u = k / 4;
    return {
      id: `${prefix}-jp-${k}`,
      x: startX + (endX - startX) * u,
      y: 1.35 + Math.sin(u * Math.PI) * 3.55,
      zOffset: zPad + 1.0 + k * 2.8,
      gold: k >= 1 && k <= 3,
    };
  });
}

type Lane = 0 | 1 | 2;
type HazardRecipe = readonly [kind: TrapKind, lane: Lane, z: number, phase?: number];
type BonusRoute = 'wall_left' | 'wall_right' | 'vault' | 'roller' | 'slide' | 'glide';
interface LandmarkRecipe {
  title: string;
  lane: Lane;
  hazards: readonly HazardRecipe[];
  floor?: FloorPattern;
  bonus?: BonusRoute;
}

const LANDMARK_INDICES = [4, 12, 24, 36] as const;

/** Each row is an authored four-act course, rather than a stage-number variant of one layout. */
const EXPANDED_COURSES: Readonly<Record<string, readonly LandmarkRecipe[]>> = {
  'manor-6': [
    { title: '🌒 月影迎宾廊 · 外沿避锯', lane: 2, hazards: [['sawblade', 0, 10]] },
    { title: '🪟 彩窗低拱 · 贴地寻金', lane: 1, hazards: [['low_beam', 1, 13]], bonus: 'slide' },
    { title: '🧱 半月缺廊 · 左壁秘宝', lane: 1, floor: 'gap_left', hazards: [['stumble_crate', 2, 15]], bonus: 'wall_left' },
    { title: '🏹 月影弹射台 · 右台越刺', lane: 1, hazards: [['spikes', 2, 16]], bonus: 'vault' },
  ],
  'manor-7': [
    { title: '🔔 双锤礼拜堂 · 中轴穿铃', lane: 1, hazards: [['mace', 0, 10, 0], ['mace', 2, 18, Math.PI]] },
    { title: '⛪ 祷告侧廊 · 左壁高金', lane: 1, hazards: [['spikes', 2, 14]], bonus: 'wall_left' },
    { title: '🕯️ 圣坛伏身门 · 梁下长线', lane: 0, hazards: [['low_beam', 1, 14]], bonus: 'slide' },
    { title: '⛓️ 对钟回响 · 右侧远离摆幅', lane: 2, hazards: [['mace', 0, 11], ['spikes', 0, 19]] },
  ],
  'manor-8': [
    { title: '💣 炽焰军械库 · 双桶夹道', lane: 1, hazards: [['barrel', 0, 10], ['barrel', 2, 17]] },
    { title: '🛡️ 铁砧装填间 · 左道避压', lane: 0, hazards: [['falling_ceiling', 1, 13]], bonus: 'wall_left' },
    { title: '⚙️ 铸刃观火台 · 右沿避锯', lane: 2, hazards: [['sawblade', 0, 10], ['barrel', 0, 18]] },
    { title: '🔥 军械库天井 · 侧台飞金', lane: 1, hazards: [['falling_ceiling', 0, 11], ['barrel', 2, 16]], bonus: 'vault' },
  ],
  'manor-9': [
    { title: '📚 锯齿藏书阁 · 左沿阅刃', lane: 0, hazards: [['sawblade', 2, 11], ['stumble_crate', 2, 18]] },
    { title: '🗝️ 禁书双桥 · 右架伏身', lane: 2, floor: 'gap_center', hazards: [['low_beam', 1, 13]], bonus: 'slide' },
    { title: '🪜 书架暗梯 · 右壁藏金', lane: 1, hazards: [['stumble_crate', 0, 10], ['stumble_crate', 2, 18]], bonus: 'wall_right' },
    { title: '📜 断页回廊 · 短桥避锯', lane: 0, floor: 'gap_right', hazards: [['sawblade', 1, 12]] },
  ],
  'manor-10': [
    { title: '👑 崩塌王座厅 · 右翼避冠', lane: 2, hazards: [['falling_ceiling', 1, 10], ['barrel', 0, 18]] },
    { title: '⛓️ 国王摆钟 · 左侧静线', lane: 0, hazards: [['mace', 2, 13]], bonus: 'wall_left' },
    { title: '🏛️ 裂柱双台 · 中道观崩', lane: 1, hazards: [['falling_ceiling', 0, 10], ['falling_ceiling', 2, 18]] },
    { title: '💥 王座密匣 · 右台越桶', lane: 1, hazards: [['barrel', 2, 16], ['mace', 0, 11]], bonus: 'vault' },
  ],
  'manor-11': [
    { title: '🌙 残月连廊 · 右沿掠锯', lane: 2, floor: 'gap_left', hazards: [['sawblade', 0, 11]], bonus: 'wall_left' },
    { title: '🧱 星光断阶 · 中桥两侧刺', lane: 1, floor: 'narrow_center', hazards: [['spikes', 0, 10], ['spikes', 2, 18]] },
    { title: '🌉 月牙双桥 · 左岸静行', lane: 0, floor: 'gap_center', hazards: [['spikes', 2, 14]] },
    { title: '✨ 残月回身台 · 右台跃金', lane: 1, floor: 'gap_left', hazards: [['spikes', 2, 16]], bonus: 'vault' },
  ],
  'manor-12': [
    { title: '🦇 不眠城门 · 左沿双刃', lane: 0, hazards: [['sawblade', 2, 10], ['barrel', 2, 18]] },
    { title: '🔔 午夜双钟 · 中道避锤', lane: 1, hazards: [['mace', 0, 10], ['mace', 2, 18, Math.PI]] },
    { title: '🕯️ 不眠密道 · 压顶伏身', lane: 2, hazards: [['falling_ceiling', 0, 10], ['low_beam', 1, 18]], bonus: 'slide' },
    { title: '🏰 最后城垛 · 中路与高壁', lane: 1, floor: 'gap_left', hazards: [['spikes', 2, 10], ['barrel', 2, 18]], bonus: 'wall_left' },
  ],
  'caves-6': [
    { title: '🌫️ 烟灰换气井 · 中轴穿火', lane: 1, hazards: [['flame_vent', 0, 10], ['flame_vent', 2, 18, Math.PI]] },
    { title: '🪤 矿工避难龛 · 右侧避夹', lane: 2, hazards: [['beartrap', 0, 10], ['beartrap', 1, 18]], bonus: 'wall_right' },
    { title: '🪵 换气横梁 · 低姿掠金', lane: 1, hazards: [['low_beam', 1, 13]], bonus: 'slide' },
    { title: '🔥 灰烬收束口 · 左道冷却线', lane: 0, hazards: [['flame_vent', 2, 11], ['beartrap', 2, 18]] },
  ],
  'caves-7': [
    { title: '💎 赤晶落石窟 · 中轴避落', lane: 1, hazards: [['stalactite', 0, 10], ['rolling_boulder', 2, 18]] },
    { title: '🪨 双石矿槽 · 右道留空', lane: 2, hazards: [['rolling_boulder', 0, 11], ['stalactite', 1, 18]] },
    { title: '🔻 水晶雨厅 · 双侧落晶', lane: 1, hazards: [['stalactite', 2, 10], ['stalactite', 0, 18]], bonus: 'wall_right' },
    { title: '⛏️ 落石回收台 · 左道观潮', lane: 0, hazards: [['rolling_boulder', 1, 12], ['beartrap', 2, 19]] },
  ],
  'caves-8': [
    { title: '🧨 爆裂采掘场 · 右道隔爆', lane: 2, hazards: [['barrel', 0, 10], ['rolling_boulder', 1, 18]] },
    { title: '🔥 熔渣装料台 · 中道双火', lane: 1, hazards: [['flame_vent', 0, 11], ['barrel', 2, 18]] },
    { title: '⛏️ 矿坑腾跃架 · 右台越桶', lane: 1, hazards: [['rolling_boulder', 0, 11], ['barrel', 2, 16]], bonus: 'vault' },
    { title: '🌋 采掘断堤 · 左路贴岩', lane: 0, floor: 'gap_right', hazards: [['flame_vent', 1, 11]], bonus: 'wall_right' },
  ],
  'caves-9': [
    { title: '🐍 地火蛇行道 · 左侧冷石', lane: 0, hazards: [['flame_vent', 1, 10], ['beartrap', 2, 18]] },
    { title: '🪵 蛇腹低廊 · 梁下通风', lane: 2, hazards: [['low_beam', 1, 14]], bonus: 'slide' },
    { title: '🔥 双焰蛇眼 · 中轴不换道', lane: 1, hazards: [['flame_vent', 0, 10, 0], ['flame_vent', 2, 18, Math.PI]] },
    { title: '🪤 蛇尾夹廊 · 右壁秘匣', lane: 1, hazards: [['beartrap', 0, 11], ['flame_vent', 0, 18]], bonus: 'wall_right' },
  ],
  'caves-10': [
    { title: '🪨 断层钟乳桥 · 中梁避石', lane: 1, floor: 'gap_left', hazards: [['rolling_boulder', 2, 13]], bonus: 'wall_left' },
    { title: '🔻 裂顶双岸 · 右岸落晶', lane: 2, floor: 'gap_center', hazards: [['stalactite', 0, 12]] },
    { title: '🌉 断层石脊 · 双侧落石', lane: 1, floor: 'narrow_center', hazards: [['stalactite', 0, 10], ['stalactite', 2, 18]] },
    { title: '💎 钟乳回音岸 · 左岸长金', lane: 0, floor: 'gap_right', hazards: [['rolling_boulder', 1, 12]] },
  ],
  'caves-11': [
    { title: '🔥 熔核升降厅 · 中轴换气', lane: 1, hazards: [['stalactite', 0, 10], ['flame_vent', 2, 18]] },
    { title: '⛓️ 货梯配重室 · 左路离锤', lane: 0, hazards: [['mace', 2, 12]], bonus: 'wall_left' },
    { title: '🔻 升降井落晶 · 双侧封顶', lane: 1, hazards: [['stalactite', 0, 11], ['stalactite', 2, 19]] },
    { title: '🌋 熔核排气台 · 右路冷岩', lane: 2, hazards: [['flame_vent', 0, 10], ['mace', 0, 18]] },
  ],
  'caves-12': [
    { title: '🌑 余烬门前 · 中轴滚火', lane: 1, hazards: [['rolling_boulder', 0, 11], ['flame_vent', 2, 18]] },
    { title: '💥 深渊矿仓 · 左路观崩', lane: 0, hazards: [['stalactite', 1, 10], ['barrel', 2, 18]], bonus: 'wall_left' },
    { title: '🪤 余烬伏流廊 · 夹阵中线', lane: 1, hazards: [['beartrap', 0, 10], ['flame_vent', 2, 18]], bonus: 'wall_right' },
    { title: '🔥 深渊余烬桥 · 中路跃桶', lane: 1, floor: 'gap_left', hazards: [['stalactite', 2, 10], ['barrel', 2, 16]], bonus: 'vault' },
  ],
  'stakes-6': [
    { title: '🪽 飞翼中继站 · 起风首跳', lane: 1, floor: 'glider_chasm', hazards: [], bonus: 'glide' },
    { title: '🏳️ 中继低门 · 梁下航标', lane: 1, hazards: [['low_beam', 1, 13]], bonus: 'slide' },
    { title: '🪁 风帆补给台 · 右台抛金', lane: 1, hazards: [['spikes', 2, 16]], bonus: 'vault' },
    { title: '☁️ 飞翼归航点 · 左旋金弧', lane: 0, floor: 'glider_chasm', hazards: [], bonus: 'glide' },
  ],
  'stakes-7': [
    { title: '🏹 连弩云桥 · 伏身首轮', lane: 1, hazards: [['crossbow', 0, 12]], bonus: 'slide' },
    { title: '🪽 箭楼风眼 · 右旋航线', lane: 2, floor: 'glider_chasm', hazards: [], bonus: 'glide' },
    { title: '⚙️ 云桥飞锯 · 左沿留步', lane: 0, floor: 'gap_right', hazards: [['sawblade', 1, 12]] },
    { title: '🏹 连弩回城门 · 双弩同向', lane: 2, hazards: [['crossbow', 0, 10], ['crossbow', 0, 18, Math.PI]], bonus: 'slide' },
  ],
  'stakes-8': [
    { title: '⛓️ 摆锤风切谷 · 中线穿风', lane: 1, hazards: [['mace', 0, 10], ['mace', 2, 18, Math.PI]], bonus: 'wall_right' },
    { title: '🪽 风切升流 · 左翼出谷', lane: 0, floor: 'glider_chasm', hazards: [], bonus: 'glide' },
    { title: '🔺 风尾刺桥 · 中桥两侧尖', lane: 1, floor: 'narrow_center', hazards: [['spikes', 0, 10], ['spikes', 2, 18]] },
    { title: '🌬️ 风切回廊 · 右台跃刺', lane: 1, hazards: [['mace', 0, 11], ['spikes', 2, 16]], bonus: 'vault' },
  ],
  'stakes-9': [
    { title: '🔭 齿轮观星台 · 左沿避锯', lane: 0, hazards: [['sawblade', 2, 10], ['falling_ceiling', 2, 18]] },
    { title: '🌠 星盘低环 · 伏身过轨', lane: 1, floor: 'narrow_center', hazards: [['low_beam', 1, 13]], bonus: 'slide' },
    { title: '⚙️ 观星机翼 · 右壁秘金', lane: 1, hazards: [['falling_ceiling', 0, 12]], bonus: 'wall_right' },
    { title: '🌌 星图断桥 · 右沿旋刃', lane: 2, floor: 'gap_left', hazards: [['sawblade', 0, 12]] },
  ],
  'stakes-10': [
    { title: '🌅 破晓断塔 · 弩门低行', lane: 0, hazards: [['crossbow', 2, 13]], bonus: 'slide' },
    { title: '💣 晨曦火药台 · 中路夹桶', lane: 1, hazards: [['barrel', 0, 10], ['barrel', 2, 18]] },
    { title: '🏹 断塔双岸 · 右岸掠箭', lane: 2, floor: 'gap_center', hazards: [['crossbow', 0, 12]], bonus: 'slide' },
    { title: '🪁 破晓抛射台 · 侧台越桶', lane: 1, floor: 'gap_left', hazards: [['barrel', 2, 16]], bonus: 'vault' },
  ],
  'stakes-11': [
    { title: '🪽 翼影天梯 · 右旋升空', lane: 2, floor: 'glider_chasm', hazards: [], bonus: 'glide' },
    { title: '🏹 翼影低檐 · 弩箭伏身', lane: 1, hazards: [['crossbow', 2, 14]], bonus: 'slide' },
    { title: '⛓️ 天梯悬钟 · 中路双锤', lane: 1, floor: 'gap_left', hazards: [['mace', 2, 12]], bonus: 'wall_left' },
    { title: '⚙️ 翼影落脚台 · 左沿避锯', lane: 0, hazards: [['sawblade', 2, 11], ['mace', 2, 18]] },
  ],
  'stakes-12': [
    { title: '🏹 苍穹追猎门 · 弩箭与低梁', lane: 2, hazards: [['crossbow', 0, 10], ['low_beam', 1, 18]], bonus: 'slide' },
    { title: '🪽 猎鹰风道 · 中心起翼', lane: 1, floor: 'glider_chasm', hazards: [], bonus: 'glide' },
    { title: '💥 追猎火药库 · 左路避冠', lane: 0, hazards: [['falling_ceiling', 1, 10], ['barrel', 2, 18]], bonus: 'wall_left' },
    { title: '🌄 苍穹终猎台 · 右沿锯锤', lane: 2, floor: 'gap_left', hazards: [['sawblade', 0, 10], ['mace', 0, 18]] },
  ],
  'trials-8': [
    { title: '⚔️ 铡刃复调厅 · 双侧启奏', lane: 1, hazards: [['guillotine', 0, 10], ['guillotine', 2, 18, Math.PI]] },
    { title: '🎼 复调低声部 · 伏身长音', lane: 0, hazards: [['low_beam', 1, 14]], bonus: 'slide' },
    { title: '🪜 铡廊高声部 · 右台飞越', lane: 1, hazards: [['guillotine', 0, 10]], bonus: 'vault' },
    { title: '🔔 复调终止式 · 左路避刃', lane: 0, floor: 'gap_right', hazards: [['guillotine', 1, 12]], bonus: 'wall_right' },
  ],
  'trials-9': [
    { title: '🪞 镜壁穿梭阵 · 中路看刺', lane: 1, hazards: [['wall_spike', 0, 10], ['mace', 2, 18]] },
    { title: '💠 镜面转光台 · 中轴避束', lane: 1, hazards: [['laser_bar', 0, 11], ['laser_bar', 2, 18, Math.PI]] },
    { title: '🧱 镜廊断岸 · 左壁奖赏', lane: 1, floor: 'gap_right', hazards: [['wall_spike', 2, 13]], bonus: 'wall_left' },
    { title: '⛓️ 穿镜回响 · 右路锤光', lane: 2, hazards: [['mace', 0, 10], ['laser_bar', 0, 18]] },
  ],
  'trials-10': [
    { title: '☀️ 光轮交错台 · 中线避光', lane: 1, hazards: [['laser_bar', 0, 10], ['spikes', 2, 18]] },
    { title: '⚙️ 光轮低浪 · 跳过滚筒', lane: 1, hazards: [['spiked_roller', 1, 14]], bonus: 'roller' },
    { title: '🔺 双光刺廊 · 右道静线', lane: 2, floor: 'gap_left', hazards: [['laser_bar', 0, 11], ['spikes', 1, 18]] },
    { title: '🌟 光轮回转室 · 双束中金', lane: 1, hazards: [['laser_bar', 0, 11], ['laser_bar', 2, 19]], bonus: 'wall_right' },
  ],
  'trials-11': [
    { title: '🔥 熔刃坠落窟 · 中线避焰', lane: 1, hazards: [['flame_vent', 0, 10], ['guillotine', 2, 18]] },
    { title: '🔻 熔刃石雨 · 右侧离落点', lane: 2, hazards: [['stalactite', 0, 10], ['rolling_boulder', 1, 18]] },
    { title: '⚔️ 坠窟铡门 · 中轴双刃', lane: 1, hazards: [['guillotine', 0, 11], ['guillotine', 2, 19]], bonus: 'wall_left' },
    { title: '🌋 熔刃余温 · 左路观崩', lane: 0, hazards: [['stalactite', 1, 10], ['flame_vent', 2, 18]], bonus: 'wall_right' },
  ],
  'trials-12': [
    { title: '🪽 风翼断空城 · 左旋渡云', lane: 0, floor: 'glider_chasm', hazards: [], bonus: 'glide' },
    { title: '🧱 断空刺壁 · 中线通行', lane: 1, floor: 'gap_left', hazards: [['wall_spike', 0, 12]], bonus: 'wall_right' },
    { title: '🏹 断空伏箭门 · 低姿寻金', lane: 0, hazards: [['crossbow', 2, 13]], bonus: 'slide' },
    { title: '💠 风翼终光台 · 中轴双光', lane: 1, hazards: [['laser_bar', 0, 10], ['laser_bar', 2, 18]], bonus: 'wall_left' },
  ],
  'trials-13': [
    { title: '⚔️ 四象青龙台 · 双铡中线', lane: 1, hazards: [['guillotine', 0, 10], ['laser_bar', 2, 18]] },
    { title: '🧱 四象白虎壁 · 左壁高金', lane: 1, hazards: [['wall_spike', 2, 11], ['guillotine', 0, 18]], bonus: 'wall_left' },
    { title: '⚙️ 四象玄武轮 · 低轮跃金', lane: 1, hazards: [['spiked_roller', 1, 13]], bonus: 'roller' },
    { title: '☀️ 四象朱雀门 · 中路双光', lane: 1, floor: 'gap_left', hazards: [['laser_bar', 0, 10], ['wall_spike', 2, 18]], bonus: 'wall_left' },
  ],
  'trials-14': [
    { title: '💀 终焉狂奔序曲 · 铡顶中轴', lane: 1, hazards: [['guillotine', 0, 10], ['stalactite', 2, 18]] },
    { title: '🔥 终焉熔光室 · 左路冷线', lane: 0, hazards: [['flame_vent', 2, 10], ['laser_bar', 2, 18]], bonus: 'wall_left' },
    { title: '🪽 终焉离地之翼 · 右旋绝空', lane: 2, floor: 'glider_chasm', hazards: [], bonus: 'glide' },
    { title: '⚙️ 终焉最后滚轮 · 金弧越轮', lane: 1, hazards: [['wall_spike', 0, 10], ['spiked_roller', 1, 16]], bonus: 'roller' },
  ],
};

function recipeTrap(prefix: string, [kind, lane, zOffset, phase = 0]: HazardRecipe, index: number): TrapPlacement {
  const wallMounted = kind === 'crossbow' || kind === 'wall_spike';
  return {
    id: `${prefix}-${index}`, kind,
    x: kind === 'low_beam' ? 0 : wallMounted ? (lane === 0 ? -TRACK_HALF_WIDTH : TRACK_HALF_WIDTH) : TRACK_LANES[lane],
    y: kind === 'mace' ? 4.45 : kind === 'falling_ceiling' || kind === 'stalactite' ? 5.1 :
      kind === 'wall_spike' ? 2.65 : kind === 'low_beam' || kind === 'sawblade' ? 1.05 : 0,
    zOffset, phase,
    ...(kind === 'low_beam' ? { span: TRACK_HALF_WIDTH } : {}),
  };
}

function buildExpandedSetPiece(
  world: WorldId, stage: number, idx: number, zStart: number, hasRoof: boolean
): TrackSegmentSpec | null {
  const key = `${world}-${stage}`;
  const course = EXPANDED_COURSES[key];
  if (!course) return null;
  const slot = LANDMARK_INDICES.findIndex((index) => index === idx);
  const approachSlot = LANDMARK_INDICES.findIndex((index) => index - 1 === idx);
  if (slot < 0 && approachSlot < 0) return null;

  const base: TrackSegmentSpec = {
    index: idx, world, zStart, length: SEGMENT_LENGTH, floor: 'solid',
    hasLeftWall: hasRoof, hasRightWall: hasRoof, hasRoof, traps: [], coins: [],
  };
  if (approachSlot >= 0) {
    // A full grounded segment provides steering time and a readable glider/jump approach.
    base.coins = laneCoinLine(`spc-${key}-${idx}-approach`, course[approachSlot].lane, [5, 10, 15, 20], 0.95, false);
    return base;
  }

  const recipe = course[slot];
  const prefix = `sp-${key}-${idx}`;
  base.floor = recipe.floor ?? 'solid';
  base.setPieceTitle = recipe.title;
  base.isGatehouse = true;
  base.traps = recipe.hazards.map((hazard, i) => recipeTrap(prefix, hazard, i));
  base.hasLeftWall ||= recipe.bonus === 'wall_left';
  base.hasRightWall ||= recipe.bonus === 'wall_right';
  if (base.traps.some((trap) => trap.kind === 'crossbow' || trap.kind === 'wall_spike')) {
    base.hasLeftWall = true;
    base.hasRightWall = true;
  }

  // Moving saws ignore their placement lane. Route coins outside their complete live sweep,
  // including Fred's collision radius, rather than advertising an unsafe static lane.
  const safeX = base.traps.some((trap) => trap.kind === 'sawblade') && recipe.lane !== 1
    ? Math.sign(TRACK_LANES[recipe.lane]) * (PLAYER_MAX_X - 0.3)
    : TRACK_LANES[recipe.lane];
  base.coins = laneCoinLine(`spc-${key}-${idx}-route`, recipe.lane, [5, 9, 15, 20])
    .map((coin) => ({ ...coin, x: safeX }));

  if (recipe.bonus === 'slide') {
    const row = base.traps.find((trap) => trap.kind === 'low_beam' || trap.kind === 'crossbow')!;
    // Keep the entire route low: full-width arrows and beams never advertise standing coins.
    base.coins = laneCoinLine(`spc-${key}-${idx}-low`, recipe.lane, [5, 9, 15, 20], 0.45);
    base.coins.push(...slideCueCoins(`spc-${key}-${idx}-cue`, safeX, row.zOffset, true));
  } else if (recipe.bonus === 'wall_left' || recipe.bonus === 'wall_right') {
    const side = recipe.bonus === 'wall_left' ? 'left' : 'right';
    base.coins.push(...wallRunArcCoins(`spc-${key}-${idx}-wall`, side, true));
  } else if (recipe.bonus === 'vault') {
    const bonusLane: Lane = recipe.lane === 2 ? 0 : 2;
    const x = TRACK_LANES[bonusLane];
    base.traps.push({ id: `${prefix}-spring`, kind: 'jump_pad', x, y: 0.05, zOffset: 8, phase: 0 });
    base.coins.push(...jumpPadArcCoins(`spc-${key}-${idx}-vault`, x, x, 8));
  } else if (recipe.bonus === 'roller') {
    const roller = base.traps.find((trap) => trap.kind === 'spiked_roller')!;
    base.coins = [
      { id: `spc-${key}-${idx}-entry`, x: safeX, y: 0.95, zOffset: 5, gold: false },
      ...rollerJumpArcCoins(`spc-${key}-${idx}-jump`, safeX, roller.zOffset),
      { id: `spc-${key}-${idx}-exit`, x: safeX, y: 0.95, zOffset: 21, gold: true },
    ];
  } else if (recipe.bonus === 'glide') {
    // Blueprint imports no set-piece code; querying it here preserves the roof contract without a cycle.
    if (hasRoof || getAdventureLevel(world, stage)?.roofMode !== 'open') return null;
    base.hasLeftWall = false;
    base.hasRightWall = false;
    base.traps.push({ id: `${prefix}-wing`, kind: 'glider_gate', x: 0, y: 0, zOffset: 2.5, phase: 0 });
    base.coins = gliderArcCoins(`spc-${key}-${idx}-flight`, recipe.lane * 1.1);
  }
  return base;
}

/**
 * Hand-crafted signature Set-Pieces across all four Adventure worlds:
 *  - Stages 1-3: Ground/single-wall safe route + soaring upper high-wall gold-skully bonus arcs (y=3.2..5.1m)
 *  - Stages 4-5: Paired 2-segment 48m L<->R Ping-Pong High-Wall Set-Pieces & marquee gauntlet finales!
 * Every returned segment strictly respects its stage's roofMode & passes validateSegmentReachability().
 */
export function buildSignatureSetPiece(
  world: WorldId,
  stage: number,
  idx: number,
  zStart: number,
  hasRoof: boolean
): TrackSegmentSpec | null {
  const key = `${world}-${stage}`;
  const expanded = buildExpandedSetPiece(world, stage, idx, zStart, hasRoof);
  if (expanded) return expanded;

  // ==================== 1. manor-1: 古堡前厅 (Open-air tutorial rhythm) ====================
  if (key === 'manor-1') {
    if (idx === 2) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🏰 古堡城垛 · 低梁滑铲与加速热身',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 8, phase: 0, span: TRACK_HALF_WIDTH },
          { id: `sp-${key}-${idx}-1`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 17, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: 0, y: 0.45, zOffset: 6, gold: false },
          { id: `spc-${idx}-1`, x: 0, y: 0.45, zOffset: 8, gold: false },
          { id: `spc-${idx}-2`, x: 0, y: 0.45, zOffset: 10, gold: false },
          { id: `spc-${idx}-mid`, x: 0, y: 0.95, zOffset: 13.5, gold: false },
          { id: `spc-${idx}-3`, x: 0, y: 1.0, zOffset: 17, gold: true },
        ],
      };
    }
    if (idx === 4) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        setPieceTitle: '⚙️ 城垛锯阵 · 左右变道闪避',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'sawblade', x: TRACK_LANES[0], y: 1.05, zOffset: 9, phase: 0.4 },
          { id: `sp-${key}-${idx}-1`, kind: 'stumble_crate', x: TRACK_LANES[1], y: 0, zOffset: 17, phase: 0 },
        ],
        coins: laneCoinLine(`spc-${idx}`, 2, [5, 10, 15, 20]),
      };
    }
    if (idx === 6) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_left',
        hasLeftWall: true,
        hasRightWall: false,
        hasRoof: false,
        setPieceTitle: '🧱 古堡断壁 · 左侧飞檐或右道通行',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'boost_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 18, phase: 0 },
        ],
        coins: [
          ...wallRunArcCoins(`spc-${idx}-w`, 'left'),
          ...laneCoinLine(`spc-${idx}-r`, 2, [7, 13, 18], 0.95, true),
        ],
      };
    }
    if (idx === 13) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_center',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🌉 内堡双桥 · 门楼跃过尖刺深渊',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'jump_pad', x: TRACK_LANES[0], y: 0.05, zOffset: 6.5, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'spikes', x: TRACK_LANES[0], y: 0, zOffset: 12.5, phase: 0.3 },
          { id: `sp-${key}-${idx}-2`, kind: 'stumble_crate', x: TRACK_LANES[2], y: 0, zOffset: 12.0, phase: 0 },
          { id: `sp-${key}-${idx}-3`, kind: 'boost_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 18.5, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-pre`, x: TRACK_LANES[0], y: 0.95, zOffset: 4.5, gold: false },
          { id: `spc-${idx}-j0`, x: TRACK_LANES[0], y: 2.65, zOffset: 9.5, gold: false },
          { id: `spc-${idx}-j1`, x: TRACK_LANES[0], y: 4.55, zOffset: 12.5, gold: true },
          { id: `spc-${idx}-j2`, x: TRACK_LANES[0], y: 2.95, zOffset: 15.8, gold: true },
          { id: `spc-${idx}-r0`, x: TRACK_LANES[2], y: 0.95, zOffset: 6.5, gold: false },
          { id: `spc-${idx}-r1`, x: TRACK_LANES[2], y: 0.95, zOffset: 18.5, gold: true },
        ],
      };
    }
  }

  // ==================== 1b. manor-2: 摆锤长廊 (Mace gallery + high-wall gold bonus route!) ====================
  if (key === 'manor-2') {
    if (idx === 3) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '⛓️ 摆锤长廊 · 底层穿锤或高墙吃金秘道',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'mace', x: TRACK_LANES[0], y: 4.45, zOffset: 8, phase: 0.0 },
          { id: `sp-${key}-${idx}-1`, kind: 'spikes', x: TRACK_LANES[2], y: 0, zOffset: 16, phase: 0.6 },
        ],
        coins: [
          ...wallRunArcCoins(`spc-${idx}-hi`, 'right', true),
          ...laneCoinLine(`spc-${idx}-lo`, 1, [6, 12, 18], 0.95, false),
        ],
      };
    }
    if (idx === 8) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_right',
        hasLeftWall: false,
        hasRightWall: true,
        hasRoof,
        setPieceTitle: '⚙️ 露台双锯 · 右壁飞檐掠金弧',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'sawblade', x: TRACK_LANES[0], y: 1.05, zOffset: 9, phase: 0.8 },
          { id: `sp-${key}-${idx}-1`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 18, phase: 0 },
        ],
        coins: [
          ...wallRunArcCoins(`spc-${idx}-w`, 'right', true),
          ...laneCoinLine(`spc-${idx}-m`, 1, [7, 13, 18]),
        ],
      };
    }
    if (idx === 13) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_center',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '🌉 月下双桥 · 门楼开阔长桥越锯阵',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'sawblade', x: TRACK_LANES[0], y: 1.05, zOffset: 8.5, phase: 0.3 },
          { id: `sp-${key}-${idx}-1`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 17.0, phase: 0, span: TRACK_HALF_WIDTH },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[2], y: 0.95, zOffset: 6.5, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[2], y: 0.95, zOffset: 11.5, gold: false },
          ...slideCueCoins(`spc-${idx}-sl`, TRACK_LANES[2], 17.0, true),
        ],
      };
    }
    if (idx === 16) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '🔔 钟廊圣殿 · 穹顶交错摆锤与高墙秘宝',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'mace', x: TRACK_LANES[0], y: 4.45, zOffset: 7.5, phase: 0.0 },
          { id: `sp-${key}-${idx}-1`, kind: 'mace', x: TRACK_LANES[2], y: 4.45, zOffset: 15.5, phase: Math.PI },
          { id: `sp-${key}-${idx}-2`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 19.5, phase: 0 },
        ],
        coins: [
          ...wallRunArcCoins(`spc-${idx}-hi`, 'left', true),
          ...laneCoinLine(`spc-${idx}-lo`, 1, [6, 12, 19.5], 0.95, true),
        ],
      };
    }
  }

  // ==================== 1c. manor-3: 爆桶地窖 (Vaulted barrel vault + high-wall bypass!) ====================
  if (key === 'manor-3') {
    if (idx === 4) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: true,
        isGatehouse: true,
        setPieceTitle: '💥 爆桶地窖 · 火药连阵与高壁飞跃',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'barrel', x: TRACK_LANES[0], y: 0, zOffset: 7, phase: 0.3 },
          { id: `sp-${key}-${idx}-1`, kind: 'barrel', x: TRACK_LANES[2], y: 0, zOffset: 7, phase: 1.2 },
          { id: `sp-${key}-${idx}-2`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 16, phase: 0, span: TRACK_HALF_WIDTH },
        ],
        coins: [
          ...wallRunArcCoins(`spc-${idx}-hi`, 'left', true),
          { id: `spc-${idx}-mid`, x: TRACK_LANES[1], y: 0.95, zOffset: 7, gold: false },
          ...slideCueCoins(`spc-${idx}-sl`, 0, 16.0, true),
        ],
      };
    }
    if (idx === 10) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: true,
        setPieceTitle: '🪨 铁砧塌顶 · 侧壁疾攀避压块',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'falling_ceiling', x: TRACK_LANES[1], y: 5.1, zOffset: 8, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'sawblade', x: TRACK_LANES[0], y: 1.05, zOffset: 17, phase: 0.5 },
        ],
        coins: laneCoinLine(`spc-${idx}`, 2, [6, 12, 18]),
      };
    }
    if (idx === 18) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_left',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: true,
        isGatehouse: true,
        setPieceTitle: '⛪ 幽暗拱廊 · 塌顶悬渊贴壁潜行',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'falling_ceiling', x: TRACK_LANES[1], y: 5.1, zOffset: 9, phase: 0.2 },
          { id: `sp-${key}-${idx}-1`, kind: 'sawblade', x: TRACK_LANES[2], y: 1.05, zOffset: 17, phase: 0.7 },
        ],
        coins: [
          ...wallRunArcCoins(`spc-${idx}-hi`, 'left', true),
          { id: `spc-${idx}-lo0`, x: TRACK_LANES[2], y: 0.95, zOffset: 8, gold: false },
          { id: `spc-${idx}-lo1`, x: TRACK_LANES[1], y: 0.95, zOffset: 17, gold: true },
        ],
      };
    }
  }

  // ==================== 1d. manor-4: 断桥画廊 (48m paired L->R Ping-Pong High-Wall Set-Piece!) ====================
  if (key === 'manor-4') {
    if (idx === 7) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_full',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🧗 断桥画廊 · 左壁起攀 → 蹬跃跨廊（1/2）',
        traps: [],
        coins: wallRunArcCoins(`spc-${idx}-l`, 'left', true),
      };
    }
    if (idx === 8) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_full',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        setPieceTitle: '⚡ 断桥画廊 · 空中换壁右墙续攀（2/2）',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'mace', x: TRACK_LANES[1], y: 4.45, zOffset: 12, phase: 0.4 },
        ],
        coins: pingPongCrossCoins(`spc-${idx}-pp`, 'left'),
      };
    }
    if (idx === 14) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        setPieceTitle: '⚙️ 古堡锯桥 · 冲刺穿阵',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'sawblade', x: TRACK_LANES[0], y: 1.05, zOffset: 7, phase: 0.2 },
          { id: `sp-${key}-${idx}-1`, kind: 'spikes', x: TRACK_LANES[1], y: 0, zOffset: 14, phase: 0.9 },
          { id: `sp-${key}-${idx}-2`, kind: 'boost_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 19, phase: 0 },
        ],
        coins: laneCoinLine(`spc-${idx}`, 2, [6, 13, 19]),
      };
    }
    if (idx === 21) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'narrow_center',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🌉 月夜天桥 · 门楼狭脊破风连跳',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 7.0, phase: 0, span: TRACK_HALF_WIDTH },
          { id: `sp-${key}-${idx}-1`, kind: 'jump_pad', x: 0, y: 0.05, zOffset: 12.5, phase: 0 },
          { id: `sp-${key}-${idx}-2`, kind: 'spikes', x: 0, y: 0, zOffset: 17.5, phase: 0.3 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: 0, y: 0.45, zOffset: 7.0, gold: false },
          { id: `spc-${idx}-1`, x: 0, y: 2.95, zOffset: 14.8, gold: false },
          { id: `spc-${idx}-2`, x: 0, y: 4.65, zOffset: 17.5, gold: true },
          { id: `spc-${idx}-3`, x: 0, y: 3.35, zOffset: 20.4, gold: true },
        ],
      };
    }
  }

  // ==================== 2. manor-5: 死神钟楼 (Mixed open & monumental vaulted climax) ====================
  if (key === 'manor-5') {
    if (idx === 3) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '🔔 死神钟楼 · 交错巨锤长廊',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'mace', x: TRACK_LANES[0], y: 4.45, zOffset: 6, phase: 0.0 },
          { id: `sp-${key}-${idx}-1`, kind: 'mace', x: TRACK_LANES[2], y: 4.45, zOffset: 13, phase: Math.PI },
          { id: `sp-${key}-${idx}-2`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 19, phase: 0 },
        ],
        coins: laneCoinLine(`spc-${idx}`, 1, [5, 10, 15, 19]),
      };
    }
    if (idx === 9) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_full',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof,
        setPieceTitle: '🧱 钟楼断桥 · 飞檐走壁越深渊',
        traps: [],
        coins: wallRunArcCoins(`spc-${idx}`, 'right'),
      };
    }
    if (idx === 15) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '🔔 钟塔圣廊 · 爆桶低梁双线冲刺',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'barrel', x: TRACK_LANES[0], y: 0, zOffset: 7, phase: 0.2 },
          { id: `sp-${key}-${idx}-1`, kind: 'barrel', x: TRACK_LANES[2], y: 0, zOffset: 7, phase: 1.4 },
          { id: `sp-${key}-${idx}-2`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 17, phase: 0, span: TRACK_HALF_WIDTH },
        ],
        coins: [
          ...wallRunArcCoins(`spc-${idx}-hi`, 'left', true),
          { id: `spc-${idx}-0`, x: TRACK_LANES[1], y: 0.95, zOffset: 7, gold: false },
          ...slideCueCoins(`spc-${idx}-sl`, TRACK_LANES[1], 17.0, true),
        ],
      };
    }
    if (idx === 20) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_center',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '🌉 钟楼外廊 · 露天长桥越摆锤',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'mace', x: TRACK_LANES[0], y: 4.45, zOffset: 9.5, phase: 0.3 },
          { id: `sp-${key}-${idx}-1`, kind: 'boost_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 18.5, phase: 0 },
        ],
        coins: laneCoinLine(`spc-${idx}`, 2, [6, 12, 18.5], 0.95, true),
      };
    }
    if (idx === 27) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '💥 钟楼压轴 · 爆桶与塌顶生死冲刺',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'barrel', x: TRACK_LANES[0], y: 0, zOffset: 6, phase: 0.2 },
          { id: `sp-${key}-${idx}-1`, kind: 'barrel', x: TRACK_LANES[2], y: 0, zOffset: 6, phase: 1.4 },
          { id: `sp-${key}-${idx}-2`, kind: 'falling_ceiling', x: TRACK_LANES[1], y: 5.1, zOffset: 14, phase: 0 },
          { id: `sp-${key}-${idx}-3`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 20, phase: 0, span: TRACK_HALF_WIDTH },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[1], y: 0.95, zOffset: 6, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[2], y: 0.95, zOffset: 14, gold: true },
          { id: `spc-${idx}-2`, x: TRACK_LANES[2], y: 0.45, zOffset: 17.5, gold: false },
          { id: `spc-${idx}-3`, x: TRACK_LANES[2], y: 0.45, zOffset: 20, gold: true },
        ],
      };
    }
  }

  // ==================== 2b. caves-1: 焦炎入口 (Volcanic intro rhythm + upper wall gold arc!) ====================
  if (key === 'caves-1') {
    if (idx === 3) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🔥 焦炎入口 · 喷火周期与岩壁高空秘宝',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'flame_vent', x: TRACK_LANES[1], y: 0, zOffset: 8, phase: 0.2 },
          { id: `sp-${key}-${idx}-1`, kind: 'beartrap', x: TRACK_LANES[2], y: 0, zOffset: 16, phase: 0 },
        ],
        coins: [
          ...wallRunArcCoins(`spc-${idx}-hi`, 'left', true),
          ...laneCoinLine(`spc-${idx}-lo`, 0, [6, 12, 18], 0.95, false),
        ],
      };
    }
    if (idx === 8) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: false,
        hasRightWall: true,
        hasRoof: false,
        setPieceTitle: '🪤 裂谷捕兽阵 · 跳跃或加速冲锋',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'beartrap', x: TRACK_LANES[0], y: 0, zOffset: 7, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'stumble_crate', x: TRACK_LANES[1], y: 0, zOffset: 13, phase: 0 },
          { id: `sp-${key}-${idx}-2`, kind: 'boost_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 19, phase: 0 },
        ],
        coins: laneCoinLine(`spc-${idx}`, 2, [6, 12, 19]),
      };
    }
    if (idx === 14) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_center',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🌋 熔岩栈桥 · 露天双桥跃火海',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'flame_vent', x: TRACK_LANES[0], y: 0, zOffset: 8.5, phase: 0.3 },
          { id: `sp-${key}-${idx}-1`, kind: 'jump_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 8.0, phase: 0 },
          { id: `sp-${key}-${idx}-2`, kind: 'beartrap', x: TRACK_LANES[2], y: 0, zOffset: 14.5, phase: 0 },
          { id: `sp-${key}-${idx}-3`, kind: 'boost_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 19.5, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[2], y: 2.75, zOffset: 11.2, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[2], y: 4.55, zOffset: 14.5, gold: true },
          { id: `spc-${idx}-2`, x: TRACK_LANES[2], y: 2.35, zOffset: 17.8, gold: true },
          { id: `spc-${idx}-3`, x: TRACK_LANES[0], y: 0.95, zOffset: 15.5, gold: false },
        ],
      };
    }
  }

  // ==================== 3. caves-2: 滚石矿道 (Mixed volcanic mine & canyon) ====================
  if (key === 'caves-2') {
    if (idx === 3) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '🪨 滚石矿道 · 巨石迎面呼啸来袭',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'rolling_boulder', x: TRACK_LANES[0], y: 0, zOffset: 10.5, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'rolling_boulder', x: TRACK_LANES[2], y: 0, zOffset: 18.5, phase: 0.8 },
        ],
        coins: laneCoinLine(`spc-${idx}`, 1, [5, 10, 15, 20]),
      };
    }
    if (idx === 7) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof,
        setPieceTitle: '🔥 岩浆裂谷 · 喷火孔与捕兽夹阵',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'flame_vent', x: TRACK_LANES[1], y: 0, zOffset: 7, phase: 0.2 },
          { id: `sp-${key}-${idx}-1`, kind: 'beartrap', x: TRACK_LANES[0], y: 0, zOffset: 14, phase: 0 },
          { id: `sp-${key}-${idx}-2`, kind: 'beartrap', x: TRACK_LANES[2], y: 0, zOffset: 14, phase: 0 },
          { id: `sp-${key}-${idx}-3`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 20, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[2], y: 0.95, zOffset: 7, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[1], y: 0.95, zOffset: 14, gold: false },
          { id: `spc-${idx}-2`, x: TRACK_LANES[1], y: 1.0, zOffset: 20, gold: true },
        ],
      };
    }
    if (idx === 11) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_center',
        hasLeftWall: hasRoof,
        hasRightWall: hasRoof,
        hasRoof,
        setPieceTitle: '🌋 裂谷双桥 · 低梁滑铲与侧道滚石',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 7, phase: 0, span: TRACK_HALF_WIDTH },
          { id: `sp-${key}-${idx}-1`, kind: 'rolling_boulder', x: TRACK_LANES[0], y: 0, zOffset: 17, phase: 0 },
        ],
        coins: [
          ...slideCueCoins(`spc-${idx}-sl`, TRACK_LANES[2], 7.0, false),
          ...laneCoinLine(`spc-${idx}`, 2, [12, 17, 21]),
        ],
      };
    }
    if (idx === 18) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_left',
        hasLeftWall: true,
        hasRightWall: false,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '🔥 裂谷岩门 · 露天火海单壁狂飙',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'rolling_boulder', x: TRACK_LANES[1], y: 0, zOffset: 11.0, phase: 0.2 },
          { id: `sp-${key}-${idx}-1`, kind: 'boost_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 19.0, phase: 0 },
        ],
        coins: [
          ...wallRunArcCoins(`spc-${idx}-hi`, 'left', true),
          ...laneCoinLine(`spc-${idx}-r`, 2, [6, 12.5, 19.0], 0.95, true),
        ],
      };
    }
  }

  // ==================== 3b. caves-3: 钟乳石窟 (Vaulted stalactite hall + wall bonus!) ====================
  if (key === 'caves-3') {
    if (idx === 4) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: true,
        isGatehouse: true,
        setPieceTitle: '🪨 钟乳石窟 · 岩顶坠刺与贴壁高空弧',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'stalactite', x: TRACK_LANES[0], y: 5.1, zOffset: 7, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'stalactite', x: TRACK_LANES[2], y: 5.1, zOffset: 14, phase: 0 },
          { id: `sp-${key}-${idx}-2`, kind: 'beartrap', x: TRACK_LANES[1], y: 0, zOffset: 19, phase: 0 },
        ],
        coins: [
          ...wallRunArcCoins(`spc-${idx}-hi`, 'right', true),
          ...laneCoinLine(`spc-${idx}-lo`, 1, [6, 12, 17], 0.95, false),
        ],
      };
    }
    if (idx === 10) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: true,
        setPieceTitle: '🔥 溶洞双火滚石 · 极速变道',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'rolling_boulder', x: TRACK_LANES[1], y: 0, zOffset: 10.5, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'flame_vent', x: TRACK_LANES[0], y: 0, zOffset: 16, phase: 0.5 },
        ],
        coins: laneCoinLine(`spc-${idx}`, 2, [6, 12, 18]),
      };
    }
    if (idx === 19) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_right',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: true,
        isGatehouse: true,
        setPieceTitle: '💎 晶簇深殿 · 钟乳压顶与贴壁飞跃',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'stalactite', x: TRACK_LANES[0], y: 5.1, zOffset: 8.5, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'flame_vent', x: TRACK_LANES[1], y: 0, zOffset: 16.0, phase: 0.4 },
        ],
        coins: [
          ...wallRunArcCoins(`spc-${idx}-hi`, 'right', true),
          { id: `spc-${idx}-lo0`, x: TRACK_LANES[1], y: 0.95, zOffset: 8.5, gold: false },
          { id: `spc-${idx}-lo1`, x: TRACK_LANES[0], y: 0.95, zOffset: 16.0, gold: true },
        ],
      };
    }
  }

  // ==================== 3c. caves-4: 熔岩栈道 (48m paired R->L Ping-Pong High-Wall over magma!) ====================
  if (key === 'caves-4') {
    if (idx === 8) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_full',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🌋 熔岩栈道 · 右壁高攀越火海（1/2）',
        traps: [],
        coins: wallRunArcCoins(`spc-${idx}-r`, 'right', true),
      };
    }
    if (idx === 9) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_full',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        setPieceTitle: '🔥 熔岩栈道 · 凌空蹬换左壁续攀（2/2）',
        traps: [],
        coins: pingPongCrossCoins(`spc-${idx}-pp`, 'right'),
      };
    }
    if (idx === 15) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_center',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        setPieceTitle: '🔥 熔岩断桥 · 喷火跳板越火山口',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'flame_vent', x: TRACK_LANES[0], y: 0, zOffset: 8, phase: 0.2 },
          { id: `sp-${key}-${idx}-1`, kind: 'jump_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 9, phase: 0 },
          { id: `sp-${key}-${idx}-2`, kind: 'beartrap', x: TRACK_LANES[2], y: 0, zOffset: 15.5, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[2], y: 2.8, zOffset: 12.2, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[2], y: 4.5, zOffset: 15.5, gold: true },
          { id: `spc-${idx}-2`, x: TRACK_LANES[2], y: 2.6, zOffset: 18.8, gold: true },
        ],
      };
    }
    if (idx === 23) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '💥 火山口终段 · 爆桶与滚石夹击',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'barrel', x: TRACK_LANES[0], y: 0, zOffset: 7, phase: 0.2 },
          { id: `sp-${key}-${idx}-1`, kind: 'rolling_boulder', x: TRACK_LANES[2], y: 0, zOffset: 14, phase: 0.4 },
          { id: `sp-${key}-${idx}-2`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 20, phase: 0 },
        ],
        coins: laneCoinLine(`spc-${idx}`, 1, [6, 13, 20]),
      };
    }
  }

  // ==================== 4. caves-5: 地心炼狱 (Cavern finale + molten chasm wall-run) ====================
  if (key === 'caves-5') {
    if (idx === 3) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '🌋 地心炼狱 · 钟乳巨石与喷火阵',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'stalactite', x: TRACK_LANES[1], y: 5.1, zOffset: 7, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'flame_vent', x: TRACK_LANES[0], y: 0, zOffset: 13, phase: 0.4 },
          { id: `sp-${key}-${idx}-2`, kind: 'beartrap', x: TRACK_LANES[2], y: 0, zOffset: 19, phase: 0 },
        ],
        coins: [
          ...laneCoinLine(`spc-${idx}`, 2, [5, 11, 16], 0.95, false),
          { id: `spc-${idx}-jmp`, x: TRACK_LANES[2], y: 1.85, zOffset: 19, gold: true },
        ],
      };
    }
    if (idx === 8) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_full',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof,
        setPieceTitle: '🔥 熔岩断桥 · 飞檐掠过沸腾岩浆海',
        traps: [],
        coins: wallRunArcCoins(`spc-${idx}`, 'left'),
      };
    }
    if (idx === 14) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_center',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof,
        setPieceTitle: '🔥 地心熔桥 · 滚石喷火双桥突围',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'rolling_boulder', x: TRACK_LANES[0], y: 0, zOffset: 10, phase: 0.3 },
          { id: `sp-${key}-${idx}-1`, kind: 'flame_vent', x: TRACK_LANES[2], y: 0, zOffset: 15, phase: 0.6 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[2], y: 0.95, zOffset: 7.0, gold: false },
          { id: `spc-${idx}-pre`, x: TRACK_LANES[2], y: 1.35, zOffset: 12.2, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[2], y: 2.25, zOffset: 15.0, gold: true },
          { id: `spc-${idx}-post`, x: TRACK_LANES[2], y: 1.35, zOffset: 17.8, gold: false },
          { id: `spc-${idx}-2`, x: TRACK_LANES[2], y: 0.95, zOffset: 20.2, gold: true },
        ],
      };
    }
    if (idx === 21) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '🪨 地心石窟 · 钟乳巨石双壁通道',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'stalactite', x: TRACK_LANES[1], y: 5.1, zOffset: 8, phase: 0.1 },
          { id: `sp-${key}-${idx}-1`, kind: 'rolling_boulder', x: TRACK_LANES[2], y: 0, zOffset: 16, phase: 0.5 },
        ],
        coins: [
          ...wallRunArcCoins(`spc-${idx}-hi`, 'left', true),
          ...laneCoinLine(`spc-${idx}-lo`, 0, [6, 12, 18], 0.95, true),
        ],
      };
    }
    if (idx === 30) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '💀 地心终章 · 爆桶摆锤绝命突围',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'barrel', x: TRACK_LANES[0], y: 0, zOffset: 6, phase: 0.1 },
          { id: `sp-${key}-${idx}-1`, kind: 'barrel', x: TRACK_LANES[1], y: 0, zOffset: 6, phase: 1.2 },
          { id: `sp-${key}-${idx}-2`, kind: 'mace', x: TRACK_LANES[2], y: 4.45, zOffset: 14, phase: 0.6 },
          { id: `sp-${key}-${idx}-3`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 20, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[2], y: 0.95, zOffset: 6, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[1], y: 0.95, zOffset: 14, gold: true },
          { id: `spc-${idx}-2`, x: TRACK_LANES[1], y: 1.0, zOffset: 20, gold: true },
        ],
      };
    }
  }

  // ==================== 5. stakes-1: 月夜屋脊 (100% open-air rooftop gliding signature) ====================
  if (key === 'stakes-1') {
    if (idx === 3) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'glider_chasm',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🪽 月夜屋脊 · 展开哥特滑翔翼飞跃深渊',
        traps: [{ id: `sp-${key}-${idx}-glider`, kind: 'glider_gate', x: 0, y: 0, zOffset: 2.5, phase: 0 }],
        coins: gliderArcCoins(`spc-${idx}`, 0),
      };
    }
    if (idx === 7) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'narrow_center',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        setPieceTitle: '🌙 月下窄脊 · 高空低梁极速穿梭',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 10, phase: 0, span: TRACK_HALF_WIDTH },
          { id: `sp-${key}-${idx}-1`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 18, phase: 0 },
        ],
        coins: [
          ...slideCueCoins(`spc-${idx}-sl`, 0, 10.0, false),
          { id: `spc-${idx}-1`, x: 0, y: 0.95, zOffset: 15, gold: false },
          { id: `spc-${idx}-2`, x: 0, y: 1.0, zOffset: 19, gold: true },
        ],
      };
    }
    if (idx === 11) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'glider_chasm',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        setPieceTitle: '🪽 尖塔云海 · 二次御风滑翔',
        traps: [{ id: `sp-${key}-${idx}-glider`, kind: 'glider_gate', x: 0, y: 0, zOffset: 2.5, phase: 0 }],
        coins: gliderArcCoins(`spc-${idx}`, 1.2),
      };
    }
    if (idx === 17) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_left',
        hasLeftWall: true,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🏰 云海飞檐 · 侧壁掠金与加速跳板',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'jump_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 7.0, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'spikes', x: TRACK_LANES[2], y: 0, zOffset: 13.5, phase: 0.3 },
          { id: `sp-${key}-${idx}-2`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 19.0, phase: 0 },
        ],
        coins: [
          ...wallRunArcCoins(`spc-${idx}-hi`, 'left', true),
          { id: `spc-${idx}-j0`, x: TRACK_LANES[2], y: 2.75, zOffset: 10.2, gold: false },
          { id: `spc-${idx}-j1`, x: TRACK_LANES[2], y: 4.55, zOffset: 13.5, gold: true },
          { id: `spc-${idx}-m0`, x: TRACK_LANES[1], y: 0.95, zOffset: 19.0, gold: true },
        ],
      };
    }
  }

  // ==================== 5b. stakes-2: 飞箭塔楼 (Wall crossbow volley + rooftop high-wall arc!) ====================
  if (key === 'stakes-2') {
    if (idx === 3) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🏹 飞箭塔楼 · 墙弩穿廊与高壁掠金',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'crossbow', x: -TRACK_HALF_WIDTH, y: 0, zOffset: 8, phase: 0.1 },
          { id: `sp-${key}-${idx}-1`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 17, phase: 0, span: TRACK_HALF_WIDTH },
        ],
        coins: [
          ...wallRunArcCoins(`spc-${idx}-hi`, 'right', true),
          ...slideCueCoins(`spc-${idx}-cb`, 0, 8.0, false),
          ...slideCueCoins(`spc-${idx}-sl`, 0, 17.0, true),
        ],
      };
    }
    if (idx === 9) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'glider_chasm',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        setPieceTitle: '🪽 箭塔云隙 · 滑翔掠过月夜深渊',
        traps: [{ id: `sp-${key}-${idx}-glider`, kind: 'glider_gate', x: 0, y: 0, zOffset: 2.5, phase: 0 }],
        coins: gliderArcCoins(`spc-${idx}`, 0.5),
      };
    }
    if (idx === 18) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'narrow_center',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🌉 尖塔风脊 · 窄道滑铲与跳板掠金',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 7.5, phase: 0, span: TRACK_HALF_WIDTH },
          { id: `sp-${key}-${idx}-1`, kind: 'jump_pad', x: 0, y: 0.05, zOffset: 13.0, phase: 0 },
          { id: `sp-${key}-${idx}-2`, kind: 'spikes', x: 0, y: 0, zOffset: 18.0, phase: 0.4 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: 0, y: 0.45, zOffset: 7.5, gold: false },
          { id: `spc-${idx}-1`, x: 0, y: 2.95, zOffset: 15.2, gold: false },
          { id: `spc-${idx}-2`, x: 0, y: 4.65, zOffset: 18.0, gold: true },
          { id: `spc-${idx}-3`, x: 0, y: 3.35, zOffset: 20.6, gold: true },
        ],
      };
    }
  }

  // ==================== 5c. stakes-3: 红旗悬廊 (Elevated multi-wall gallery + pendulum!) ====================
  if (key === 'stakes-3') {
    if (idx === 4) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_left',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🚩 红旗悬廊 · 左侧绝壁飞檐冲刺',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'mace', x: TRACK_LANES[2], y: 4.45, zOffset: 10, phase: 0.3 },
          { id: `sp-${key}-${idx}-1`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 19, phase: 0 },
        ],
        coins: [
          ...wallRunArcCoins(`spc-${idx}-w`, 'left', true),
          ...laneCoinLine(`spc-${idx}-m`, 1, [6, 13, 19]),
        ],
      };
    }
    if (idx === 11) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        setPieceTitle: '🏹 悬廊乱箭 · 双侧连弩交错封锁',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'crossbow', x: -TRACK_HALF_WIDTH, y: 0, zOffset: 7, phase: 0.0 },
          { id: `sp-${key}-${idx}-1`, kind: 'crossbow', x: TRACK_HALF_WIDTH, y: 0, zOffset: 15, phase: 0.5 },
          { id: `sp-${key}-${idx}-2`, kind: 'spikes', x: TRACK_LANES[1], y: 0, zOffset: 20, phase: 0.4 },
        ],
        coins: [
          ...slideCueCoins(`spc-${idx}-c0`, TRACK_LANES[0], 7.0, false),
          { id: `spc-${idx}-mid`, x: TRACK_LANES[0], y: 0.95, zOffset: 11.0, gold: false },
          ...slideCueCoins(`spc-${idx}-c1`, TRACK_LANES[0], 15.0, false),
          { id: `spc-${idx}-end`, x: TRACK_LANES[0], y: 0.95, zOffset: 19.8, gold: true },
        ],
      };
    }
    if (idx === 19) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'glider_chasm',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🪽 云廊飞跃 · 御风滑翔掠尖塔',
        traps: [{ id: `sp-${key}-${idx}-glider`, kind: 'glider_gate', x: 0, y: 0, zOffset: 2.5, phase: 0 }],
        coins: gliderArcCoins(`spc-${idx}`, 0.9),
      };
    }
  }

  // ==================== 5d. stakes-4: 风暴尖顶 (48m paired L->R Cloudline Ping-Pong + Glider!) ====================
  if (key === 'stakes-4') {
    if (idx === 5) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'glider_chasm',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🪽 风暴尖顶 · 暴风夜滑翔冲刺',
        traps: [{ id: `sp-${key}-${idx}-glider`, kind: 'glider_gate', x: 0, y: 0, zOffset: 2.5, phase: 0 }],
        coins: gliderArcCoins(`spc-${idx}`, 0.3),
      };
    }
    if (idx === 9) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_full',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🧗 尖顶云墙 · 左墙冲天起攀（1/2）',
        traps: [],
        coins: wallRunArcCoins(`spc-${idx}-l`, 'left', true),
      };
    }
    if (idx === 10) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_full',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        setPieceTitle: '⚡ 尖顶云墙 · 跨廊连蹬右壁冲出（2/2）',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'crossbow', x: -TRACK_HALF_WIDTH, y: 0, zOffset: 12, phase: 0.2 },
        ],
        coins: pingPongCrossCoins(`spc-${idx}-pp`, 'left'),
      };
    }
    if (idx === 22) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_center',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '⚡ 风暴双桥 · 露天高空分岔冲刺',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'mace', x: TRACK_LANES[0], y: 4.45, zOffset: 9.0, phase: 0.2 },
          { id: `sp-${key}-${idx}-1`, kind: 'jump_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 9.5, phase: 0 },
          { id: `sp-${key}-${idx}-2`, kind: 'boost_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 18.5, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[2], y: 2.9, zOffset: 12.5, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[2], y: 4.5, zOffset: 15.5, gold: true },
          { id: `spc-${idx}-2`, x: TRACK_LANES[2], y: 1.05, zOffset: 18.5, gold: true },
        ],
      };
    }
  }

  // ==================== 6. stakes-5: 死神之巅 (Grand Finale rooftop gauntlet!) ====================
  if (key === 'stakes-5') {
    if (idx === 3) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '⚡ 死神之巅 · 终章屋脊极速启程',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 5, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'sawblade', x: TRACK_LANES[0], y: 1.05, zOffset: 12, phase: 0.5 },
          { id: `sp-${key}-${idx}-2`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 19, phase: 0, span: TRACK_HALF_WIDTH },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[1], y: 0.95, zOffset: 5.5, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[1], y: 0.95, zOffset: 11.0, gold: false },
          ...slideCueCoins(`spc-${idx}-sl`, TRACK_LANES[1], 19.0, true),
        ],
      };
    }
    if (idx === 6) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_full',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        setPieceTitle: '🌙 云端飞檐 · 绝壁百米飞渡',
        traps: [],
        coins: wallRunArcCoins(`spc-${idx}`, 'right'),
      };
    }
    if (idx === 10) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'glider_chasm',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🪽 终极滑翔 · 掠过尖塔星海',
        traps: [{ id: `sp-${key}-${idx}-glider`, kind: 'glider_gate', x: 0, y: 0, zOffset: 2.5, phase: 0 }],
        coins: gliderArcCoins(`spc-${idx}`, 0.7),
      };
    }
    if (idx === 16) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🏰 尖塔回廊 · 连环弩箭摆锤冲刺',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'crossbow', x: -TRACK_HALF_WIDTH, y: 0, zOffset: 6.5, phase: 0.2 },
          { id: `sp-${key}-${idx}-1`, kind: 'mace', x: TRACK_LANES[2], y: 4.45, zOffset: 14.0, phase: 0.0 },
          { id: `sp-${key}-${idx}-2`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 20.0, phase: 0 },
        ],
        coins: [
          ...wallRunArcCoins(`spc-${idx}-hi`, 'left', true),
          ...slideCueCoins(`spc-${idx}-cb`, TRACK_LANES[1], 6.5, false),
          { id: `spc-${idx}-mid`, x: TRACK_LANES[1], y: 0.95, zOffset: 13.5, gold: false },
          { id: `spc-${idx}-end`, x: TRACK_LANES[1], y: 1.0, zOffset: 20.0, gold: true },
        ],
      };
    }
    if (idx === 22) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'glider_chasm',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🪽 星海再翔 · 御风越过风暴云海',
        traps: [{ id: `sp-${key}-${idx}-glider`, kind: 'glider_gate', x: 0, y: 0, zOffset: 2.5, phase: 0 }],
        coins: gliderArcCoins(`spc-${idx}`, 1.1),
      };
    }
    if (idx === 29) {
      const traps: TrapPlacement[] = [
        { id: `sp-${key}-${idx}-0`, kind: 'crossbow', x: -TRACK_HALF_WIDTH, y: 0, zOffset: 6, phase: 0.2 },
        { id: `sp-${key}-${idx}-1`, kind: 'mace', x: TRACK_LANES[0], y: 4.45, zOffset: 13, phase: 0.0 },
        { id: `sp-${key}-${idx}-2`, kind: 'spikes', x: TRACK_LANES[2], y: 0, zOffset: 13, phase: 1.2 },
        { id: `sp-${key}-${idx}-3`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 20, phase: 0 },
      ];
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '👑 终章冲刺 · 冲破死神最后防线',
        traps,
        coins: [
          ...slideCueCoins(`spc-${idx}-cb`, TRACK_LANES[1], 6.0, false),
          { id: `spc-${idx}-1`, x: TRACK_LANES[1], y: 0.95, zOffset: 13, gold: false },
          { id: `spc-${idx}-2`, x: TRACK_LANES[1], y: 1.0, zOffset: 20, gold: true },
        ],
      };
    }
  }

  // ==================== World 4: 秘境试炼 7大特色关卡 (trials-1..trials-7) ====================
  if (key === 'trials-1') {
    if (idx === 2) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: true,
        isGatehouse: true,
        setPieceTitle: '⚔️ 断头铡回廊 · 巨刃节奏与低梁连滑',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'guillotine', x: TRACK_LANES[1], y: 0, zOffset: 8.0, phase: 0.2 },
          { id: `sp-${key}-${idx}-1`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 14.5, phase: 0, span: TRACK_HALF_WIDTH },
          { id: `sp-${key}-${idx}-2`, kind: 'guillotine', x: TRACK_LANES[0], y: 0, zOffset: 19.5, phase: 1.8 },
          { id: `sp-${key}-${idx}-3`, kind: 'boost_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 19.5, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-in`, x: TRACK_LANES[2], y: 0.95, zOffset: 5.0, gold: false },
          { id: `spc-${idx}-g0`, x: TRACK_LANES[2], y: 0.95, zOffset: 8.0, gold: false },
          ...slideCueCoins(`spc-${idx}-sl`, TRACK_LANES[2], 14.5, false),
          { id: `spc-${idx}-end`, x: TRACK_LANES[2], y: 1.0, zOffset: 19.5, gold: true },
        ],
      };
    }
    if (idx === 9) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: true,
        isGatehouse: true,
        setPieceTitle: '⚔️ 双铡交错阵 · 穿梭安全缺口冲刺',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'guillotine', x: TRACK_LANES[0], y: 0, zOffset: 7.5, phase: 0.0 },
          { id: `sp-${key}-${idx}-1`, kind: 'guillotine', x: TRACK_LANES[2], y: 0, zOffset: 7.5, phase: 1.5 },
          { id: `sp-${key}-${idx}-2`, kind: 'stumble_crate', x: TRACK_LANES[1], y: 0, zOffset: 13.5, phase: 0 },
          { id: `sp-${key}-${idx}-3`, kind: 'guillotine', x: TRACK_LANES[1], y: 0, zOffset: 19.0, phase: 0.8 },
          { id: `sp-${key}-${idx}-4`, kind: 'boost_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 19.5, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[1], y: 0.95, zOffset: 4.8, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[1], y: 0.95, zOffset: 7.8, gold: false },
          { id: `spc-${idx}-2`, x: (TRACK_LANES[1] + TRACK_LANES[2]) * 0.5, y: 0.95, zOffset: 11.2, gold: false },
          { id: `spc-${idx}-3`, x: TRACK_LANES[2], y: 0.95, zOffset: 15.0, gold: false },
          { id: `spc-${idx}-4`, x: TRACK_LANES[2], y: 1.0, zOffset: 19.5, gold: true },
        ],
        powerups: [
          { id: `spw-${key}-${idx}`, kind: 'chrono_hourglass', x: TRACK_LANES[1], y: 1.25, zOffset: 5.5 },
        ],
      };
    }
    if (idx === 16 || idx === 20) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: true,
        isGatehouse: true,
        setPieceTitle: idx === 16 ? '⚔️ 斩首S弯 · 极速变道压哨过闸' : '👑 断头铡终幕 · 连环铡刀最后冲锋',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'guillotine', x: TRACK_LANES[0], y: 0, zOffset: 7.5, phase: 0.3 },
          { id: `sp-${key}-${idx}-1`, kind: 'guillotine', x: TRACK_LANES[1], y: 0, zOffset: 7.5, phase: 1.6 },
          { id: `sp-${key}-${idx}-2`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 13.0, phase: 0, span: TRACK_HALF_WIDTH },
          { id: `sp-${key}-${idx}-3`, kind: 'guillotine', x: TRACK_LANES[1], y: 0, zOffset: 19.0, phase: 0.6 },
          { id: `sp-${key}-${idx}-4`, kind: 'guillotine', x: TRACK_LANES[2], y: 0, zOffset: 19.0, phase: 1.9 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[2], y: 0.95, zOffset: 5.5, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[2], y: 0.95, zOffset: 8.0, gold: false },
          ...slideCueCoins(`spc-${idx}-sl`, TRACK_LANES[1], 13.0, false),
          { id: `spc-${idx}-2`, x: TRACK_LANES[0], y: 0.95, zOffset: 16.5, gold: false },
          { id: `spc-${idx}-3`, x: TRACK_LANES[0], y: 0.95, zOffset: 19.5, gold: true },
        ],
      };
    }
  }

  if (key === 'trials-2') {
    if (idx === 2) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_left',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🧗 绝壁刃廊 · 高壁飞檐越墙刺（高线）',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'wall_spike', x: -TRACK_HALF_WIDTH, y: 1.85, zOffset: 13.0, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'boost_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 19.0, phase: 0 },
        ],
        coins: [
          // High wall-run gold arc flying cleanly OVER the low wall_spike (y <= 2.77m)
          ...[0, 1, 2, 3, 4].map((k) => ({
            id: `spc-${idx}-wh-${k}`,
            x: -(PLAYER_MAX_X - 0.35),
            y: 3.15 + Math.sin((k / 4) * Math.PI) * 1.15,
            zOffset: 4.5 + k * 4.0,
            gold: true,
          })),
          ...laneCoinLine(`spc-${idx}-safe`, 2, [5.5, 10.5, 15.0, 19.0], 0.95, true),
        ],
        powerups: [
          { id: `spw-${key}-${idx}`, kind: 'sky_wings', x: TRACK_LANES[2], y: 1.25, zOffset: 5.5 },
        ],
      };
    }
    if (idx === 9) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_full',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '⚡ 绝壁对蹬 · 躲避墙刺飞跃对岸高壁',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'wall_spike', x: -TRACK_HALF_WIDTH, y: 2.65, zOffset: 15.5, phase: 0 },
        ],
        coins: pingPongCrossCoins(`spc-${idx}-pp`, 'left'),
      };
    }
    if (idx === 16) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_right',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🧱 低伏飞檐 · 贴壁低掠穿高位墙刺（低线）',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'wall_spike', x: TRACK_HALF_WIDTH, y: 3.65, zOffset: 13.0, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'mace', x: TRACK_LANES[1], y: 4.45, zOffset: 15.0, phase: 0.4 },
          { id: `sp-${key}-${idx}-2`, kind: 'boost_pad', x: TRACK_LANES[0], y: 0.05, zOffset: 19.5, phase: 0 },
        ],
        coins: [
          // Low wall-run line passing cleanly UNDER the high wall_spike (bottom 2.73m)
          ...[0, 1, 2, 3, 4].map((k) => ({
            id: `spc-${idx}-wl-${k}`,
            x: PLAYER_MAX_X - 0.35,
            y: 1.45 + Math.sin((k / 4) * Math.PI) * 0.25,
            zOffset: 5.0 + k * 3.8,
            gold: k >= 2,
          })),
          ...laneCoinLine(`spc-${idx}-safe`, 0, [5.5, 10.5, 15.5, 19.5], 0.95, true),
        ],
      };
    }
    if (idx === 22) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_left',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '💥 绝壁弹簧跃 · 跃过对侧墙刺与吊锤',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'jump_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 6.0, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'wall_spike', x: TRACK_HALF_WIDTH, y: 2.65, zOffset: 12.5, phase: 0 },
          { id: `sp-${key}-${idx}-2`, kind: 'mace', x: TRACK_LANES[2], y: 4.45, zOffset: 16.5, phase: 0.4 },
        ],
        coins: [
          { id: `spc-${idx}-pre`, x: TRACK_LANES[1], y: 0.95, zOffset: 4.2, gold: false },
          ...jumpPadArcCoins(`spc-${idx}`, TRACK_LANES[1], TRACK_LANES[1], 6.0),
        ],
      };
    }
  }

  if (key === 'trials-3') {
    if (idx === 3) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '⚡ 魔能激光阵 · 穿行安全侧道与连弩滑铲',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'laser_bar', x: TRACK_LANES[1], y: 0, zOffset: 8.5, phase: 0.4 },
          { id: `sp-${key}-${idx}-1`, kind: 'crossbow', x: -TRACK_HALF_WIDTH, y: 0, zOffset: 14.5, phase: 0.3 },
          { id: `sp-${key}-${idx}-2`, kind: 'spikes', x: TRACK_LANES[0], y: 0, zOffset: 20.0, phase: 0 },
          { id: `sp-${key}-${idx}-3`, kind: 'laser_bar', x: TRACK_LANES[2], y: 0, zOffset: 20.0, phase: 1.4 },
        ],
        coins: [
          // Main safe open-window route beside center laser hub -> slide under crossbow -> pass beside right laser
          { id: `spc-${idx}-0`, x: TRACK_LANES[2], y: 0.95, zOffset: 5.5, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[2], y: 0.95, zOffset: 8.5, gold: false },
          // Optional inner beam-jump gold coin (clear of central 2.35m hub!)
          { id: `spc-${idx}-wing`, x: -1.75, y: 1.85, zOffset: 8.5, gold: true },
          ...slideCueCoins(`spc-${idx}-cb`, TRACK_LANES[1], 14.5, false),
          { id: `spc-${idx}-2`, x: TRACK_LANES[1], y: 0.95, zOffset: 19.5, gold: true },
        ],
        powerups: [
          { id: `spw-${key}-${idx}`, kind: 'ghost_cloak', x: TRACK_LANES[2], y: 1.25, zOffset: 5.8 },
        ],
      };
    }
    if (idx === 10) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '🔆 双柱光束廊 · 走位中线压低身位穿梁',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'laser_bar', x: TRACK_LANES[0], y: 0, zOffset: 7.5, phase: 0.2 },
          { id: `sp-${key}-${idx}-1`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 12.5, phase: 0, span: TRACK_HALF_WIDTH },
          { id: `sp-${key}-${idx}-2`, kind: 'laser_bar', x: TRACK_LANES[2], y: 0, zOffset: 17.5, phase: 1.5 },
          { id: `sp-${key}-${idx}-3`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 20.5, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[1], y: 0.95, zOffset: 5.0, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[1], y: 0.95, zOffset: 8.0, gold: false },
          { id: `spc-${idx}-wing`, x: -2.15, y: 1.85, zOffset: 7.5, gold: true },
          ...slideCueCoins(`spc-${idx}-sl`, TRACK_LANES[1], 12.5, false),
          { id: `spc-${idx}-2`, x: TRACK_LANES[1], y: 0.95, zOffset: 17.5, gold: false },
          { id: `spc-${idx}-3`, x: TRACK_LANES[1], y: 1.0, zOffset: 20.5, gold: true },
        ],
      };
    }
    if (idx === 19) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_center',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '🌉 激光双桥 · 避开左桥光柱跃刺加速',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'laser_bar', x: TRACK_LANES[0], y: 0, zOffset: 9.0, phase: 0.7 },
          { id: `sp-${key}-${idx}-1`, kind: 'spikes', x: TRACK_LANES[2], y: 0, zOffset: 12.5, phase: 0.2 },
          { id: `sp-${key}-${idx}-2`, kind: 'boost_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 19.0, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[2], y: 0.95, zOffset: 6.5, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[2], y: 1.85, zOffset: 10.5, gold: false },
          { id: `spc-${idx}-2`, x: TRACK_LANES[2], y: 2.35, zOffset: 12.5, gold: true },
          { id: `spc-${idx}-3`, x: TRACK_LANES[2], y: 1.65, zOffset: 14.8, gold: false },
          { id: `spc-${idx}-4`, x: TRACK_LANES[2], y: 1.0, zOffset: 19.0, gold: true },
        ],
      };
    }
    if (idx === 25) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '🚀 光网凌空跃 · 弹簧飞越激光总枢',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'jump_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 6.0, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'laser_bar', x: TRACK_LANES[1], y: 0, zOffset: 13.5, phase: 0.4 },
          { id: `sp-${key}-${idx}-2`, kind: 'crossbow', x: TRACK_HALF_WIDTH, y: 0, zOffset: 16.5, phase: 0.8 },
          { id: `sp-${key}-${idx}-3`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 20.5, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-pre`, x: TRACK_LANES[1], y: 0.95, zOffset: 4.2, gold: false },
          ...jumpPadArcCoins(`spc-${idx}`, TRACK_LANES[1], TRACK_LANES[1], 6.0),
          { id: `spc-${idx}-safe`, x: TRACK_LANES[0], y: 0.95, zOffset: 11.5, gold: false },
        ],
      };
    }
  }

  if (key === 'trials-4') {
    if (idx === 2) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: true,
        isGatehouse: true,
        setPieceTitle: '🛞 碾压滚筒窟 · 顺着金币跃弧跳过双滚筒',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'spiked_roller', x: TRACK_LANES[1], y: 0, zOffset: 8.0, phase: 0.3 },
          { id: `sp-${key}-${idx}-1`, kind: 'spiked_roller', x: TRACK_LANES[1], y: 0, zOffset: 17.5, phase: 2.0 },
          { id: `sp-${key}-${idx}-2`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 21.0, phase: 0 },
        ],
        coins: [
          ...rollerJumpArcCoins(`spc-${idx}-r0`, TRACK_LANES[1], 8.0),
          ...rollerJumpArcCoins(`spc-${idx}-r1`, TRACK_LANES[1], 17.5),
        ],
      };
    }
    if (idx === 10) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: true,
        isGatehouse: true,
        setPieceTitle: '🛞 滚筒重锤阵 · 凌空越筒避塌顶冲击',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'spiked_roller', x: TRACK_LANES[1], y: 0, zOffset: 7.5, phase: 0.5 },
          { id: `sp-${key}-${idx}-1`, kind: 'falling_ceiling', x: TRACK_LANES[0], y: 5.1, zOffset: 13.5, phase: 0.2 },
          { id: `sp-${key}-${idx}-2`, kind: 'barrel', x: TRACK_LANES[2], y: 0, zOffset: 13.5, phase: 0 },
          { id: `sp-${key}-${idx}-3`, kind: 'spiked_roller', x: TRACK_LANES[1], y: 0, zOffset: 19.5, phase: 1.9 },
        ],
        coins: [
          ...rollerJumpArcCoins(`spc-${idx}-r0`, TRACK_LANES[1], 7.5),
          { id: `spc-${idx}-mid`, x: TRACK_LANES[1], y: 0.95, zOffset: 13.5, gold: false },
          ...rollerJumpArcCoins(`spc-${idx}-r1`, TRACK_LANES[1], 19.5),
        ],
        powerups: [
          { id: `spw-${key}-${idx}`, kind: 'shockwave_bomb', x: TRACK_LANES[1], y: 1.25, zOffset: 13.5 },
        ],
      };
    }
    if (idx === 18) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: true,
        isGatehouse: true,
        setPieceTitle: '🛞 陷阱滑跳节奏 · 滑铲低梁接跳越滚筒',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'beartrap', x: TRACK_LANES[0], y: 0, zOffset: 7.0, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'beartrap', x: TRACK_LANES[2], y: 0, zOffset: 7.0, phase: 0 },
          { id: `sp-${key}-${idx}-2`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 12.5, phase: 0, span: TRACK_HALF_WIDTH },
          { id: `sp-${key}-${idx}-3`, kind: 'spiked_roller', x: TRACK_LANES[1], y: 0, zOffset: 19.0, phase: 1.2 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[1], y: 0.95, zOffset: 6.5, gold: false },
          ...slideCueCoins(`spc-${idx}-sl`, TRACK_LANES[1], 12.5, false),
          ...rollerJumpArcCoins(`spc-${idx}-r1`, TRACK_LANES[1], 19.0),
        ],
      };
    }
    if (idx === 25) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: true,
        isGatehouse: true,
        setPieceTitle: '🚀 滚筒终章 · 弹簧高飞掠过铁砧滚筒群',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'jump_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 6.0, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'spiked_roller', x: TRACK_LANES[1], y: 0, zOffset: 11.5, phase: 0.6 },
          { id: `sp-${key}-${idx}-2`, kind: 'falling_ceiling', x: TRACK_LANES[0], y: 5.1, zOffset: 15.5, phase: 0 },
          { id: `sp-${key}-${idx}-3`, kind: 'falling_ceiling', x: TRACK_LANES[2], y: 5.1, zOffset: 15.5, phase: 0 },
          { id: `sp-${key}-${idx}-4`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 20.5, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-pre`, x: TRACK_LANES[1], y: 0.95, zOffset: 4.2, gold: false },
          ...jumpPadArcCoins(`spc-${idx}`, TRACK_LANES[1], TRACK_LANES[1], 6.0),
        ],
      };
    }
  }

  if (key === 'trials-5') {
    if (idx === 3) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🌋 冰火炼狱道 · 滚石喷火坠刺滚筒四向齐袭',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'rolling_boulder', x: TRACK_LANES[0], y: 0, zOffset: 11.0, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'stalactite', x: TRACK_LANES[2], y: 4.4, zOffset: 10.0, phase: 0 },
          { id: `sp-${key}-${idx}-2`, kind: 'flame_vent', x: TRACK_LANES[1], y: 0, zOffset: 14.5, phase: 0.4 },
          { id: `sp-${key}-${idx}-3`, kind: 'spiked_roller', x: TRACK_LANES[1], y: 0, zOffset: 19.5, phase: 1.1 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[1], y: 0.95, zOffset: 5.5, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[1], y: 0.95, zOffset: 9.5, gold: false },
          { id: `spc-${idx}-2`, x: TRACK_LANES[2], y: 0.95, zOffset: 14.5, gold: false },
          ...rollerJumpArcCoins(`spc-${idx}-r`, TRACK_LANES[1], 19.5),
        ],
      };
    }
    if (idx === 10) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_center',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🔥 冰火断桥 · 飞跃火柱凌空越坠刺',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'flame_vent', x: TRACK_LANES[0], y: 0, zOffset: 8.5, phase: 0.2 },
          { id: `sp-${key}-${idx}-1`, kind: 'jump_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 8.5, phase: 0 },
          { id: `sp-${key}-${idx}-2`, kind: 'stalactite', x: TRACK_LANES[2], y: 4.4, zOffset: 14.5, phase: 0 },
          { id: `sp-${key}-${idx}-3`, kind: 'boost_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 20.0, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-pre`, x: TRACK_LANES[2], y: 0.95, zOffset: 5.5, gold: false },
          ...jumpPadArcCoins(`spc-${idx}`, TRACK_LANES[2], TRACK_LANES[2], 8.5),
          { id: `spc-${idx}-l0`, x: TRACK_LANES[0], y: 0.95, zOffset: 15.0, gold: false },
        ],
      };
    }
    if (idx === 17 || idx === 24 || idx === 29) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: idx === 29 ? '👑 冰火终章 · 绝境狂飙冲向终点' : '❄️🔥 冰火交替 · 闪避炎柱滚石跃滚筒',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'flame_vent', x: TRACK_LANES[0], y: 0, zOffset: 8.0, phase: idx * 0.3 },
          { id: `sp-${key}-${idx}-1`, kind: 'rolling_boulder', x: TRACK_LANES[2], y: 0, zOffset: 12.5, phase: 0 },
          { id: `sp-${key}-${idx}-2`, kind: 'flame_vent', x: TRACK_LANES[1], y: 0, zOffset: 15.0, phase: idx * 0.3 + Math.PI },
          { id: `sp-${key}-${idx}-3`, kind: 'spiked_roller', x: TRACK_LANES[1], y: 0, zOffset: 19.5, phase: 1.4 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[1], y: 0.95, zOffset: 5.5, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[1], y: 0.95, zOffset: 9.5, gold: false },
          { id: `spc-${idx}-2`, x: TRACK_LANES[0], y: 0.95, zOffset: 14.5, gold: false },
          ...rollerJumpArcCoins(`spc-${idx}-r`, TRACK_LANES[1], 19.5),
        ],
      };
    }
  }

  if (key === 'trials-6') {
    if (idx === 3 || idx === 17 || idx === 31) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'glider_chasm',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: idx === 31 ? '🪽 终极滑翔 · 乘风冲向圣殿终门' : '🪽 御风斩空峡 · 翼翔深渊掠夺星币',
        traps: [{ id: `sp-${key}-${idx}-glider`, kind: 'glider_gate', x: 0, y: 0, zOffset: 2.5, phase: 0 }],
        coins: gliderArcCoins(`spc-${idx}`, idx * 0.25),
      };
    }
    if (idx === 10) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_full',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '⚔️ 御风绝壁 · 左壁避刺凌空反跳对岸',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'wall_spike', x: -TRACK_HALF_WIDTH, y: 2.65, zOffset: 16.0, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'crossbow', x: TRACK_HALF_WIDTH, y: 0, zOffset: 11.0, phase: 0.4 },
        ],
        coins: pingPongCrossCoins(`spc-${idx}-pp`, 'left'),
      };
    }
    if (idx === 24) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '⚡ 光束空袭 · 避柱越束闪锤连加速',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'laser_bar', x: TRACK_LANES[1], y: 0, zOffset: 8.0, phase: 0.7 },
          { id: `sp-${key}-${idx}-1`, kind: 'mace', x: TRACK_LANES[0], y: 4.45, zOffset: 15.0, phase: 0.2 },
          { id: `sp-${key}-${idx}-2`, kind: 'boost_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 19.5, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[2], y: 0.95, zOffset: 5.5, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[2], y: 0.95, zOffset: 8.5, gold: false },
          { id: `spc-${idx}-wing`, x: 1.75, y: 1.85, zOffset: 8.0, gold: true },
          { id: `spc-${idx}-2`, x: TRACK_LANES[2], y: 0.95, zOffset: 14.5, gold: false },
          { id: `spc-${idx}-3`, x: TRACK_LANES[2], y: 1.05, zOffset: 19.5, gold: true },
        ],
      };
    }
  }

  if (key === 'trials-7') {
    if (idx === 3) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '👑 终焉第一乐章 · 断头铡光束滚筒协奏',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'guillotine', x: TRACK_LANES[0], y: 0, zOffset: 7.5, phase: 0.2 },
          { id: `sp-${key}-${idx}-1`, kind: 'laser_bar', x: TRACK_LANES[2], y: 0, zOffset: 13.0, phase: 0.8 },
          { id: `sp-${key}-${idx}-2`, kind: 'spiked_roller', x: TRACK_LANES[1], y: 0, zOffset: 19.0, phase: 1.1 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[1], y: 0.95, zOffset: 5.0, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[1], y: 0.95, zOffset: 7.8, gold: false },
          { id: `spc-${idx}-2`, x: TRACK_LANES[0], y: 0.95, zOffset: 12.8, gold: false },
          ...rollerJumpArcCoins(`spc-${idx}-r`, TRACK_LANES[1], 19.0),
        ],
        powerups: [
          { id: `spw-${key}-${idx}`, kind: 'shield_orb', x: TRACK_LANES[1], y: 1.25, zOffset: 5.2 },
        ],
      };
    }
    if (idx === 12) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'gap_full',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '👑 终焉第二乐章 · 绝壁墙刺蹬壁飞渡',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'wall_spike', x: TRACK_HALF_WIDTH, y: 2.65, zOffset: 16.0, phase: 0 },
          { id: `sp-${key}-${idx}-1`, kind: 'crossbow', x: -TRACK_HALF_WIDTH, y: 0, zOffset: 10.5, phase: 0.3 },
        ],
        coins: pingPongCrossCoins(`spc-${idx}-pp`, 'right'),
      };
    }
    if (idx === 20) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'glider_chasm',
        hasLeftWall: false,
        hasRightWall: false,
        hasRoof: false,
        isGatehouse: true,
        setPieceTitle: '🪽 终焉第三乐章 · 滑翔跃过死神深渊',
        traps: [{ id: `sp-${key}-${idx}-glider`, kind: 'glider_gate', x: 0, y: 0, zOffset: 2.5, phase: 0 }],
        coins: gliderArcCoins(`spc-${idx}`, 0.9),
      };
    }
    if (idx === 28) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '🔔 终焉第四乐章 · 爆桶低梁双摆锤突围',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'barrel', x: TRACK_LANES[0], y: 0, zOffset: 7.0, phase: 0.2 },
          { id: `sp-${key}-${idx}-1`, kind: 'mace', x: TRACK_LANES[2], y: 4.45, zOffset: 11.5, phase: 0.0 },
          { id: `sp-${key}-${idx}-2`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 16.5, phase: 0, span: TRACK_HALF_WIDTH },
          { id: `sp-${key}-${idx}-3`, kind: 'boost_pad', x: TRACK_LANES[1], y: 0.05, zOffset: 20.5, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[1], y: 0.95, zOffset: 6.5, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[1], y: 0.95, zOffset: 11.5, gold: false },
          ...slideCueCoins(`spc-${idx}-sl`, TRACK_LANES[1], 16.5, false),
          { id: `spc-${idx}-2`, x: TRACK_LANES[1], y: 1.0, zOffset: 20.5, gold: true },
        ],
      };
    }
    if (idx === 34) {
      return {
        index: idx,
        world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: true,
        hasRightWall: true,
        hasRoof,
        isGatehouse: true,
        setPieceTitle: '💀 死神终焉冲击 · 冲破所有终极机关！',
        traps: [
          { id: `sp-${key}-${idx}-0`, kind: 'guillotine', x: TRACK_LANES[1], y: 0, zOffset: 7.0, phase: 0.5 },
          { id: `sp-${key}-${idx}-1`, kind: 'sawblade', x: TRACK_LANES[0], y: 1.05, zOffset: 13.0, phase: 0.3 },
          { id: `sp-${key}-${idx}-2`, kind: 'spikes', x: TRACK_LANES[2], y: 0, zOffset: 13.0, phase: 0 },
          { id: `sp-${key}-${idx}-3`, kind: 'laser_bar', x: TRACK_LANES[1], y: 0, zOffset: 19.0, phase: 1.6 },
          { id: `sp-${key}-${idx}-4`, kind: 'boost_pad', x: TRACK_LANES[2], y: 0.05, zOffset: 20.0, phase: 0 },
        ],
        coins: [
          { id: `spc-${idx}-0`, x: TRACK_LANES[2], y: 0.95, zOffset: 5.0, gold: false },
          { id: `spc-${idx}-1`, x: TRACK_LANES[2], y: 0.95, zOffset: 7.5, gold: false },
          { id: `spc-${idx}-2`, x: TRACK_LANES[1], y: 0.95, zOffset: 12.8, gold: false },
          { id: `spc-${idx}-wing`, x: 1.75, y: 1.85, zOffset: 19.0, gold: true },
          { id: `spc-${idx}-3`, x: TRACK_LANES[2], y: 1.0, zOffset: 20.2, gold: true },
        ],
        powerups: [
          { id: `spw-${key}-${idx}`, kind: 'chrono_hourglass', x: TRACK_LANES[2], y: 1.25, zOffset: 5.2 },
        ],
      };
    }
  }

  return null;
}
