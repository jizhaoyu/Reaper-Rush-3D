const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]';

/** Isolate game shortcuts without cancelling native button/range keyboard defaults. */
export function handleModalKeyDown(event: KeyboardEvent, root: HTMLElement): void {
  event.stopPropagation();
  event.stopImmediatePropagation();
  if (event.code !== 'Tab') return;
  const elements = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE))
    .filter((element) => !element.closest?.('.hidden, [hidden], [inert]'));
  const current = elements.indexOf(root.ownerDocument.activeElement as HTMLElement);
  if (!elements.length) {
    event.preventDefault();
    root.focus({ preventScroll: true });
  } else if (current < 0 || (event.shiftKey && current === 0) || (!event.shiftKey && current === elements.length - 1)) {
    event.preventDefault();
    (event.shiftKey ? elements.at(-1) : elements[0])?.focus({ preventScroll: true });
  }
}

export function restoreModalFocus(element: HTMLElement | null, fallback: HTMLElement | null = null): boolean {
  const target = [element, fallback].find((candidate) => candidate?.isConnected && !candidate.closest?.('.hidden, [hidden], [inert]'));
  if (target) {
    target.focus({ preventScroll: true });
    return true;
  }
  return false;
}
