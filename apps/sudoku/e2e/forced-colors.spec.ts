import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] }, serviceWorkers: 'block', reducedMotion: 'reduce' });

test('forced colors keep the grid, play icons and locked digit visible', async ({ page, baseURL, browserName }) => {
  test.skip(browserName !== 'chromium', 'Chromium emulates Windows forced colors.');
  const site = new URL(baseURL!);
  if (!['localhost', '127.0.0.1'].includes(site.hostname)) throw new Error('Use the local game build');
  await page.route('**/*', route => {
    const request = route.request();
    return request.method() === 'GET' && new URL(request.url()).origin === site.origin
      ? route.continue() : route.abort();
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.addLocatorHandler(page.getByRole('button', { name: /^Dismiss tip:/ }), tip => tip.click(), { noWaitAfter: true });
  await page.goto('/');
  await button('New Game').click();
  await button('Start puzzle').click();
  const board = page.getByTestId('puzzle-board');
  const cells = board.getByRole('button', { name: /^Cell row / });
  await expect(cells).toHaveCount(81);
  const frame = board.locator('[data-sudoku-ink="frame"]');
  const boxes = board.locator('[data-sudoku-ink="boxes"]');
  const original = await boxes.evaluate(el => getComputedStyle(el).backgroundColor);
  await page.emulateMedia({ forcedColors: 'active' });

  for (const [width, height] of [[1366, 768], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    const ink = await page.evaluate(() => getComputedStyle(document.documentElement).color);
    for (const layer of [frame, boxes]) {
      await expect(layer).toHaveCSS('background-color', ink);
    }
    // Opting out whole cells would reintroduce the original theme instead of system colors.
    await expect(cells.first()).toHaveCSS('forced-color-adjust', 'auto');
    await expect(cells.first()).not.toHaveCSS('background-color', ink);
    for (const name of ['Pause game', 'Notes off', 'Lock mode off']) {
      const shapes = button(name).locator('svg [stroke]:not([stroke="none"])');
      await expect(button(name).locator('svg')).toBeVisible();
      expect(await shapes.count()).toBeGreaterThan(0);
      for (const shape of await shapes.all()) await expect(shape).toHaveCSS('stroke', ink);
    }
  }

  await button('Lock mode off').click();
  const digit = page.getByTestId('digit-pad').getByRole('button', { name: /^Digit /, disabled: false }).first();
  await digit.click();
  await expect(digit).toHaveAttribute('aria-pressed', 'true');
  await expect(digit).toHaveCSS('outline-style', 'solid');
  await expect(digit).toHaveCSS('outline-width', '2px');
  await page.emulateMedia({ forcedColors: 'none' });
  await expect(boxes).toHaveCSS('background-color', original);
});
