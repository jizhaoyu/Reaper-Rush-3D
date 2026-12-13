import { describe, expect, it } from 'vitest';
import { handleModalKeyDown, restoreModalFocus } from '../src/ui/modalFocus';

function controls() {
  let active: HTMLElement | null = null;
  const make = () => ({ focus: () => { active = control as unknown as HTMLElement; }, isConnected: true });
  const control = make();
  const first = { focus: () => { active = first as unknown as HTMLElement; }, isConnected: true };
  const last = { focus: () => { active = last as unknown as HTMLElement; }, isConnected: true };
  const list = [first, control, last] as unknown as HTMLElement[];
  const root = { querySelectorAll: () => list, focus: () => {}, ownerDocument: { get activeElement() { return active; } } } as unknown as HTMLElement;
  return { root, list, get active() { return active; } };
}

function key(code: string, shiftKey = false) {
  const result = { prevented: false, stopped: false };
  const event = { code, shiftKey, preventDefault: () => { result.prevented = true; }, stopPropagation: () => {}, stopImmediatePropagation: () => { result.stopped = true; } } as unknown as KeyboardEvent;
  return { event, result };
}

describe('modal keyboard boundary', () => {
  it('cycles Tab and Shift+Tab inside the active dialog and recovers escaped focus', () => {
    const c = controls();
    let k = key('Tab');
    handleModalKeyDown(k.event, c.root);
    expect(c.active).toBe(c.list[0]);
    expect(k.result).toEqual({ prevented: true, stopped: true });
    k = key('Tab', true);
    handleModalKeyDown(k.event, c.root);
    expect(c.active).toBe(c.list[2]);
    k = key('Tab');
    handleModalKeyDown(k.event, c.root);
    expect(c.active).toBe(c.list[0]);
  });

  it('isolates all gameplay keys while retaining native range and button default actions', () => {
    const c = controls();
    for (const code of ['ArrowRight', 'Space', 'KeyM', 'KeyG', 'Digit1', 'KeyQ', 'KeyR']) {
      const k = key(code);
      handleModalKeyDown(k.event, c.root);
      expect(k.result).toEqual({ prevented: false, stopped: true });
    }
  });

  it('restores only a connected opening control', () => {
    let restored = 0;
    expect(restoreModalFocus({ isConnected: true, focus: () => { restored++; } } as unknown as HTMLElement)).toBe(true);
    restoreModalFocus({ isConnected: false, focus: () => { restored++; } } as unknown as HTMLElement);
    restoreModalFocus(null);
    expect(restored).toBe(1);
  });

  it('uses the logical menu action when the original modal trigger is hidden', () => {
    let fallbackFocus = 0;
    const hidden = { isConnected: true, closest: () => ({ hidden: true }), focus: () => { throw new Error('hidden trigger focused'); } };
    const fallback = { isConnected: true, closest: () => null, focus: () => { fallbackFocus++; } };
    expect(restoreModalFocus(hidden as unknown as HTMLElement, fallback as unknown as HTMLElement)).toBe(true);
    expect(fallbackFocus).toBe(1);
  });
});
