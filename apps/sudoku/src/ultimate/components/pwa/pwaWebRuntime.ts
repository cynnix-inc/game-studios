/**
 * Web-only PWA runtime: service-worker registration + install-prompt capture.
 *
 * `beforeinstallprompt` fires once, early, and cannot be recovered afterwards —
 * so it is captured at module scope from the web entry (`app/_layout.tsx`)
 * rather than inside a component that mounts after the loading screen.
 *
 * Every entry point is a no-op on native, during static export (no `window`),
 * and in visual snapshot runs.
 */
import { Platform } from 'react-native';

import { isRunningInstalled } from './installHintState';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export type PwaInstallSnapshot = {
  /** A deferred `beforeinstallprompt` event is held and can still be shown. */
  promptAvailable: boolean;
  /** The app is installed (event observed, or we are running standalone). */
  installed: boolean;
};

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let snapshot: PwaInstallSnapshot = { promptAvailable: false, installed: false };
let started = false;

const listeners = new Set<(next: PwaInstallSnapshot) => void>();

function setSnapshot(next: PwaInstallSnapshot): void {
  if (next.promptAvailable === snapshot.promptAvailable && next.installed === snapshot.installed) return;
  snapshot = next;
  for (const listener of Array.from(listeners)) listener(snapshot);
}

export function getPwaInstallSnapshot(): PwaInstallSnapshot {
  return snapshot;
}

export function subscribePwaInstall(listener: (next: PwaInstallSnapshot) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Show the browser's own install prompt. Resolves to the user's choice, or
 * `null` when there is no deferred prompt to show. The event is single-use, so
 * it is cleared either way.
 */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | null> {
  const event = deferredPrompt;
  deferredPrompt = null;
  if (!event) {
    setSnapshot({ ...snapshot, promptAvailable: false });
    return null;
  }
  setSnapshot({ ...snapshot, promptAvailable: false });
  try {
    await event.prompt();
    const choice = await event.userChoice;
    return choice?.outcome === 'accepted' ? 'accepted' : 'dismissed';
  } catch {
    return null;
  }
}

function isWebRuntime(): boolean {
  if (Platform.OS !== 'web') return false;
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const g = globalThis as any;
  // Visual snapshot runs must stay byte-stable and offline.
  if (g?.__VISUAL_TEST__ === true) return false;
  return true;
}

function registerServiceWorker(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  // A worker caching the dev bundle would serve stale JS on every reload.
  if (process.env.NODE_ENV === 'development') return;

  const register = () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {
      // Registration is an enhancement; a failure must never break the app.
    });
  };

  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

/**
 * Idempotent. Safe to call from module scope of the web entry.
 */
export function startPwaWebRuntime(): void {
  if (started) return;
  if (!isWebRuntime()) return;
  started = true;

  setSnapshot({ promptAvailable: false, installed: isRunningInstalled(window) });

  window.addEventListener('beforeinstallprompt', (event) => {
    // Suppress Chrome's own mini-infobar so our themed hint is the only affordance.
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    setSnapshot({ ...snapshot, promptAvailable: true });
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    setSnapshot({ promptAvailable: false, installed: true });
  });

  registerServiceWorker();
}
