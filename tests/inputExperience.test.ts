import { afterEach, describe, expect, it, vi } from 'vitest';
import { FixedStepGameLoop } from '../src/core/gameLoop';
import { InputController, type GamepadLike } from '../src/player/inputController';
import type { PlayerInputFrame } from '../src/core/types';

function makePad(pressed: number[] = [], stickX = 0): GamepadLike {
  return {
    axes: [stickX, 0],
    buttons: Array.from({ length: 16 }, (_, index) => ({ pressed: pressed.includes(index) })),
  };
}

function keyboard(input: InputController) {
  const listeners = new Map<string, (ev: unknown) => void>();
  input.attach({
    addEventListener: (type: string, fn: (ev: unknown) => void) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
  } as unknown as Window);
  return (code: string, target: unknown = null, type = 'keydown') => {
    let prevented = false;
    listeners.get(type)?.({ code, target, repeat: false, preventDefault: () => { prevented = true; } });
    return prevented;
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('input experience', () => {
  it('handles Start pause, release, resume, holding, and disconnect outside physics at 15 fps', () => {
    let now = 0;
    let queued: FrameRequestCallback | undefined;
    let pad: GamepadLike | null = makePad();
    let paused = false;
    let toggles = 0;
    const frames: PlayerInputFrame[] = [];
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { queued = callback; return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => { queued = undefined; });
    const input = new InputController({ onPauseToggle: () => {
      toggles++;
      paused = !paused;
      loop.timeScale = paused ? 0 : 1;
      loop.setRenderFps(paused ? 15 : 0);
      input.reset();
    } });
    expect(typeof input.pollControlButtons).toBe('function');
    const loop = new FixedStepGameLoop({
      onFrame: () => input.pollControlButtons(pad),
      onFixedUpdate: () => frames.push(input.consumeFrame(pad)),
      onRender: () => {},
    });
    const advance = (buttons?: number[]) => {
      if (buttons) pad = makePad(buttons);
      now += 1000 / 120;
      const callback = queued;
      queued = undefined;
      callback?.(now);
    };
    loop.start();
    advance([]);
    advance([9]);
    expect(paused).toBe(true);
    const updatesAtPause = frames.length;
    for (let i = 0; i < 12; i++) advance([9]);
    expect(toggles).toBe(1);
    expect(frames.length).toBe(updatesAtPause);
    advance([]);
    advance([0]);
    advance([0, 9]);
    expect(paused).toBe(false);
    expect(toggles).toBe(2);
    for (let i = 0; i < 8; i++) advance([0, 9]);
    expect(toggles).toBe(2);
    expect(frames.slice(updatesAtPause).some((frame) => frame.jumpPressed)).toBe(false);
    const beforeFreshJump = frames.length;
    advance([]);
    advance([0]);
    advance([0]);
    expect(frames.slice(beforeFreshJump).some((frame) => frame.jumpPressed)).toBe(true);
    pad = null;
    advance();
    advance([9]);
    expect(paused).toBe(true);
    expect(toggles).toBe(3);
    loop.stop();
  });

  it('does not let gameplay consumption dispatch Start or swallow a new jump edge', () => {
    let pauses = 0;
    const input = new InputController({ onPauseToggle: () => pauses++ });
    const pad = makePad([0, 9]);
    const frame = input.consumeFrame(pad);
    expect(pauses).toBe(0);
    expect(frame.jumpPressed).toBe(true);
    input.pollControlButtons(pad);
    expect(pauses).toBe(1);
    input.pollControlButtons(makePad());
    input.pollControlButtons(makePad([0]));
    input.consumeFrame(makePad());
    expect(input.consumeFrame(makePad([0])).jumpPressed).toBe(true);
  });

  it('preserves pause edges across resets and clears them after gamepad disconnection', () => {
    let pauses = 0;
    const input = new InputController({ onPauseToggle: () => { pauses++; input.reset(); } });
    expect(typeof input.pollControlButtons).toBe('function');
    input.pollControlButtons(makePad([9]));
    input.pollControlButtons(makePad([9]));
    expect(pauses).toBe(1);
    input.pollControlButtons(null);
    input.pollControlButtons(makePad([9]));
    expect(pauses).toBe(2);
  });

  it('samples but suppresses Start inside a dialog so a held press cannot leak on close', () => {
    let pauses = 0;
    const input = new InputController({ onPauseToggle: () => pauses++ });
    expect(typeof input.pollControlButtons).toBe('function');
    input.pollControlButtons(makePad(), false);
    input.pollControlButtons(makePad([9]), false);
    expect(pauses).toBe(0);
    input.pollControlButtons(makePad([9]), true);
    expect(pauses).toBe(0);
    input.pollControlButtons(makePad(), false);
    input.pollControlButtons(makePad([9]), true);
    expect(pauses).toBe(1);
  });

  it('suppresses a jump newly held between the last paused poll and keyboard resume', () => {
    let pad = { ...makePad(), connected: true };
    vi.stubGlobal('navigator', { getGamepads: () => [pad] });
    const input = new InputController();
    input.pollControlButtons();
    // A keyboard/menu resume can happen before the next RAF samples the pad again.
    pad = { ...makePad([0]), connected: true };
    input.reset();
    expect(input.consumeFrame().jumpPressed).toBe(false);
    pad = { ...makePad(), connected: true };
    input.consumeFrame();
    pad = { ...makePad([0]), connected: true };
    expect(input.consumeFrame().jumpPressed).toBe(true);
  });

  it('leaves native controls and editable targets in charge of their keyboard actions', () => {
    let hotkeys = 0;
    const input = new InputController({ onPauseToggle: () => hotkeys++, onQuickRestart: () => hotkeys++ });
    const press = keyboard(input);
    for (const tag of ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'SUMMARY']) {
      const target = { tagName: tag };
      expect(press('ArrowLeft', target)).toBe(false);
      expect(press('Space', target)).toBe(false);
      press('KeyP', target);
      press('KeyR', target);
    }
    const editable = { isContentEditable: true };
    press('Space', editable);
    const nestedControl = { closest: () => ({ tagName: 'BUTTON' }) };
    expect(press('Space', nestedControl)).toBe(false);
    expect(hotkeys).toBe(0);
    expect(input.consumeFrame(null)).toEqual({ moveX: 0, jumpPressed: false, jumpHeld: false, slidePressed: false, slideHeld: false });
    expect(press('Space')).toBe(true);
    expect(input.consumeFrame(null).jumpPressed).toBe(true);
  });

  it('tracks meaningful input without letting idle or drifting gamepads take over hints', () => {
    const input = new InputController();
    const press = keyboard(input);
    expect(input.lastInputSource).toBe('keyboard');
    input.setVirtualState('jump', true);
    expect(input.lastInputSource).toBe('touch');
    input.consumeFrame(makePad([], 0.08));
    input.consumeFrame(makePad([], -0.17));
    expect(input.lastInputSource).toBe('touch');
    input.consumeFrame(makePad([], 0.75));
    expect(input.lastInputSource).toBe('gamepad');
    press('KeyA');
    input.consumeFrame(makePad([], 0.75));
    expect(input.lastInputSource).toBe('keyboard');
    input.consumeFrame(makePad([1], 0.75));
    expect(input.lastInputSource).toBe('gamepad');
    input.feedTouchStart(1, 0, 100);
    input.feedTouchMove(1, 0, 50);
    expect(input.lastInputSource).toBe('touch');
    input.reset();
    expect(input.lastInputSource).toBe('touch');
    input.consumeFrame(makePad());
    expect(input.lastInputSource).toBe('touch');
    press('KeyZ');
    expect(input.lastInputSource).toBe('touch');
  });
});
