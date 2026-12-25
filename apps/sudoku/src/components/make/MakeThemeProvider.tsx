import React from 'react';
import { AccessibilityInfo, Platform, useColorScheme } from 'react-native';

import { createSaveService } from '@cynnix-studios/game-foundation';

import { makeThemes, type MakeTheme, type MakeThemeType } from '../../theme/makeTheme';
import { THEME_STORAGE_KEY, resolveThemeType, type SystemColorScheme } from '../../ultimate/theme/UltimateTheme';

type MakeThemeContextValue = {
  themeType: MakeThemeType;
  resolvedThemeType: Exclude<MakeThemeType, 'device'>;
  theme: MakeTheme;
  setThemeType: (t: MakeThemeType) => void;
  reducedMotion: boolean | null;
};

const MakeThemeContext = React.createContext<MakeThemeContextValue>({
  themeType: 'default',
  resolvedThemeType: 'default',
  theme: makeThemes.default,
  setThemeType: () => {},
  reducedMotion: null,
});

function readStoredThemeTypeWeb(): MakeThemeType | null {
  try {
    const v = window.localStorage.getItem(THEME_STORAGE_KEY);
    // Migration: 'vibrant' was removed; coerce to 'default' to avoid a broken/stuck theme.
    if (v === 'vibrant') {
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, 'default');
      } catch {
        // ignore
      }
      return 'default';
    }
    if (v === 'default' || v === 'light' || v === 'dark' || v === 'grayscale' || v === 'device') return v;
    return null;
  } catch {
    return null;
  }
}

function writeStoredThemeTypeWeb(t: MakeThemeType): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, t);
  } catch {
    // ignore
  }
}

// Native has no localStorage; persist through the same save service the rest of the
// app uses (see services/lockModePreference.ts for the same pattern).
const GAME_KEY = 'sudoku';
const THEME_SLOT = 'themeType';
const saveService = createSaveService();

function coerceThemeType(v: unknown): MakeThemeType | null {
  // Migration: 'vibrant' was removed; coerce to 'default' to avoid a broken/stuck theme.
  if (v === 'vibrant') return 'default';
  if (v === 'default' || v === 'light' || v === 'dark' || v === 'grayscale' || v === 'device') return v;
  return null;
}

async function readStoredThemeTypeNative(): Promise<MakeThemeType | null> {
  try {
    const saved = await saveService.local.read<Record<string, unknown>>(GAME_KEY, THEME_SLOT);
    return coerceThemeType(saved?.data.themeType);
  } catch {
    return null;
  }
}

function writeStoredThemeTypeNative(t: MakeThemeType): void {
  void (async () => {
    try {
      await saveService.local.write({ gameKey: GAME_KEY, slot: THEME_SLOT, data: { themeType: t } });
    } catch {
      // Best-effort: a failed preference write must never break the app.
    }
  })();
}

/**
 * Read the stored theme synchronously on web so the very first paint already uses it.
 * Reading it in an effect made everyone who picked Light see a dark frame on every load.
 */
function initialThemeType(): MakeThemeType {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return 'default';
  return readStoredThemeTypeWeb() ?? 'default';
}

export function MakeThemeProvider({ children }: { children: React.ReactNode }) {
  const scheme = useColorScheme();
  const system: SystemColorScheme = scheme === 'light' ? 'light' : 'dark';

  const [themeType, setThemeTypeState] = React.useState<MakeThemeType>(initialThemeType);
  const [reducedMotion, setReducedMotion] = React.useState<boolean | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    let cleanupWebMotion: (() => void) | null = null;

    // Reduced motion
    void (async () => {
      try {
        const v = await AccessibilityInfo.isReduceMotionEnabled();
        if (!cancelled) setReducedMotion(v);
      } catch {
        if (!cancelled) setReducedMotion(null);
      }
    })();

    // Web fallback for reduced motion: rely on prefers-reduced-motion media query.
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        const sync = () => {
          if (!cancelled) setReducedMotion(Boolean(mq.matches));
        };
        sync();
        mq.addEventListener?.('change', sync);
        cleanupWebMotion = () => mq.removeEventListener?.('change', sync);
      } catch {
        // ignore; keep best-effort reducedMotion state
      }
    }

    // Web reads its stored theme synchronously in the state initializer (no dark flash).
    // Native storage is async, so it hydrates here.
    if (Platform.OS !== 'web') {
      void (async () => {
        const stored = await readStoredThemeTypeNative();
        if (!cancelled && stored) setThemeTypeState(stored);
      })();
    }

    return () => {
      cancelled = true;
      cleanupWebMotion?.();
    };
  }, []);

  const setThemeType = React.useCallback((t: MakeThemeType) => {
    setThemeTypeState(t);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      writeStoredThemeTypeWeb(t);
      return;
    }
    writeStoredThemeTypeNative(t);
  }, []);

  const resolvedThemeType = resolveThemeType({ selected: themeType, system });
  const theme = makeThemes[resolvedThemeType];

  // Web: the page-wide keyboard focus ring and scroll bars (+html.tsx) take the theme's focus-ring
  // and border-control colours, and the document ground matches the app ground so overscroll never
  // shows a different colour.
  React.useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    try {
      document.documentElement.style.setProperty('--us-focus-ring', theme.focusRing);
      document.documentElement.style.setProperty('--us-scrollbar', theme.control.border);
      document.body.style.backgroundColor = theme.bg;
    } catch {
      // ignore: cosmetic only
    }
  }, [theme]);

  const value = React.useMemo<MakeThemeContextValue>(
    () => ({ themeType, resolvedThemeType, theme, setThemeType, reducedMotion }),
    [themeType, resolvedThemeType, theme, setThemeType, reducedMotion],
  );

  return <MakeThemeContext.Provider value={value}>{children}</MakeThemeContext.Provider>;
}

export function useMakeTheme() {
  return React.useContext(MakeThemeContext);
}


