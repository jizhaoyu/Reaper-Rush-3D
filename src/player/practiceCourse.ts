import type { ParkourActionState, TrackSegmentSpec } from '../core/types';
import { SEGMENT_LENGTH } from '../core/constants';

export const PRACTICE_LENGTH = 72;
const LESSONS = [
  { name: '连续转向', hint: '按 A / D 或 ← / →，分别移动到左侧和右侧。' },
  { name: '二段跳', hint: '按 W / 空格起跳，松开后在空中再按一次，完成二段跳。' },
  { name: '滑铲穿梁', hint: '接近前方横梁时按 S / Shift，保持低姿态穿过横梁。' },
  { name: '贴墙与蹬墙', hint: '按住 A 或 D 跳向侧墙，贴墙后再按 W / 空格蹬离墙面。' },
] as const;

interface PracticeObservation {
  x: number;
  action: ParkourActionState;
  distance?: number;
  wallBounced?: boolean;
}

export class PracticeCourse {
  public lessonIndex = 0;
  public complete = false;
  public satisfied = false;
  private reachedLeft = false;
  private reachedRight = false;
  private attachedWall = false;

  get title(): string { return LESSONS[this.lessonIndex].name; }
  get progress(): string { return `${this.complete ? 4 : this.lessonIndex + 1} / 4 · ${this.title}`; }
  get hint(): string {
    if (this.complete) return '四项训练已完成！按 Esc 返回菜单，按 R 重新练习。';
    if (this.satisfied) return '动作完成！继续跑到本段终点，进入下一项训练。';
    return LESSONS[this.lessonIndex].hint;
  }

  observe(sample: PracticeObservation): void {
    if (this.complete || this.satisfied) return;
    if (this.lessonIndex === 0) {
      this.reachedLeft ||= sample.x <= -3.5;
      this.reachedRight ||= sample.x >= 3.5;
      this.satisfied = this.reachedLeft && this.reachedRight;
    } else if (this.lessonIndex === 1) {
      this.satisfied = sample.action === 'DOUBLE_JUMP';
    } else if (this.lessonIndex === 2) {
      this.satisfied = sample.action === 'SLIDE' && Math.abs((sample.distance ?? 0) - 34) <= 1.1;
    } else {
      this.attachedWall ||= sample.action === 'WALL_RUN_L' || sample.action === 'WALL_RUN_R';
      this.satisfied = this.attachedWall && Boolean(sample.wallBounced);
    }
  }

  /** Called only at the finish line. A failed attempt resets its own partial progress. */
  finishAttempt(): boolean {
    if (this.complete) return false;
    const passed = this.satisfied;
    if (passed) {
      if (this.lessonIndex === LESSONS.length - 1) this.complete = true;
      else this.lessonIndex++;
    }
    this.resetAttempt();
    return passed;
  }

  resetAttempt(): void {
    this.satisfied = this.complete;
    this.reachedLeft = this.reachedRight = this.attachedWall = false;
  }

  segment(index: number): TrackSegmentSpec {
    return {
      index, world: 'manor', zStart: 0 - index * SEGMENT_LENGTH, length: SEGMENT_LENGTH,
      floor: 'solid', hasLeftWall: true, hasRightWall: true, hasRoof: false,
      isFinish: index === 3, coins: [],
      traps: this.lessonIndex === 2 && index === 1
        ? [{ id: 'practice-beam', kind: 'low_beam', x: 0, y: 1.05, zOffset: 10, phase: 0 }]
        : [],
    };
  }
}
