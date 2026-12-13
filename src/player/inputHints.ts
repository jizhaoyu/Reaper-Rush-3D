export type InputSource = 'keyboard' | 'touch' | 'gamepad';

const PRACTICE_HINTS: Record<InputSource, readonly string[]> = {
  keyboard: [
    '按 A / D 或 ← / →，分别移动到左侧和右侧。',
    '按 W / 空格起跳，松开后在空中再按一次，完成二段跳。',
    '接近前方横梁时按 S / Shift，保持低姿态穿过横梁。',
    '按住 A 或 D 跳向侧墙，贴墙后再按 W / 空格蹬离墙面。',
  ],
  touch: [
    '按屏幕左 / 右方向按钮，分别移动到左侧和右侧。',
    '按屏幕跳跃按钮起跳，松开后在空中再按一次，完成二段跳。',
    '接近前方横梁时按屏幕滑铲按钮，保持低姿态穿过横梁。',
    '按住屏幕左 / 右方向按钮并跳向侧墙，贴墙后再按跳跃按钮蹬离墙面。',
  ],
  gamepad: [
    '使用手柄方向键或左摇杆，分别移动到左侧和右侧。',
    '按手柄跳跃键起跳，松开后在空中再按一次，完成二段跳。',
    '接近前方横梁时按手柄滑铲键，保持低姿态穿过横梁。',
    '按住手柄方向跳向侧墙，贴墙后再按跳跃键蹬离墙面。',
  ],
};

export function getPracticeHint(lessonIndex: number, source: InputSource): string {
  return PRACTICE_HINTS[source][lessonIndex] ?? getInputHint(source);
}

export function getInputHint(source: InputSource): string {
  if (source === 'touch') return '屏幕左 / 右转向 · 跳跃按钮起跳 / 二段跳 · 滑铲按钮下滑 · 屏幕暂停按钮暂停';
  if (source === 'gamepad') return '方向键 / 左摇杆转向 · 跳跃键起跳 / 二段跳 · 滑铲键下滑 · Start 暂停';
  return 'A / D 或 ← / → 转向 · W / 空格跳跃 · S / Shift 滑铲 · Esc / P 暂停';
}

export function getPracticeCompleteHint(source: InputSource): string {
  if (source === 'touch') return '四项训练已完成！点屏幕暂停按钮返回菜单，或点重新练习。';
  if (source === 'gamepad') return '四项训练已完成！按 Start 返回菜单，或选择重新练习。';
  return '四项训练已完成！按 Esc 返回菜单，按 R 重新练习。';
}
