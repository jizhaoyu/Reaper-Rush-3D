import type { PlayerInputFrame } from '../core/types';
import type { InputSource } from './inputHints';

const GAME_KEYS = new Set([
  'KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'KeyW', 'ArrowUp', 'Space',
  'KeyS', 'ArrowDown', 'ShiftLeft', 'ShiftRight', 'Escape', 'KeyP', 'KeyR',
  'KeyG', 'KeyM', 'Digit1', 'Digit2', 'KeyQ', 'KeyE',
]);

const UI_CONTROL_SELECTOR = 'input, textarea, select, button, summary, a[href], [contenteditable]:not([contenteditable="false"]), [role="button"], [role="slider"], [role="textbox"], [role="combobox"], [role="checkbox"], [role="radio"], [role="switch"]';

function isUiControl(target: EventTarget | null): boolean {
  // Duck typing also supports headless input tests without a global HTMLElement.
  const element = target as { tagName?: string; isContentEditable?: boolean; closest?: (selector: string) => unknown } | null;
  return Boolean(element && (
    element.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'SUMMARY'].includes(element.tagName?.toUpperCase() ?? '') ||
    element.closest?.(UI_CONTROL_SELECTOR)
  ));
}

function readPadState(pad: GamepadLike | null) {
  const stickX = pad?.axes[0] ?? 0;
  const left = Boolean(pad?.buttons[14]?.pressed);
  const right = Boolean(pad?.buttons[15]?.pressed);
  return {
    moveX: left || right ? (right ? 1 : 0) - (left ? 1 : 0) : Math.abs(stickX) > 0.18 ? Math.max(-1, Math.min(1, stickX)) : 0,
    jump: Boolean(pad?.buttons[0]?.pressed || pad?.buttons[4]?.pressed || pad?.buttons[5]?.pressed),
    slide: Boolean(pad?.buttons[1]?.pressed || pad?.buttons[2]?.pressed || pad?.buttons[6]?.pressed || pad?.buttons[7]?.pressed),
    pause: Boolean(pad?.buttons[9]?.pressed),
  };
}

export interface HotkeyCallbacks {
  onPauseToggle?: () => void;
  onQuickRestart?: () => void;
  onMildToggle?: () => void;
  onMuteToggle?: () => void;
  onUseItem1?: () => void;
  onUseItem2?: () => void;
}

export interface GamepadLike {
  axes: readonly number[];
  buttons: readonly { pressed: boolean }[];
  vibrationActuator?: {
    playEffect?: (
      type: string,
      params: { duration: number; strongMagnitude: number; weakMagnitude: number }
    ) => Promise<unknown> | void;
  };
}

export class InputController {
  private keys = new Set<string>();
  private lastHorizontalDir: -1 | 0 | 1 = 0;
  private queuedJump = false;
  private queuedSlide = false;
  private prevPadJump = false;
  private prevPadSlide = false;
  private prevPadPause = false;
  private padJumpHeld = false;
  private padSlideHeld = false;
  private lastPadSignature = '';
  private inputSource: InputSource = 'keyboard';
  private touchActiveId: number | null = null;
  private touchStartX = 0;
  private touchAnchorY = 0;
  private touchMoveX = 0;
  private touchLastSwipeY: -1 | 0 | 1 = 0;
  private virtualLeft = false;
  private virtualRight = false;
  private virtualJump = false;
  private virtualSlide = false;
  private callbacks: HotkeyCallbacks;

  constructor(callbacks: HotkeyCallbacks = {}) {
    this.callbacks = callbacks;
  }

  get lastInputSource(): InputSource { return this.inputSource; }

  attach(target: Window = window): void {
    target.addEventListener('keydown', this.handleKeyDown);
    target.addEventListener('keyup', this.handleKeyUp);
    target.addEventListener('blur', this.handleBlur);
    target.addEventListener('touchstart', this.handleTouchStart, { passive: true });
    target.addEventListener('touchmove', this.handleTouchMove, { passive: true });
    target.addEventListener('touchend', this.handleTouchEnd, { passive: true });
    target.addEventListener('touchcancel', this.handleTouchEnd, { passive: true });
  }

  detach(target: Window = window): void {
    target.removeEventListener('keydown', this.handleKeyDown);
    target.removeEventListener('keyup', this.handleKeyUp);
    target.removeEventListener('blur', this.handleBlur);
    target.removeEventListener('touchstart', this.handleTouchStart);
    target.removeEventListener('touchmove', this.handleTouchMove);
    target.removeEventListener('touchend', this.handleTouchEnd);
    target.removeEventListener('touchcancel', this.handleTouchEnd);
  }

  reset(): void {
    // Keyboard/menu resume can run between RAF polls; synchronize any newly held pad action too.
    const pad = this.getActiveGamepad();
    const padState = pad ? readPadState(pad) : null;
    this.keys.clear();
    this.lastHorizontalDir = 0;
    this.queuedJump = false;
    this.queuedSlide = false;
    // Pause/resume clears gameplay queues, but held pad actions need a release before a new edge.
    this.prevPadJump = padState?.jump ?? this.padJumpHeld;
    this.prevPadSlide = padState?.slide ?? this.padSlideHeld;
    this.touchActiveId = null;
    this.touchMoveX = 0;
    this.touchLastSwipeY = 0;
    this.virtualLeft = false;
    this.virtualRight = false;
    this.virtualJump = false;
    this.virtualSlide = false;
  }

  setVirtualState(action: 'left' | 'right' | 'jump' | 'slide', active: boolean): void {
    const wasActive = action === 'left' ? this.virtualLeft : action === 'right' ? this.virtualRight : action === 'jump' ? this.virtualJump : this.virtualSlide;
    if (active && !wasActive) this.inputSource = 'touch';
    if (action === 'left') {
      if (active && !this.virtualLeft) {
        this.lastHorizontalDir = -1;
      }
      this.virtualLeft = active;
      if (!active) {
        this.syncHorizontalFallback();
      }
    } else if (action === 'right') {
      if (active && !this.virtualRight) {
        this.lastHorizontalDir = 1;
      }
      this.virtualRight = active;
      if (!active) {
        this.syncHorizontalFallback();
      }
    } else if (action === 'jump') {
      if (active && !this.virtualJump) {
        this.queuedJump = true;
      }
      this.virtualJump = active;
    } else if (action === 'slide') {
      if (active && !this.virtualSlide) {
        this.queuedSlide = true;
      }
      this.virtualSlide = active;
    }
  }

  /** Poll once per display frame, independently of paused or fixed-step gameplay. */
  pollControlButtons(padOverride?: GamepadLike | null, dispatchPause = true): void {
    const pad = padOverride !== undefined ? padOverride : this.getActiveGamepad();
    const state = readPadState(pad);
    this.recordPadState(state);
    const pausePressed = state.pause && !this.prevPadPause;
    // Store the edge before invoking callbacks, which may synchronously reset gameplay.
    this.prevPadPause = state.pause;
    if (!pad) {
      this.prevPadJump = false;
      this.prevPadSlide = false;
    }
    if (pausePressed && dispatchPause) this.callbacks.onPauseToggle?.();
  }

  private recordPadState(state: ReturnType<typeof readPadState>): void {
    const signature = `${state.moveX}:${state.jump}:${state.slide}:${state.pause}`;
    if (signature !== this.lastPadSignature && (state.moveX !== 0 || state.jump || state.slide || state.pause)) {
      this.inputSource = 'gamepad';
    }
    this.lastPadSignature = signature;
    this.padJumpHeld = state.jump;
    this.padSlideHeld = state.slide;
  }

  private syncHorizontalFallback(): void {
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.virtualLeft;
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.virtualRight;
    this.lastHorizontalDir = left && !right ? -1 : right && !left ? 1 : 0;
  }

  /** Trigger dual-rumble haptic feedback on connected gamepad (safe no-op if absent). */
  rumble(durationMs = 90, weak = 0.25, strong = 0.45): void {
    const pad = this.getActiveGamepad();
    const act = pad?.vibrationActuator;
    if (!act?.playEffect) return;
    try {
      void act.playEffect('dual-rumble', {
        duration: durationMs,
        weakMagnitude: Math.max(0, Math.min(1, weak)),
        strongMagnitude: Math.max(0, Math.min(1, strong)),
      });
    } catch {
      // Ignore unsupported gamepad actuator errors
    }
  }

  consumeFrame(padOverride?: GamepadLike | null): PlayerInputFrame {
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.virtualLeft;
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.virtualRight;
    let moveX = left && right ? this.lastHorizontalDir : (right ? 1 : 0) - (left ? 1 : 0);
    let jumpHeld =
      this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.keys.has('Space') || this.virtualJump;
    let slideHeld =
      this.keys.has('KeyS') ||
      this.keys.has('ArrowDown') ||
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.virtualSlide;
    let jumpPressed = this.queuedJump;
    let slidePressed = this.queuedSlide;

    if (Math.abs(this.touchMoveX) > Math.abs(moveX)) {
      moveX = this.touchMoveX;
    }

    // Standard Gamepad API polling (Xbox / PlayStation / Generic controller!)
    const pad = padOverride !== undefined ? padOverride : this.getActiveGamepad();
    const state = readPadState(pad);
    this.recordPadState(state);
    if (pad) {
      if (Math.abs(state.moveX) > Math.abs(moveX)) {
        moveX = state.moveX;
      }

      if (state.jump && !this.prevPadJump) jumpPressed = true;
      if (state.slide && !this.prevPadSlide) slidePressed = true;

      jumpHeld = jumpHeld || state.jump;
      slideHeld = slideHeld || state.slide;
      this.prevPadJump = state.jump;
      this.prevPadSlide = state.slide;
    } else {
      this.prevPadJump = false;
      this.prevPadSlide = false;
    }

    this.queuedJump = false;
    this.queuedSlide = false;
    return {
      moveX,
      jumpPressed,
      jumpHeld,
      slidePressed,
      slideHeld,
    };
  }

  private getActiveGamepad(): GamepadLike | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return null;
    }
    const pads = navigator.getGamepads();
    for (const p of pads) {
      if (p && p.connected) return p as unknown as GamepadLike;
    }
    return null;
  }

  private handleKeyDown = (ev: KeyboardEvent): void => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || isUiControl(ev.target)) return;
    const code = ev.code;
    if (!GAME_KEYS.has(code)) return;
    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      ev.preventDefault();
    }
    if (!ev.repeat) {
      this.inputSource = 'keyboard';
      if (code === 'KeyA' || code === 'ArrowLeft') {
        this.lastHorizontalDir = -1;
      } else if (code === 'KeyD' || code === 'ArrowRight') {
        this.lastHorizontalDir = 1;
      }
      if (code === 'KeyW' || code === 'ArrowUp' || code === 'Space') {
        this.queuedJump = true;
      }
      if (code === 'KeyS' || code === 'ArrowDown' || code === 'ShiftLeft' || code === 'ShiftRight') {
        this.queuedSlide = true;
      }
      if (code === 'Escape' || code === 'KeyP') {
        this.callbacks.onPauseToggle?.();
      }
      if (code === 'KeyR') {
        this.callbacks.onQuickRestart?.();
      }
      if (code === 'KeyG') {
        this.callbacks.onMildToggle?.();
      }
      if (code === 'KeyM') {
        this.callbacks.onMuteToggle?.();
      }
      if (code === 'Digit1' || code === 'KeyQ') {
        this.callbacks.onUseItem1?.();
      }
      if (code === 'Digit2' || code === 'KeyE') {
        this.callbacks.onUseItem2?.();
      }
    }
    this.keys.add(code);
  };

  private handleKeyUp = (ev: KeyboardEvent): void => {
    const code = ev.code;
    this.keys.delete(code);
    this.syncHorizontalFallback();
  };

  /** Synthetic/DOM touch gesture feed (useful for mobile/tablet & headless unit testing!) */
  feedTouchStart(id: number, x: number, y: number): void {
    if (this.touchActiveId !== null) return;
    this.touchActiveId = id;
    this.touchStartX = x;
    this.touchAnchorY = y;
    this.touchMoveX = 0;
    this.touchLastSwipeY = 0;
  }

  feedTouchMove(id: number, x: number, y: number): void {
    if (this.touchActiveId !== id) return;
    const dx = x - this.touchStartX;
    const dy = y - this.touchAnchorY;
    const moveX = Math.abs(dx) < 10 ? 0 : Math.max(-1, Math.min(1, dx / 75));
    if (moveX !== 0 && moveX !== this.touchMoveX) this.inputSource = 'touch';
    this.touchMoveX = moveX;
    // Allow chained vertical flicks (e.g. swipe-up jump -> reverse swipe-down fast-fall) without lifting finger
    if (dy < -36 && this.touchLastSwipeY !== -1) {
      this.queuedJump = true;
      this.inputSource = 'touch';
      this.touchLastSwipeY = -1;
      this.touchAnchorY = y;
    } else if (dy > 36 && this.touchLastSwipeY !== 1) {
      this.queuedSlide = true;
      this.inputSource = 'touch';
      this.touchLastSwipeY = 1;
      this.touchAnchorY = y;
    }
  }

  feedTouchEnd(id: number): void {
    if (this.touchActiveId !== id) return;
    this.touchActiveId = null;
    this.touchMoveX = 0;
    this.touchLastSwipeY = 0;
  }

  private handleTouchStart = (ev: TouchEvent): void => {
    if (isUiControl(ev.target)) return;
    const t = ev.changedTouches[0];
    if (t) this.feedTouchStart(t.identifier, t.clientX, t.clientY);
  };

  private handleTouchMove = (ev: TouchEvent): void => {
    for (let i = 0; i < ev.changedTouches.length; i++) {
      const t = ev.changedTouches[i];
      this.feedTouchMove(t.identifier, t.clientX, t.clientY);
    }
  };

  private handleTouchEnd = (ev: TouchEvent): void => {
    for (let i = 0; i < ev.changedTouches.length; i++) {
      this.feedTouchEnd(ev.changedTouches[i].identifier);
    }
  };

  private handleBlur = (): void => {
    this.reset();
  };
}
