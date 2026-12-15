import { expect, test } from '@playwright/test';

test.use({
  storageState: { cookies: [], origins: [] },
  serviceWorkers: 'block',
  reducedMotion: 'reduce',
  viewport: { width: 320, height: 568 },
});

test.beforeEach(async ({ page, baseURL }) => {
  const site = new URL(baseURL!);
  if (!['localhost', '127.0.0.1'].includes(site.hostname) && site.origin !== 'https://stage.sudoku.cynnix.com') {
    throw new Error('Use staging or localhost');
  }
  await page.context().route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') return route.abort();
    if (url.pathname.endsWith('/daily/manifest.json')) {
      return route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { schema_version: 1, entries: [
          { date_key: '2026-12-14', url: '2026-12-14.json', difficulty: 'advanced' },
          { date_key: '2026-12-15', url: '2026-12-15.json', difficulty: 'expert' },
        ] },
      });
    }
    // The home summary only needs metadata. No account requests or live puzzle payloads.
    return url.origin === site.origin && !url.pathname.includes('/daily/') ? route.continue() : route.abort();
  });
});

test('Home switches the level and action at UTC midnight and keeps yesterday’s streak', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-14T23:59:05Z') });
  await page.addInitScript(() => {
    const slot = 'daily:completion_index_v1';
    localStorage.setItem('cynnix.save.sudoku.' + slot, JSON.stringify({
      gameKey: 'sudoku', slot, updatedAtMs: Date.now(),
      data: { v: 1, byDateKey: {
        '2026-12-13': { completedAtMs: Date.parse('2026-12-13T12:00Z') },
        '2026-12-14': { completedAtMs: Date.parse('2026-12-14T12:00Z') },
      } },
    }));
  });
  await page.goto('/');
  const summary = page.getByTestId('home-daily-summary');
  await expect(summary).toHaveText('Advanced · 2-day streak · Next puzzle in 1m');
  await expect(page.getByRole('button', { name: /^Daily solved, / })).toBeInViewport({ ratio: 1 });
  await page.clock.fastForward(60_000);
  await expect(summary).toHaveText('Expert · 2-day streak · Next puzzle in 24h 0m');
  await expect(summary).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: /^Daily Challenge, / })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Archive' })).toBeInViewport({ ratio: 1 });
});

test('Home never invents a streak for a guest or for unreadable history', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-14T11:14:00Z'));
  await page.goto('/');
  const summary = page.getByTestId('home-daily-summary');
  await expect(summary).toHaveText('Advanced · Next puzzle in 12h 46m');
  await page.evaluate(() => localStorage.setItem('cynnix.save.sudoku.daily:completion_index_v1', '{broken'));
  await page.reload();
  await expect(page.getByText('Couldn’t read Daily results.')).toBeVisible();
  await expect(summary).toHaveText('Advanced · Next puzzle in 12h 46m');
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
});
