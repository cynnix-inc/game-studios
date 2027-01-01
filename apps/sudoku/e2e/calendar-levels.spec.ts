import { expect, test } from '@playwright/test';

test.use({
  storageState: { cookies: [], origins: [] },
  serviceWorkers: 'block',
  reducedMotion: 'reduce',
  viewport: { width: 320, height: 568 },
});

// Five consecutive published boards independently cover the five Daily tiers.
const week = ['Novice', 'Skilled', 'Advanced', 'Expert', 'Fiendish'];

test('Daily shows levels alongside completed and paused dates without fetching the archive', async ({ page, baseURL }) => {
  const site = new URL(baseURL!);
  const local = ['localhost', '127.0.0.1'].includes(site.hostname);
  if (!local && site.origin !== 'https://stage.sudoku.cynnix.com') throw new Error('Use staging or localhost');
  const requestedBoards: string[] = [];
  await page.context().route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    const fixture = local && url.hostname === '127.0.0.1' && url.pathname.startsWith('/daily/');
    if (req.method() !== 'GET' || (url.origin !== site.origin && !fixture)) return route.abort();
    if (/\/daily\/2026-07-\d\d\.json$/.test(url.pathname)) requestedBoards.push(url.pathname);
    // The local mock only has the last 30 days. Staging uses its real manifest.
    if (fixture && url.pathname === '/daily/manifest.json') {
      const entries = week.map((level, index) => {
        const day = '2026-07-' + (13 + index);
        return { date_key: day, url: 'daily/' + day + '.json', difficulty: level.toLowerCase() };
      });
      return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { schema_version: 1, entries } });
    }
    return route.continue();
  });
  await page.addInitScript(() => {
    const now = Date.now();
    function save(slot: string, data: unknown) {
      localStorage.setItem('cynnix.save.sudoku.' + slot, JSON.stringify({ gameKey: 'sudoku', slot, updatedAtMs: now, data }));
    }
    save('daily:completion_index_v1', { v: 1, byDateKey: { '2026-07-16': { completedAtMs: now } } });
    save('main', {
      v: 1, mode: 'daily', dailyDateKey: '2026-07-14', difficulty: 'skilled', runStatus: 'paused',
      serializedPuzzle: '123' + '.'.repeat(78), givensMask: Array.from({ length: 81 }, (_, i) => i < 2),
      mistakes: 0, hintsUsedCount: 0, hintBreakdown: {},
      runTimer: { startedAtMs: now, totalPausedMs: 0, pausedAtMs: now },
    });
  });
  await page.goto('/?daily=2026-07-13');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(button('July 5, not available')).toBeDisabled();
  for (const [index, level] of week.entries()) {
    const day = 13 + index;
    const cell = button('July ' + day + (day === 16 ? ', solved' : day === 14 ? ', in progress' : ''));
    await cell.click();
    await expect(cell).toHaveAttribute('aria-pressed', 'true');
    // The chosen day's level is shown once, under the calendar (decision D4), not on every date.
    const shown = page.getByTestId('daily-selected-level');
    await expect(shown).toHaveText(level);
    await expect(shown).toHaveAttribute('aria-label', level + ', level ' + (index + 1) + ' of 6');
    if (day === 14) await expect(button('Resume July 14')).toBeVisible();
    if (day === 16) await expect(button('Play July 16 again')).toBeVisible();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(requestedBoards).toEqual([]);
});
