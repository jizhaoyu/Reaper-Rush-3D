import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FixedStepGameLoop } from '../src/core/gameLoop';

describe('FixedStepGameLoop render scheduling', () => {
  let now: number;
  let nextId: number;
  let queued: Map<number, FrameRequestCallback>;

  beforeEach(() => {
    now = 0;
    nextId = 1;
    queued = new Map();
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      const id = nextId++;
      queued.set(id, callback);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => queued.delete(id));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function advanceFrames(count: number, hz = 120): void {
    for (let i = 0; i < count; i++) {
      now += 1000 / hz;
      const callbacks = [...queued.values()];
      queued.clear();
      for (const callback of callbacks) callback(now);
    }
  }

  it('limits menu rendering without slowing physics or losing real animation time', () => {
    let simulated = 0;
    const renders: number[] = [];
    const loop = new FixedStepGameLoop({
      onFixedUpdate: (dt) => { simulated += dt; },
      onRender: (_alpha, dt) => renders.push(dt),
    });
    loop.setRenderFps(30);
    loop.start();
    advanceFrames(120);

    expect(renders.length).toBeGreaterThanOrEqual(29);
    expect(renders.length).toBeLessThanOrEqual(31);
    expect(simulated).toBeCloseTo(1, 2);
    expect(loop.fps).toBeGreaterThanOrEqual(28);
    expect(loop.fps).toBeLessThanOrEqual(32);
    loop.setRenderFps(0);
    advanceFrames(1);
    // Flush the partial interval too: every RAF's elapsed time must reach the renderer exactly once.
    expect(renders.reduce((sum, dt) => sum + dt, 0)).toBeCloseTo(121 / 120, 8);
    loop.stop();
  });

  it('renders a paused scene at 15 fps with full elapsed time and no physics updates', () => {
    let updates = 0;
    const renders: number[] = [];
    const loop = new FixedStepGameLoop({
      onFixedUpdate: () => updates++,
      onRender: (_alpha, dt) => renders.push(dt),
    });
    loop.timeScale = 0;
    loop.setRenderFps(15);
    loop.start();
    advanceFrames(240);

    expect(updates).toBe(0);
    expect(renders.length).toBeGreaterThanOrEqual(29);
    expect(renders.length).toBeLessThanOrEqual(31);
    expect(renders.slice(1).every((dt) => dt >= 0.058)).toBe(true);
    expect(loop.fps).toBeGreaterThanOrEqual(14);
    expect(loop.fps).toBeLessThanOrEqual(16);
    loop.setRenderFps(0);
    advanceFrames(1);
    expect(renders.reduce((sum, dt) => sum + dt, 0)).toBeCloseTo(241 / 120, 8);
    loop.stop();
  });

  it('restores native rendering immediately after leaving the menu', () => {
    let renderCount = 0;
    let simulated = 0;
    const loop = new FixedStepGameLoop({
      onFixedUpdate: (dt) => { simulated += dt; },
      onRender: () => renderCount++,
    });
    loop.setRenderFps(30);
    loop.start();
    advanceFrames(120);
    const menuRenders = renderCount;
    loop.setRenderFps(0);
    advanceFrames(144, 144);

    expect(renderCount - menuRenders).toBe(144);
    expect(simulated).toBeCloseTo(2, 2);
    loop.stop();
  });

  it('does not catch up hidden time when a stopped loop resumes', () => {
    const steps: number[] = [];
    const renders: number[] = [];
    const loop = new FixedStepGameLoop({
      onFixedUpdate: (dt) => steps.push(dt),
      onRender: (_alpha, dt) => renders.push(dt),
    });
    loop.setRenderFps(30);
    loop.start();
    advanceFrames(4);
    loop.stop();
    const stoppedUpdates = steps.length;
    advanceFrames(1200);
    expect(steps.length).toBe(stoppedUpdates);
    expect(queued.size).toBe(0);

    loop.start();
    advanceFrames(1, 60);
    expect(steps.length - stoppedUpdates).toBeLessThanOrEqual(2);
    expect(renders.at(-1)).toBeCloseTo(1 / 60);
    loop.stop();
  });

  it('does not repay skipped renders as a burst when a slow machine recovers', () => {
    let renderCount = 0;
    const loop = new FixedStepGameLoop({
      onFixedUpdate: () => {},
      onRender: () => renderCount++,
    });
    loop.setRenderFps(30);
    loop.start();
    advanceFrames(40, 20);
    const slowRenders = renderCount;
    advanceFrames(120);

    expect(renderCount - slowRenders).toBeGreaterThanOrEqual(29);
    expect(renderCount - slowRenders).toBeLessThanOrEqual(31);
    loop.stop();
  });

  it('does not schedule another frame when a render callback stops the loop', () => {
    const loop = new FixedStepGameLoop({
      onFixedUpdate: () => {},
      onRender: () => loop.stop(),
    });
    loop.start();
    advanceFrames(1);
    expect(queued.size).toBe(0);
  });

  it('runs frame input before physics on every RAF even while paused at 15 fps', () => {
    const order: string[] = [];
    let frames = 0;
    let updates = 0;
    let renders = 0;
    const loop = new FixedStepGameLoop({
      onFrame: () => { frames++; order.push('input'); },
      onFixedUpdate: () => { updates++; order.push('physics'); },
      onRender: () => renders++,
    });
    loop.timeScale = 0;
    loop.setRenderFps(15);
    loop.start();
    advanceFrames(120);
    expect(frames).toBe(120);
    expect(updates).toBe(0);
    expect(renders).toBeLessThan(18);
    loop.timeScale = 1;
    order.length = 0;
    advanceFrames(1, 60);
    expect(order[0]).toBe('input');
    expect(order).toContain('physics');
    loop.stop();
  });

  it('exits immediately when frame input stops the loop', () => {
    let updates = 0;
    let renders = 0;
    const loop = new FixedStepGameLoop({
      onFrame: () => loop.stop(),
      onFixedUpdate: () => updates++,
      onRender: () => renders++,
    });
    loop.start();
    advanceFrames(1, 20);
    expect(updates).toBe(0);
    expect(renders).toBe(0);
    expect(queued.size).toBe(0);
  });

  it('discards remaining substeps when a fixed update pauses the loop', () => {
    let updates = 0;
    let alpha = -1;
    const loop = new FixedStepGameLoop({
      onFixedUpdate: () => { updates++; loop.timeScale = 0; },
      onRender: (value) => { alpha = value; },
    });
    loop.start();
    advanceFrames(1, 20);
    expect(updates).toBe(1);
    expect(alpha).toBe(0);
    loop.timeScale = 1;
    advanceFrames(1, 240);
    expect(updates).toBe(1);
    loop.stop();
  });
});
