/**
 * Web-only accessibility plumbing for the in-game overlays (win/lose, welcome back, pause menu).
 *
 * These overlays are hand-rolled absolutely-positioned views rather than modals, so nothing moved
 * keyboard focus into them and Tab kept walking the board behind the scrim. Everything here is a
 * no-op off the web (and in tests, where there is no document).
 */

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

const LIVE_REGION_ID = 'us3-a11y-live-region';

function asElement(node: unknown): HTMLElement | null {
  if (!node || typeof node !== 'object') return null;
  const el = node as Partial<HTMLElement>;
  if (typeof el.querySelectorAll !== 'function') return null;
  return node as HTMLElement;
}

function isVisible(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled')) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  return el.getClientRects().length > 0;
}

function focusableWithin(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isVisible);
}

/**
 * Moves focus into `container`, keeps Tab inside it, and restores focus to whatever was focused
 * before when the returned cleanup runs. Returns a no-op cleanup when there is no DOM.
 */
export function trapFocusWithin(container: unknown, initialFocusId?: string): () => void {
  const el = asElement(container);
  if (!el || typeof document === 'undefined') return () => {};

  const doc = el.ownerDocument ?? document;
  const previouslyFocused = doc.activeElement as HTMLElement | null;

  const candidates = focusableWithin(el);
  const initial = candidates.find((item) => item.id === initialFocusId) ?? candidates[0];
  if (initial) {
    initial.focus();
  } else {
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
    el.focus();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key !== 'Tab') return;
    if (!el) return;
    // A modal that opened over this one keeps Tab to itself.
    const over = doc.activeElement?.closest('[aria-modal="true"]');
    if (over && !over.contains(el)) return;
    const focusables = focusableWithin(el);
    if (focusables.length === 0) {
      e.preventDefault();
      return;
    }
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    const active = doc.activeElement as HTMLElement | null;

    if (!active || !el.contains(active)) {
      e.preventDefault();
      first.focus();
      return;
    }
    if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus();
      return;
    }
    if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  }

  doc.addEventListener('keydown', onKeyDown, true);

  return () => {
    doc.removeEventListener('keydown', onKeyDown, true);
    if (previouslyFocused && typeof previouslyFocused.focus === 'function' && previouslyFocused.isConnected) {
      previouslyFocused.focus();
    }
  };
}

/** Retire the board's live region when a dialog replaces it, including any delayed hint. */
export function clearBoardAnnouncement(): void {
  if (typeof document !== 'undefined') document.getElementById(LIVE_REGION_ID)?.remove();
}

/**
 * Announces a state change (puzzle complete, game over) to screen readers via a polite live region.
 */
export function announceForScreenReaders(message: string): void {
  if (typeof document === 'undefined') return;
  let region = document.getElementById(LIVE_REGION_ID);
  if (!region) {
    region = document.createElement('div');
    region.id = LIVE_REGION_ID;
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'true');
    region.style.position = 'absolute';
    region.style.width = '1px';
    region.style.height = '1px';
    region.style.overflow = 'hidden';
    region.style.clip = 'rect(0 0 0 0)';
    region.style.whiteSpace = 'nowrap';
    document.body.appendChild(region);
  }
  // Clearing first makes repeated identical messages announce again.
  region.textContent = '';
  const node = region;
  setTimeout(() => {
    if (node.isConnected) node.textContent = message;
  }, 50);
}
