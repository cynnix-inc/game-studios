/**
 * First-run gating for the onboarding surfaces (intro panels + coach tips).
 *
 * Why the env gate exists: the entire e2e/visual test fleet assumes the app
 * boots straight to the menu. The visual harness sets `__VISUAL_TEST__`; the
 * e2e server injects `__E2E_EXPO_PUBLIC_*` globals into the exported HTML
 * (see apps/sudoku/e2e/start-server.mjs). When either is present, the intro
 * and the coach must stay out of the way so every existing spec sees exactly
 * the app it saw before onboarding existed. `__FORCE_INTRO__` is the
 * deliberate escape hatch that lets e2e/onboarding.spec.ts exercise the
 * intro on purpose.
 */

export type OnboardingEnv = {
  /** `globalThis.__FORCE_INTRO__ === true` — test escape hatch; defeats env suppression only. */
  forceIntro: boolean;
  /** `globalThis.__VISUAL_TEST__ === true` — Playwright visual snapshot harness. */
  visualTest: boolean;
  /** Any `__E2E_EXPO_PUBLIC_*` global injected by the e2e server is present. */
  e2e: boolean;
};

/** True when the environment says onboarding surfaces must stay hidden. */
export function onboardingSuppressedByEnv(env: OnboardingEnv): boolean {
  if (env.forceIntro) return false;
  return env.visualTest || env.e2e;
}

/**
 * THE gate: should the first-run intro render?
 *
 * A persisted dismissal always wins — including over `__FORCE_INTRO__`. That
 * is what lets the e2e spec prove "Skip persists across reload" while the
 * force flag is re-injected on every page load.
 */
export function shouldShowIntro(args: { hasSeenIntro: boolean; env: OnboardingEnv }): boolean {
  if (args.hasSeenIntro) return false;
  return !onboardingSuppressedByEnv(args.env);
}

/** Exact global names injected by apps/sudoku/e2e/start-server.mjs (keep in sync). */
const E2E_GLOBALS = [
  '__E2E_EXPO_PUBLIC_SUPABASE_URL',
  '__E2E_EXPO_PUBLIC_SUPABASE_ANON_KEY',
  '__E2E_EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL',
  '__E2E_EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL',
  '__E2E_EXPO_PUBLIC_E2E_ACCESS_TOKEN',
] as const;

/** Impure companion: reads the gate's inputs off `globalThis`. */
export function readOnboardingEnv(): OnboardingEnv {
  const g = typeof globalThis !== 'undefined' ? (globalThis as Record<string, unknown>) : null;
  if (!g) return { forceIntro: false, visualTest: false, e2e: false };
  return {
    forceIntro: g.__FORCE_INTRO__ === true,
    visualTest: g.__VISUAL_TEST__ === true,
    e2e: E2E_GLOBALS.some((k) => g[k] !== undefined),
  };
}
