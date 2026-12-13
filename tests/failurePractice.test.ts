import { describe, expect, it } from 'vitest';
import { ParkourPhysics } from '../src/player/parkourPhysics';
import { FailurePracticeSession, FailurePracticeHistory } from '../src/player/failurePractice';
import { DAILY_SKILLS } from '../src/core/dailyChallenge';

const input = { moveX: 0, jumpPressed: false, jumpHeld: false, slidePressed: false, slideHeld: false };
const floor = { hasFloor: true, hasLeftWall: true, hasRightWall: true };
const checkpoint = (distance: number) => {
  const player = new ParkourPhysics({ ...DAILY_SKILLS }, 12, 18);
  player.distance = distance;
  player.z = -distance;
  return { player, elapsed: 18, trapClock: 16, segments: [], traps: [] };
};

describe('失败点专项练习', () => {
  it('选择失败点前约30米的快照，历史缓存有界且新局清空', () => {
    const history = new FailurePracticeHistory();
    for (let distance = 0; distance <= 200; distance += 4) history.record(checkpoint(distance));
    expect(history.forFailure(200)?.player.distance).toBe(168);
    expect(history.size).toBeLessThanOrEqual(16);
    history.clear();
    expect(history.forFailure(200)).toBeNull();
  });

  it('克隆原始物理状态，每次短练起点一致而且不污染快照', () => {
    const source = checkpoint(40);
    source.player.step(1 / 120, { ...input, jumpPressed: true, jumpHeld: true }, floor);
    const session = new FailurePracticeSession(source, 70);
    const first = session.createPlayer();
    const second = session.createPlayer();
    for (let i = 0; i < 20; i++) {
      first.step(1 / 120, input, floor);
      second.step(1 / 120, input, floor);
    }
    expect(first.distance).toBe(second.distance);
    expect(first.y).toBe(second.y);
    expect(source.player.distance).toBeLessThan(first.distance);
    expect(session.createPlayer().distance).toBe(source.player.distance);
  });

  it('必须越过失败机关，碰撞清零连续通过，三次无伤才完成', () => {
    const session = new FailurePracticeSession(checkpoint(40), 70);
    expect(session.observe(69, false)).toBe('running');
    expect(session.observe(80, false)).toBe('passed');
    expect(session.streak).toBe(1);
    expect(session.observe(71, true)).toBe('failed');
    expect(session.streak).toBe(0);
    session.observe(80, false);
    session.observe(80, false);
    expect(session.complete).toBe(false);
    expect(session.observe(80, false)).toBe('complete');
    expect(session.streak).toBe(3);
    expect(session.observe(90, true)).toBe('complete');
  });
});
