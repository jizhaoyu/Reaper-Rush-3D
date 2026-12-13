import { describe, expect, it } from 'vitest';
import { PracticeCourse, PRACTICE_LENGTH } from '../src/player/practiceCourse';

describe('分步键盘训练', () => {
  it('没有完成操作时保持本步骤，跨步骤操作不会提前通关', () => {
    const course = new PracticeCourse();
    course.observe({ x: 0, action: 'DOUBLE_JUMP', wallBounced: true });
    expect(course.finishAttempt()).toBe(false);
    expect(course.lessonIndex).toBe(0);
    expect(course.complete).toBe(false);
  });

  it('依次要求左右转向、二段跳、滑铲和蹬墙，结束后保持完成', () => {
    const course = new PracticeCourse();
    course.observe({ x: -4, action: 'RUN' });
    expect(course.satisfied).toBe(false);
    course.observe({ x: 4, action: 'RUN' });
    expect(course.satisfied).toBe(true);
    expect(course.finishAttempt()).toBe(true);
    expect(course.lessonIndex).toBe(1);
    course.observe({ x: 0, action: 'JUMP' });
    expect(course.satisfied).toBe(false);
    course.observe({ x: 0, action: 'DOUBLE_JUMP' });
    course.finishAttempt();
    course.observe({ x: 0, action: 'SLIDE', distance: 34 });
    course.finishAttempt();
    course.observe({ x: -5.8, action: 'WALL_RUN_L' });
    expect(course.satisfied).toBe(false);
    course.observe({ x: -4, action: 'JUMP', wallBounced: true });
    course.finishAttempt();
    expect(course.complete).toBe(true);
    expect(course.finishAttempt()).toBe(false);
  });

  it('过早滑铲不能算作成功穿梁，失败重练清掉半完成动作', () => {
    const course = new PracticeCourse();
    course.observe({ x: -4, action: 'RUN' });
    course.finishAttempt();
    course.observe({ x: 4, action: 'RUN' });
    expect(course.satisfied).toBe(false);
    course.observe({ x: -4, action: 'RUN' });
    course.finishAttempt();
    course.observe({ x: 0, action: 'DOUBLE_JUMP' });
    course.finishAttempt();
    course.observe({ x: 0, action: 'SLIDE', distance: 5 });
    expect(course.satisfied).toBe(false);
    course.observe({ x: 0, action: 'SLIDE', distance: 34 });
    expect(course.satisfied).toBe(true);
  });

  it('训练路段连续铺地、有双侧墙且没有金币或消耗道具', () => {
    const course = new PracticeCourse();
    const segments = Array.from({ length: 5 }, (_, i) => course.segment(i));
    expect(PRACTICE_LENGTH).toBeLessThanOrEqual(segments.length * 24);
    expect(segments.every(s => s.floor === 'solid' && s.hasLeftWall && s.hasRightWall)).toBe(true);
    expect(segments.every(s => s.coins.length === 0 && !s.powerups?.length)).toBe(true);
    expect(segments.map(s => s.zStart)).toEqual([0, -24, -48, -72, -96]);
  });
});
