import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test.use({
  storageState: { cookies: [], origins: [] },
  serviceWorkers: 'block',
  reducedMotion: 'reduce',
});

test.beforeEach(async ({ page, baseURL }) => {
  const site = new URL(baseURL!);
  const local = ['localhost', '127.0.0.1'].includes(site.hostname);
  if (!local && site.origin !== 'https://stage.sudoku.cynnix.com') throw new Error('Use staging or localhost');

  // Use fresh guest storage. Only static game assets and puzzle fixtures may load.
  await page.context().route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const fixture = local && url.hostname === '127.0.0.1' && url.pathname.startsWith('/daily/');
    return request.method() === 'GET' && (url.origin === site.origin || fixture)
      ? route.continue() : route.abort();
  });
  await page.addLocatorHandler(
    page.getByRole('button', { name: /^Dismiss (tip:|.+ rules$)/ }),
    (tip) => tip.click(),
    { noWaitAfter: true },
  );
});

test('unreadable Daily history leaves Continue available and Retry recovers today’s result', async ({ page }) => {
  await page.goto('/');
  await button(page, 'New Game').click();
  await button(page, 'Novice, level 1 of 6').click();
  await button(page, 'Start puzzle').click();
  await button(page, 'Notes off').click();
  await page.getByRole('button', { name: /^Cell row .+, empty/ }).first().click();
  await page.getByRole('button', { name: /^Digit [1-9]/, disabled: false }).first().click();
  const note = page.getByRole('button', { name: /, notes \d/ }).first();
  await expect(note).toBeVisible();
  await button(page, 'Pause game').click();
  await button(page, 'Save and go Home').click();
  await expect(button(page, 'Continue')).toBeVisible();

  const key = 'cynnix.save.sudoku.daily:completion_index_v1';
  await page.evaluate((key) => localStorage.setItem(key, '{broken'), key);
  await page.reload();
  await expect(page.getByText('Couldn’t read Daily results.')).toBeVisible();
  await button(page, 'Continue').click();
  await expect(note).toBeVisible();
  await button(page, 'Pause game').click();
  await button(page, 'Save and go Home').click();
  await expect(button(page, 'Retry')).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe('{broken');

  await page.evaluate((key) => {
    const now = Date.now();
    const today = new Date(now).toISOString().slice(0, 10);
    localStorage.setItem(key, JSON.stringify({
      gameKey: 'sudoku', slot: 'daily:completion_index_v1', updatedAtMs: now,
      data: { v: 1, byDateKey: { [today]: { completedAtMs: now } } },
    }));
  }, key);
  await button(page, 'Retry').click();
  await expect(page.getByRole('button', { name: /^Daily solved, / })).toBeVisible();
  await expect(button(page, 'Continue')).toBeVisible();
  await expect(button(page, 'Retry')).toHaveCount(0);
});

test('guests see when signing in is required for a Daily rank', async ({ page }) => {
  await page.goto('/');
  await button(page, 'Archive').click();
  // A guest is offered sign-in at the ranking decision, before the first move (D5).
  await expect(page.getByText('Sign in before playing to rank.', { exact: true })).toBeVisible();
  await expect(button(page, 'Sign in to rank')).toBeVisible();
  await expect(page.getByText(/^Next puzzle in \d+h \d+m · Midnight UTC$/)).toBeVisible();
  const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);
  await page.goto('/?daily=' + day(1));
  await expect(page.getByText('Sign in before playing to rank.', { exact: true })).toBeVisible();
  await expect(button(page, 'Sign in to rank')).toBeVisible();
  await page.goto('/?daily=' + day(2));
  await expect(page.getByText('Practice only · No rank or streak change')).toBeVisible();
});

test('difficulty rows show solve rates only when starts are known', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => {
    const run = {
      totalTimeMs: 0, totalSetCount: 0, totalClearCount: 0, totalNoteAddCount: 0, totalNoteRemoveCount: 0,
      totalMistakesCount: 0, totalHintsUsedCount: 0, hintBreakdown: {},
    };
    const bucket = (startedCount: number, completedCount: number) => ({
      startedCount, completedCount, abandonedCount: 0, completed: { ...run, totalTimeMs: completedCount * 60000 }, abandoned: run,
    });
    localStorage.setItem('cynnix.save.sudoku.stats', JSON.stringify({
      gameKey: 'sudoku', slot: 'stats', updatedAtMs: 1,
      data: {
        kind: 'sudoku_stats', schemaVersion: 3, updatedAtMs: 1, updatedByDeviceId: 'test',
        devices: { test: { updatedAtMs: 1, daily: { rankedCount: 0, replayCount: 0 }, buckets: {
          'free::classic::none::novice::0': bucket(3, 2),
          'free::classic::none::skilled::0': bucket(0, 1),
          'daily::classic::none::novice::0': bucket(1, 1),
        } } },
      },
    }));
  });
  await page.goto('/');
  await button(page, 'Progress').click();
  await button(page, 'By difficulty').click();
  await expect(page.getByText('3 of 4 solved · 75%')).toBeVisible();
  await expect(page.getByText('1 solved', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Free Play', exact: true }).click();
  await expect(page.getByText('2 of 3 solved · 67%')).toBeVisible();
  await page.getByRole('tab', { name: 'Daily', exact: true }).click();
  await expect(page.getByText('1 of 1 solved · 100%')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
