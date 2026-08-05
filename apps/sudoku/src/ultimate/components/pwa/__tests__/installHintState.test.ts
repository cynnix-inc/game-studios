import {
  INSTALL_HINT_DISMISSED_KEY,
  isRunningInstalled,
  readInstallHintDismissed,
  shouldShowInstallHint,
  writeInstallHintDismissed,
  type MinimalStorage,
} from '../installHintState';

function memoryStorage(initial: Record<string, string> = {}): MinimalStorage & { data: Record<string, string> } {
  const data: Record<string, string> = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key]! : null),
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe('shouldShowInstallHint', () => {
  const base = { promptAvailable: true, installed: false, dismissed: false };

  it('shows only when the browser signalled installability', () => {
    expect(shouldShowInstallHint(base)).toBe(true);
    expect(shouldShowInstallHint({ ...base, promptAvailable: false })).toBe(false);
  });

  it('never shows once dismissed', () => {
    expect(shouldShowInstallHint({ ...base, dismissed: true })).toBe(false);
  });

  it('never shows when the app is already installed', () => {
    expect(shouldShowInstallHint({ ...base, installed: true })).toBe(false);
    expect(shouldShowInstallHint({ promptAvailable: true, installed: true, dismissed: true })).toBe(false);
  });
});

describe('install hint dismissal persistence', () => {
  it('round-trips through storage', () => {
    const storage = memoryStorage();
    expect(readInstallHintDismissed(storage)).toBe(false);

    writeInstallHintDismissed(storage);
    expect(storage.data[INSTALL_HINT_DISMISSED_KEY]).toBe('1');
    expect(readInstallHintDismissed(storage)).toBe(true);

    writeInstallHintDismissed(storage, false);
    expect(readInstallHintDismissed(storage)).toBe(false);
  });

  it('treats a missing storage (native / SSR) as not dismissed and does not throw', () => {
    expect(readInstallHintDismissed(null)).toBe(false);
    expect(() => writeInstallHintDismissed(null)).not.toThrow();
  });

  it('survives storage that throws (private mode, quota)', () => {
    const hostile: MinimalStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(readInstallHintDismissed(hostile)).toBe(false);
    expect(() => writeInstallHintDismissed(hostile)).not.toThrow();
  });
});

describe('isRunningInstalled', () => {
  it('detects standalone display modes', () => {
    const win = {
      matchMedia: (q: string) => ({ matches: q === '(display-mode: standalone)' }),
    };
    expect(isRunningInstalled(win)).toBe(true);
  });

  it('detects iOS home-screen apps via navigator.standalone', () => {
    expect(isRunningInstalled({ navigator: { standalone: true } })).toBe(true);
  });

  it('is false in a normal browser tab', () => {
    const win = { matchMedia: () => ({ matches: false }), navigator: { standalone: false } };
    expect(isRunningInstalled(win)).toBe(false);
  });

  it('is false with no window (native / static export)', () => {
    expect(isRunningInstalled(null)).toBe(false);
    expect(isRunningInstalled(undefined)).toBe(false);
  });

  it('does not throw when matchMedia throws', () => {
    const win = {
      matchMedia: () => {
        throw new Error('bad query');
      },
    };
    expect(isRunningInstalled(win)).toBe(false);
  });
});
