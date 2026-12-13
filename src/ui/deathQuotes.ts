import type { DeathCause, TrapKind } from '../core/types';

const DARK_QUOTES: Record<DeathCause, string[]> = {
  SLICED: [
    '费雷德亲身验证了圆锯的出厂锋利度。',
    '一分为二不是问题，问题是下半身还在往前跑。',
    '下次记得躲开那片会唱歌的钢锯片！',
    '提示：擦肩而过算特技加分，撞上去算减员。',
  ],
  CRUSHED: [
    '费雷德成功转型为一张 2D 贴纸。',
    '重力与千斤巨石联手给费雷德做了个深度按摩。',
    '古堡天花板表示：这个身高我不太满意。',
    '红光预警地板已经闪成迪厅灯了，下次快闪开！',
  ],
  IMPALED: [
    '地刺表示：欢迎光临，请留步！',
    '费雷德今天解锁了“人形刺猬”限定称号。',
    '飞箭虽快，但滑铲和跳跃更快！',
    '看见地面铁板抖动就该起跳啦！',
  ],
  BURNED: [
    '外焦里嫩，死神点了一份七分熟费雷德。',
    '提示：红色火药桶不是免费加速道具。',
    '喷火口喷得很有节奏，只是费雷德没踩对拍子。',
    '岩浆和烈焰可不吃“心静自然凉”那一套。',
  ],
  FALL: [
    '地心引力永远是费雷德最忠实的粉丝。',
    '深渊回荡着那声熟悉的惨叫：啊啊啊啊啊——',
    '去商店买个「安全弹簧」吧，深渊真的太深了！',
    '飞檐走壁记得及时蹬向对侧墙壁，别在墙上耗尽体力！',
  ],
};

const REAPER_QUOTES_DARK = [
  '死神 Grimmy 追上了费雷德：你的灵魂已签收！',
  '绊倒一时爽，回头死神举镰刀。',
  'Grimmy 满意地擦了擦镰刀：两分钟后再来跑一局！',
  '多秀几次极限擦肩和加速板，Grimmy 就只能吃尾气！',
];

const MILD_QUOTES: Record<DeathCause, string[]> = {
  SLICED: [
    '哎呀！费雷德像乐高积木一样啪嗒散了一地！',
    '机关太调皮，把费雷德弹得满头金星！',
    '咔嚓一声变拼图，按 R 键一秒满血拼回来！',
  ],
  CRUSHED: [
    '咚！费雷德变成了卡通弹簧饼，马上弹回来！',
    '被大石头撞得晕头转向，星星绕着头顶转三圈！',
    '看到地面红光预警框，提前换道就能帅气溜走！',
  ],
  IMPALED: [
    '嗷呜！踩到尖刺机关，跳起来三丈高！',
    '被弹飞出赛道啦，下次记得提前起跳或滑铲！',
    '城墙冷箭来袭时按 S 滑铲，稳稳从箭下钻过！',
  ],
  BURNED: [
    '轰隆！炸出一团卡通黑烟，发型变得更爆炸了！',
    '好烫好烫！费雷德被喷火口熏成了小花猫！',
    '火柱是有节奏交替喷发的，找准空档一口气冲过去！',
  ],
  FALL: [
    '扑通！掉进云雾深坑啦，呼叫安全弹簧救援！',
    '脚底打滑坠崖，记得贴墙跑或用二段跳哦！',
    '商店的「安全弹簧」关键时刻能把你直接弹回赛道！',
  ],
};

const REAPER_QUOTES_MILD = [
  '小死神 Grimmy 拍了拍你的肩膀：抓到你啦，再来一局！',
  '绊倒减速被死神追上啦，升级「快速起身」就能甩开他！',
  '踩上绿色加速板或贴地钻梁连击，立刻拉开安全距离！',
];

let lastPickedQuote = '';

export function pickDeathQuote(cause: DeathCause, byReaper: boolean, mildMode: boolean): string {
  const pool = byReaper
    ? mildMode
      ? REAPER_QUOTES_MILD
      : REAPER_QUOTES_DARK
    : mildMode
    ? MILD_QUOTES[cause]
    : DARK_QUOTES[cause];
  if (!pool || pool.length === 0) {
    return '按 R 键立即开启下一局狂奔！';
  }
  const candidates = pool.length > 1 ? pool.filter((q) => q !== lastPickedQuote) : pool;
  const pick = candidates[Math.floor(Math.random() * candidates.length)] ?? pool[0];
  lastPickedQuote = pick;
  return pick;
}

export const DEATH_CAUSE_LABEL: Record<DeathCause, { dark: string; mild: string }> = {
  SLICED: { dark: '致命切割', mild: '积木散架' },
  CRUSHED: { dark: '千斤碾压', mild: '晕头转向' },
  IMPALED: { dark: '机关穿刺', mild: '弹簧弹飞' },
  BURNED: { dark: '烈焰爆燃', mild: '熏成花猫' },
  FALL: { dark: '坠入深渊', mild: '脚滑落坑' },
};

export const TRAP_DISPLAY_NAME: Record<TrapKind, string> = {
  sawblade: '移动圆锯',
  mace: '巨型摆锤',
  spikes: '伸缩地刺',
  falling_ceiling: '塌陷天花板',
  barrel: '火药木桶',
  boost_pad: '加速地板',
  jump_pad: '弹簧跳板',
  low_beam: '低矮横梁',
  flame_vent: '烈焰喷火口',
  rolling_boulder: '迎面滚石',
  stalactite: '坠落钟乳石',
  beartrap: '捕兽铁夹',
  crossbow: '城墙冷箭',
  glider_gate: '滑翔风门',
  stumble_crate: '障碍木箱',
  guillotine: '重型断头铡',
  wall_spike: '绝壁墙刺',
  laser_bar: '旋转激光柱',
  spiked_roller: '尖刺滚筒',
};

export const TRAP_COUNTERPLAY_TIP: Record<TrapKind, string> = {
  sawblade: '留意地面锯轨方向与节奏，提前横移换道或贴近安全侧通过。',
  mace: '观察摆锤晃动幅度，趁锤头摆向高处一侧时果断从下方或对侧穿行。',
  spikes: '听到警告或看到铁板微颤亮光时提前按 W / Space 起跳越过。',
  falling_ceiling: '盯紧地面红光预警区，未砸落前第一时间向左右空闲跑道闪避。',
  barrel: '尽量绕开红色火药桶；引爆虽不致命但会大幅减速并引来死神。',
  boost_pad: '主动踩上绿色加速板能迅速拉开与死神的距离并冲过长距危险带。',
  jump_pad: '正对跳板中心起跳可稳稳吃到高空金币并越过前方地面陷阱群。',
  low_beam: '靠近低梁前按 S / Shift（或下划）滑铲贴地钻过，顺带触发特技加分。',
  flame_vent: '喷火口按节奏交替喷发，趁熄火间隙或使用高跳/换道快速穿过。',
  rolling_boulder: '顺着地面红色滚动轨迹预判来向，提前横移到相邻空闲车道。',
  stalactite: '发现地面落石红圈准星时立刻横向避让，切勿停留在红圈正中。',
  beartrap: '捕兽夹会弹飞并打断节奏，看清地面金属锯齿轮廓后用小跳越过。',
  crossbow: '听到弦响或看到地面瞄准线时按 S 滑铲压低身位，或横向错位躲箭。',
  glider_gate: '穿过风门后保持方向微调即可滑翔掠过深渊，按 S 可随时速降落地。',
  stumble_crate: '木箱可绕道避开，若来不及也可跳起踩顶或保持距离防止死神贴脸。',
  guillotine: '盯紧断头铡刀柄抬升瞬间冲刺穿过，或贴地快速通过落刀间隙。',
  wall_spike: '飞檐走壁前先看清墙面带刺铁板高度，低跳或蹬壁反跳换到对侧墙面！',
  laser_bar: '预判激光扫射角度：低位光束起跳跃过，高位光束按 S 滑铲钻过。',
  spiked_roller: '滚筒横扫车道前先看清滚向，提前跃至上空或横移切到未封锁跑道。',
};

const CAUSE_FALLBACK_TIP: Record<DeathCause, string> = {
  SLICED: '遇到利刃机关时优先观察移动轨迹，预留一车道空间并通过跳/滑错开判定。',
  CRUSHED: '留意地面红光落点提示，发现头顶或前方重物下压时立即横向变道。',
  IMPALED: '地面尖刺与墙面飞箭分别用「起跳」和「滑铲」应对，切忌盲目直线硬冲。',
  BURNED: '火山喷火与激光柱都有清晰闪烁前兆，踩准熄灭或抬起窗口即可安全通过。',
  FALL: '断桥处善用二段跳与两侧飞檐走壁，商店升级「安全弹簧」可提供深渊自救！',
};

export function pickCounterplayTip(
  cause: DeathCause | null,
  killerTrap?: TrapKind,
  deathByReaper = false,
  mildMode = false
): string {
  if (deathByReaper) {
    return mildMode
      ? '少碰木箱与低梁减速、多踩加速板和二段跳特技连击，小死神就追不上你啦！'
      : '避免踩夹/撞梁减速，主动吃加速板与滑铲/擦肩连击可直接震退死神 Grimmy！';
  }
  if (killerTrap && TRAP_COUNTERPLAY_TIP[killerTrap]) {
    return TRAP_COUNTERPLAY_TIP[killerTrap];
  }
  if (cause && CAUSE_FALLBACK_TIP[cause]) {
    return CAUSE_FALLBACK_TIP[cause];
  }
  return '多利用贴墙飞檐、低梁滑铲与二段跳组合路线，商店升级护盾与弹簧也能大幅提高容错！';
}
