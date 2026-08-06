import { onboardingSuppressedByEnv, readOnboardingEnv, shouldShowIntro, type OnboardingEnv } from './introGate';

function env(partial: Partial<OnboardingEnv> = {}): OnboardingEnv {
  return { forceIntro: false, visualTest: false, e2e: false, ...partial };
}

describe('shouldShowIntro: the one gate, every branch', () => {
  it('shows on a clean first launch (not seen, no harness globals)', () => {
    expect(shouldShowIntro({ hasSeenIntro: false, env: env() })).toBe(true);
  });

  it('never shows once seen — even with every env flag set', () => {
    expect(shouldShowIntro({ hasSeenIntro: true, env: env() })).toBe(false);
    expect(shouldShowIntro({ hasSeenIntro: true, env: env({ forceIntro: true }) })).toBe(false);
    expect(shouldShowIntro({ hasSeenIntro: true, env: env({ visualTest: true }) })).toBe(false);
    expect(shouldShowIntro({ hasSeenIntro: true, env: env({ e2e: true }) })).toBe(false);
    expect(
      shouldShowIntro({ hasSeenIntro: true, env: env({ forceIntro: true, visualTest: true, e2e: true }) }),
    ).toBe(false);
  });

  it('hides under the visual harness (existing snapshot suite sees zero difference)', () => {
    expect(shouldShowIntro({ hasSeenIntro: false, env: env({ visualTest: true }) })).toBe(false);
  });

  it('hides under the e2e server globals (existing behavior suite sees zero difference)', () => {
    expect(shouldShowIntro({ hasSeenIntro: false, env: env({ e2e: true }) })).toBe(false);
  });

  it('hides when both harnesses are somehow present at once', () => {
    expect(shouldShowIntro({ hasSeenIntro: false, env: env({ visualTest: true, e2e: true }) })).toBe(false);
  });

  it('__FORCE_INTRO__ defeats harness suppression (but only when not yet seen)', () => {
    expect(shouldShowIntro({ hasSeenIntro: false, env: env({ forceIntro: true, e2e: true }) })).toBe(true);
    expect(shouldShowIntro({ hasSeenIntro: false, env: env({ forceIntro: true, visualTest: true }) })).toBe(true);
    expect(
      shouldShowIntro({ hasSeenIntro: false, env: env({ forceIntro: true, visualTest: true, e2e: true }) }),
    ).toBe(true);
    expect(shouldShowIntro({ hasSeenIntro: false, env: env({ forceIntro: true }) })).toBe(true);
  });
});

describe('onboardingSuppressedByEnv (shared with the coach layer)', () => {
  it('clean env: not suppressed', () => {
    expect(onboardingSuppressedByEnv(env())).toBe(false);
  });

  it('visual or e2e harness: suppressed', () => {
    expect(onboardingSuppressedByEnv(env({ visualTest: true }))).toBe(true);
    expect(onboardingSuppressedByEnv(env({ e2e: true }))).toBe(true);
  });

  it('force wins over both harness flags', () => {
    expect(onboardingSuppressedByEnv(env({ forceIntro: true, visualTest: true, e2e: true }))).toBe(false);
  });
});

describe('readOnboardingEnv: reads the real globals', () => {
  const KEYS = [
    '__FORCE_INTRO__',
    '__VISUAL_TEST__',
    '__E2E_EXPO_PUBLIC_SUPABASE_URL',
    '__E2E_EXPO_PUBLIC_SUPABASE_ANON_KEY',
    '__E2E_EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL',
    '__E2E_EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL',
    '__E2E_EXPO_PUBLIC_E2E_ACCESS_TOKEN',
  ] as const;

  afterEach(() => {
    const g = globalThis as Record<string, unknown>;
    for (const k of KEYS) delete g[k];
  });

  it('clean globals: everything false', () => {
    expect(readOnboardingEnv()).toEqual({ forceIntro: false, visualTest: false, e2e: false });
  });

  it('sees __FORCE_INTRO__ and __VISUAL_TEST__ (strict === true)', () => {
    const g = globalThis as Record<string, unknown>;
    g.__FORCE_INTRO__ = true;
    g.__VISUAL_TEST__ = 'yes'; // not strictly true → must not count
    expect(readOnboardingEnv()).toEqual({ forceIntro: true, visualTest: false, e2e: false });
  });

  it('any single injected __E2E_EXPO_PUBLIC_* global marks the env as e2e', () => {
    const g = globalThis as Record<string, unknown>;
    // The server injects all five, but presence of any one must be enough.
    g.__E2E_EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL = 'http://127.0.0.1:4400/daily';
    expect(readOnboardingEnv().e2e).toBe(true);
  });

  it('an injected empty-string value still counts as present', () => {
    const g = globalThis as Record<string, unknown>;
    g.__E2E_EXPO_PUBLIC_SUPABASE_ANON_KEY = '';
    expect(readOnboardingEnv().e2e).toBe(true);
  });
});
