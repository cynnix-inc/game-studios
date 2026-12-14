import type { Page } from '@playwright/test';

export const VIEWPORTS = {
  mobile: { width: 390, height: 844 },
  tablet: { width: 768, height: 1024 },
  desktop: { width: 1440, height: 900 },
} as const;

export type VisualViewportName = keyof typeof VIEWPORTS;

// Frozen clock for deterministic snapshots. Must be a date INSIDE the published daily
// range (2026-07-06 onward): the archive and calendar now bound themselves by the first
// daily ever published, so a fictional "today" before that date renders an app with no
// archive at all (the old 2025-01-01 value disabled the Previous-month button and broke
// the fullCalendar snapshots). 2026-08-01 keeps the same 1st-of-month phase and gives
// the previous month (July 2026) real in-window days from the 6th.
const FIXED_NOW_MS = Date.UTC(2026, 7, 1, 12, 0, 0);

async function freezeTime(page: Page, nowMs: number, ultimateState?: unknown) {
  // Must run before app code executes (before page.goto).
  await page.addInitScript(
    ({ now, state }) => {
      // Mark visual snapshot runs so the app can disable network and stabilize dynamic UI.
      // @ts-expect-error - test-only flag
      globalThis.__VISUAL_TEST__ = true;

      // Optional: allow tests to force the Ultimate screen state machine into a target screen.
      // @ts-expect-error - test-only flag
      globalThis.__VISUAL_ULTIMATE_STATE__ = state ?? null;

      const OriginalDate = Date;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      class MockDate extends (OriginalDate as any) {
        constructor(...args: unknown[]) {
          // new Date() -> fixed
          if (args.length === 0) {
            return new OriginalDate(now);
          }
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          return new OriginalDate(...(args as any));
        }
        static now() {
          return now;
        }
      }
      // @ts-expect-error - override global Date for deterministic UI in snapshots
      globalThis.Date = MockDate;
    },
    { now: nowMs, state: ultimateState },
  );
}

/**
 * For deterministic screenshots:
 * - force reduced motion so animated particles don’t introduce flake
 * - keep viewport stable per spec
 * - freeze time so countdown/timers don’t change between CI runs
 */
export async function prepareForVisualSnapshot(
  page: Page,
  viewport: VisualViewportName,
  opts?: { ultimateState?: unknown },
) {
  await page.setViewportSize(VIEWPORTS[viewport]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // The mock server's rolling month never includes the frozen archive.
  // Use the published levels from July 6 through August 1, 2026.
  const levels = [
    'advanced', 'skilled', 'advanced', 'advanced', 'advanced', 'skilled', 'skilled',
    'novice', 'skilled', 'advanced', 'expert', 'fiendish', 'expert', 'advanced',
    'skilled', 'advanced', 'skilled', 'skilled', 'skilled', 'advanced', 'skilled',
    'advanced', 'skilled', 'novice', 'novice', 'novice', 'advanced',
  ];
  const entries = levels.map((difficulty, index) => {
    const day = new Date(Date.UTC(2026, 6, 6 + index)).toISOString().slice(0, 10);
    return { date_key: day, url: 'daily/' + day + '.json', difficulty };
  });
  await page.route('**/daily/manifest.json', route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, json: { schema_version: 1, entries },
  }));
  // Default to dark theme in visuals unless the test overrides it.
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem('ultimateSudoku.theme', 'dark');
    } catch {
      // ignore
    }
  });
  await freezeTime(page, FIXED_NOW_MS, opts?.ultimateState);
}


