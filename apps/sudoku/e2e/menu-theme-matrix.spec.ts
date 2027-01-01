import { expect, test } from '@playwright/test';
import { prepareForVisualSnapshot } from './visual/visualHarness';

type ThemeType = 'default' | 'light' | 'dark' | 'grayscale' | 'device';
type DailyStatus = 'play' | 'resume' | 'completed';

const FIXED_TODAY = '2026-08-01';

async function seedMenuState(args: { page: import('@playwright/test').Page; daily: DailyStatus; freeInProgress: boolean }) {
  await args.page.addInitScript(
    ({ daily, freeInProgress, today }) => {
      try {
        // Clear our known save slots
        window.localStorage.removeItem(`cynnix.save.sudoku.main`);
        window.localStorage.removeItem(`cynnix.save.sudoku.daily:completion_index_v1`);

        // Daily completion index
        if (daily === 'completed') {
          window.localStorage.setItem(
            `cynnix.save.sudoku.daily:completion_index_v1`,
            JSON.stringify({
              gameKey: 'sudoku',
              slot: 'daily:completion_index_v1',
              updatedAtMs: 0,
              data: { v: 1, byDateKey: { [today]: { completedAtMs: Date.parse(`${today}T11:00:00Z`) } } },
            }),
          );
        } else {
          window.localStorage.setItem(
            `cynnix.save.sudoku.daily:completion_index_v1`,
            JSON.stringify({
              gameKey: 'sudoku',
              slot: 'daily:completion_index_v1',
              updatedAtMs: 0,
              data: { v: 1, byDateKey: {} },
            }),
          );
        }

        if (daily === 'resume') {
          // Daily in-progress save in the main slot
          window.localStorage.setItem(
            `cynnix.save.sudoku.main`,
            JSON.stringify({
              gameKey: 'sudoku',
              slot: 'main',
              updatedAtMs: 0,
              data: {
                v: 1,
                mode: 'daily',
                dailyDateKey: today,
                serializedPuzzle: '.'.repeat(81),
                givensMask: Array.from({ length: 81 }, () => false),
                mistakes: 1,
                hintsUsedCount: 0,
                hintBreakdown: {},
                runTimer: { startedAtMs: Date.UTC(2026, 7, 1, 12, 0, 0), totalPausedMs: 0, pausedAtMs: Date.UTC(2026, 7, 1, 12, 0, 0) },
                runStatus: 'paused',
              },
            }),
          );
          return;
        }

        if (freeInProgress) {
          window.localStorage.setItem(
            `cynnix.save.sudoku.main`,
            JSON.stringify({
              gameKey: 'sudoku',
              slot: 'main',
              updatedAtMs: 0,
              data: {
                v: 1,
                mode: 'free',
                deviceId: 'test',
                revision: 1,
                moves: [],
                undoStack: [],
                redoStack: [],
                serializedPuzzle: `${'1'.repeat(20)}${'.'.repeat(61)}`,
                serializedSolution: `${'1'.repeat(81)}`,
                givensMask: Array.from({ length: 81 }, () => false),
                mistakes: 2,
                hintsUsedCount: 1,
                hintBreakdown: {},
                runTimer: { startedAtMs: Date.UTC(2026, 7, 1, 11, 40, 0), totalPausedMs: 0, pausedAtMs: Date.UTC(2026, 7, 1, 12, 0, 0) },
                runStatus: 'paused',
                difficulty: 'skilled',
              },
            }),
          );
        }
      } catch {
        // ignore
      }
    },
    { daily: args.daily, freeInProgress: args.freeInProgress, today: FIXED_TODAY },
  );
}

async function setTheme(page: import('@playwright/test').Page, theme: ThemeType, deviceColorScheme?: 'light' | 'dark') {
  if (theme === 'device') {
    await page.emulateMedia({ colorScheme: deviceColorScheme ?? 'dark' });
  }
  await page.addInitScript(
    ({ t }) => {
      try {
        window.localStorage.setItem('ultimateSudoku.theme', t);
      } catch {
        // ignore
      }
    },
    { t: theme },
  );
}

async function expectIconsVisible(
  page: import('@playwright/test').Page,
  daily: DailyStatus,
  freeInProgress: boolean,
) {
  // One Daily entry: a wide button that says what today's puzzle is (a calendar icon, the title,
  // today's level and countdown, the date, and a chevron), spoken as one sentence starting with its title.
  const title = { play: 'Daily Challenge', completed: 'Daily solved', resume: 'Resume Daily' }[daily];
  const action = page.getByRole('button', { name: new RegExp('^' + title + ', ') });
  await expect(action).toBeVisible();
  await expect(action).toBeEnabled();
  await expect(action.locator('svg')).toHaveCount(2);
  await expect(action).toContainText(title);
  await expect(page.getByRole('button', { name: /^(Daily Challenge|Resume Daily|Daily solved), / })).toHaveCount(1);

  const primary = page.getByRole('button', { name: freeInProgress ? 'Continue' : 'New Game', exact: true });
  const start = page.getByRole('button', { name: 'New Game', exact: true });
  await expect(primary).toBeVisible();
  await expect(start).toHaveCount(1);
  const below = async (upper: import('@playwright/test').Locator, lower: import('@playwright/test').Locator) => {
    const a = (await upper.boundingBox())!;
    const b = (await lower.boundingBox())!;
    expect(a.y + a.height).toBeLessThanOrEqual(b.y);
  };
  // One column: what you were playing, then Continue, New Game and the Daily, top to bottom.
  await below(start, action);
  if (freeInProgress) {
    await expect(primary).toHaveText('Continue');
    await below(primary, start);
    // A persistent summary replaces the hover-only tooltip. It must be
    // readable before hover as well as after it, including on touch devices.
    const summary = page.getByTestId('free-play-summary');
    await expect(summary).toContainText('20 of 81 filled');
    await expect(summary).toBeInViewport({ ratio: 1 });
    await primary.hover();
    await expect(summary).toBeInViewport({ ratio: 1 });
    await below(summary, primary);
  } else {
    await expect(primary).toHaveText('New Game');
    await expect(page.getByRole('button', { name: 'Continue', exact: true })).toHaveCount(0);
  }

  for (const name of ['Progress', 'Archive', 'Rankings', 'Settings']) {
    const button = page.getByRole('button', { name, exact: true });
    await expect(button).toBeVisible();
    await expect(button.locator('svg')).toHaveCount(1);
  }
}

test.describe('menu: icon states × themes', () => {
  const themes: ThemeType[] = ['default', 'light', 'dark', 'grayscale', 'device'];
  const dailyStates: DailyStatus[] = ['play', 'resume', 'completed'];

  for (const theme of themes) {
    for (const daily of dailyStates) {
      // Exercise the fresh chooser too. This fixture seeds only the active slot.
      const freeInProgress = daily !== 'resume';
      const label = theme === 'device' ? `${theme}.dark` : theme;

      test(`${label}: daily.${daily} + free.${freeInProgress ? 'inProgress' : 'none'}`, async ({ page }) => {
        await prepareForVisualSnapshot(page, 'desktop');
        await setTheme(page, theme, 'dark');
        await seedMenuState({ page, daily, freeInProgress });

        await page.goto('/');
        await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();

        await expectIconsVisible(page, daily, freeInProgress);
      });
    }

    if (theme === 'device') {
      test(`device.light: daily.play + free.none`, async ({ page }) => {
        await prepareForVisualSnapshot(page, 'desktop');
        await setTheme(page, 'device', 'light');
        await seedMenuState({ page, daily: 'play', freeInProgress: false });

        await page.goto('/');
        await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();
        await expectIconsVisible(page, 'play', false);
      });
    }
  }
});
