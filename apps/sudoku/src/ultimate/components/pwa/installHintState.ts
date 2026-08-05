/**
 * Pure decision + persistence logic for the "Install this game" hint.
 *
 * Kept free of React and react-native imports so it can be unit-tested directly.
 */

/** localStorage key. Versioned so a future redesign can start fresh. */
export const INSTALL_HINT_DISMISSED_KEY = 'us3.pwa.installHintDismissed.v1';

export type MinimalStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export type InstallHintInputs = {
  /** The browser fired `beforeinstallprompt` and the deferred event is still usable. */
  promptAvailable: boolean;
  /** `appinstalled` fired, or the page is already running as an installed app. */
  installed: boolean;
  /** The player dismissed the hint before (persisted). */
  dismissed: boolean;
};

/**
 * The hint exists only when the browser has told us the app is actually
 * installable. No `beforeinstallprompt`, no hint — never a button that
 * cannot do anything.
 */
export function shouldShowInstallHint(inputs: InstallHintInputs): boolean {
  if (inputs.installed) return false;
  if (inputs.dismissed) return false;
  return inputs.promptAvailable;
}

export function readInstallHintDismissed(storage: MinimalStorage | null | undefined): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(INSTALL_HINT_DISMISSED_KEY) === '1';
  } catch {
    // Private mode / storage disabled: treat as "not dismissed" but never throw.
    return false;
  }
}

export function writeInstallHintDismissed(storage: MinimalStorage | null | undefined, dismissed = true): void {
  if (!storage) return;
  try {
    storage.setItem(INSTALL_HINT_DISMISSED_KEY, dismissed ? '1' : '0');
  } catch {
    // Storage full / disabled: the hint simply reappears next session.
  }
}

type StandaloneWindowLike = {
  matchMedia?: (query: string) => { matches: boolean } | null;
  navigator?: { standalone?: boolean };
};

/**
 * True when the page is already running as an installed app (any platform).
 *
 * Takes `unknown` so the real DOM `Window` and plain test doubles both fit.
 */
export function isRunningInstalled(win: unknown): boolean {
  if (!win || typeof win !== 'object') return false;
  const w = win as StandaloneWindowLike;
  try {
    if (typeof w.matchMedia === 'function') {
      for (const query of ['(display-mode: standalone)', '(display-mode: minimal-ui)', '(display-mode: fullscreen)']) {
        if (w.matchMedia(query)?.matches) return true;
      }
    }
  } catch {
    // matchMedia can throw on malformed queries in old engines; fall through.
  }
  // iOS Safari's non-standard flag for home-screen web apps.
  return w.navigator?.standalone === true;
}
