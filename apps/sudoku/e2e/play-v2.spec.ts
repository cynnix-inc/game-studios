import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const keys = (page: Page) => page.getByTestId('digit-pad').getByRole('button', { name: /^Digit [1-9]/ });
const clock = (page: Page) => page.getByLabel(/^Time: /);

test.use({
  storageState: { cookies: [], origins: [] },
  serviceWorkers: 'block',
  // Explicitly override the project-wide Desktop Chrome device profile.
  hasTouch: true,
  reducedMotion: 'reduce',
});

test.beforeEach(async ({ page, baseURL }) => {
  const site = new URL(baseURL!);
  if (!['localhost', '127.0.0.1'].includes(site.hostname)) throw new Error('Use the local game build');
  await page.context().route('**/*', (route) => {
    const request = route.request();
    return request.method() === 'GET' && new URL(request.url()).origin === site.origin
      ? route.continue() : route.abort();
  });
  await page.goto('/');
  await button(page, 'New Game').click();
  await button(page, 'Change puzzle type').click();
  await button(page, 'Choose Classic Sudoku').click();
  await button(page, 'Novice, level 1 of 6').click();
});

async function checkKeys(page: Page, width: number, height: number, rows: number) {
  await expect(keys(page)).toHaveCount(9);
  await expect(async () => {
    const boxes = await keys(page).evaluateAll((buttons) => buttons.map((el) => {
      const { x, y, width: w, height: h } = el.getBoundingClientRect();
      const centre = document.elementFromPoint(x + w / 2, y + h / 2);
      const covered = el.getAttribute('aria-disabled') !== 'true' && !el.contains(centre);
      return { x, y, w, h, covered };
    }));
    expect(new Set(boxes.map((b) => b.y)).size).toBe(rows);
    for (const box of boxes) {
      expect(box.w).toBeGreaterThanOrEqual(44);
      expect(box.h).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.w).toBeLessThanOrEqual(width);
      expect(box.y + box.h).toBeLessThanOrEqual(height);
      expect(box.covered).toBe(false);
    }
    const board = (await page.getByTestId('puzzle-board').boundingBox())!;
    const guidance = (await page.getByTestId('play-message').boundingBox())!;
    expect(guidance.y + guidance.height).toBeLessThanOrEqual(boxes[0]!.y);
    if (width > height) expect(guidance.x).toBeGreaterThanOrEqual(board.x + board.width);
    else expect(guidance.y).toBeGreaterThanOrEqual(board.y + board.height);
  }).toPass({ timeout: 5_000 });
}

test('large digits, notes and counts fit through Why and Next without moving the board or charging again', async ({ page }) => {
  test.setTimeout(120_000);
  await button(page, 'Start puzzle').click();
  await button(page, 'Pause game').click();
  await button(page, 'Gameplay assists').click();
  const remaining = page.getByRole('switch', { name: 'Show remaining counts' });
  await remaining.click();
  await expect(remaining).toBeChecked();
  await button(page, 'Customize grid').click();
  await button(page, 'Digit size XL').click();
  await button(page, 'Note size XL').click();
  await button(page, 'Apply settings').click();
  await button(page, 'Resume').click();
  await button(page, 'Notes off').click();
  await page.getByRole('button', { name: /^Cell row .+, empty/ }).first().click();
  await page.keyboard.press('2');
  await page.keyboard.press('8');
  await button(page, 'Notes on').click();
  await expect(page.getByRole('button', { name: /notes 2, 8/ })).toHaveCount(1);
  for (const [width, height, rows] of [[320, 568, 2], [375, 667, 3], [390, 844, 3], [568, 264, 2], [667, 297, 2], [568, 320, 3],
    [844, 390, 3], [768, 1024, 3], [1366, 768, 3]] as const) {
    await page.setViewportSize({ width, height });
    await button(page, 'Hint').tap();
    await expect(button(page, 'Show why')).toBeVisible();
    await checkKeys(page, width, height, rows);
    const board = await page.getByTestId('puzzle-board').boundingBox();
    for (const action of ['Show why', 'Next step']) {
      await button(page, action).tap();
      await checkKeys(page, width, height, rows);
      expect(await page.getByTestId('puzzle-board').boundingBox()).toEqual(board);
      // The technique and its square always show on their own line, with two full lines of the
      // explanation below. In very short landscape (a slot under 76px) the title scrolls with the
      // text instead, and the title and two lines still show. Longer explanations scroll, but a
      // short hint must not require a tiny swipe.
      const slot = (await page.getByTestId('play-guidance').boundingBox())!;
      const message = page.getByTestId('play-message-scroll');
      const { visible, full } = await message.evaluate((el) => ({ visible: el.clientHeight, full: el.scrollHeight }));
      const needed = slot.height >= 76 ? 2 * 20 : 3 * 18;
      expect(visible).toBeGreaterThanOrEqual(Math.min(full, needed));
    }
    await button(page, 'Close hint').tap();
  }
  await button(page, 'Pause game').click();
  await expect(page.getByLabel('Hints used: 1')).toBeVisible();
});

test('arrow keys move focus and selection across boxes without placing a locked digit', async ({ page }) => {
  await button(page, 'Start puzzle').click();
  const cell = (row: number, col: number) =>
    page.getByRole('button', { name: new RegExp('^Cell row ' + row + ', column ' + col + ',') });
  await cell(1, 3).click();
  await button(page, 'Lock mode off').click();
  const digit = page.getByRole('button', { name: /^Digit [1-9]/, disabled: false }).first();
  const chosen = (await digit.getAttribute('aria-label'))!.match(/^Digit (\d)/)![1]!;
  await digit.click();
  await expect(page.getByTestId('play-readout')).toContainText('Lock mode: placing ' + chosen);

  for (const [key, row, col] of [
    ['ArrowRight', 1, 4], ['ArrowDown', 2, 4], ['ArrowDown', 3, 4], ['ArrowDown', 4, 4],
    ['ArrowLeft', 4, 3], ['ArrowUp', 3, 3],
  ] as const) {
    await page.keyboard.press(key);
    await expect(cell(row, col)).toBeFocused();
    await expect(cell(row, col)).toHaveAttribute('aria-label', /, selected/);
  }
  await expect(page.getByTestId('play-readout')).toContainText('Lock mode: placing ' + chosen);
  await expect(button(page, 'Undo')).toBeDisabled();
  await expect(page.getByRole('button', { name: /, entered/ })).toHaveCount(0);
});

test('a Zen puzzle stays untimed across settings, cancelled restart and resume', async ({ page }) => {
  await page.getByRole('switch', { name: 'Zen mode' }).click();
  await button(page, 'Start puzzle').click();
  await expect(page.getByText('Zen · Novice', { exact: true })).toBeVisible();
  const empty = page.getByRole('button', { name: /^Cell row .+, empty/ }).first();
  await empty.click();
  await page.keyboard.press('n');
  await page.keyboard.press('3');
  await page.keyboard.press('u');
  await button(page, 'Redo').click();
  await page.keyboard.press('Escape');
  await button(page, 'Settings').click();
  await button(page, 'Gameplay').click();
  const zen = page.getByRole('switch', { name: 'Zen mode' });
  await zen.click();
  await expect(zen).not.toBeChecked();
  await button(page, 'Back to game').click();
  await button(page, 'Restart puzzle').click();
  await button(page, 'Keep playing').click();
  await expect(clock(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /notes 3/ })).toHaveCount(1);
  await button(page, 'Pause game').click();
  await button(page, 'Save and go Home').click();
  await button(page, 'Continue').click();
  await expect(page.getByText('Zen · Novice', { exact: true })).toBeVisible();
  await expect(clock(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /notes 3/ })).toHaveCount(1);
});

test('the hint button owns its label without an extra image, caption or switch', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await button(page, 'Start puzzle').click();
  const tools = page.getByTestId('play-tools');
  await expect(button(page, 'Notes off')).toHaveAttribute('aria-pressed', 'false');
  await expect(button(page, 'Lock mode off')).toHaveAttribute('aria-pressed', 'false');
  await expect(button(page, 'Hint')).toHaveAttribute('aria-expanded', 'false');
  await button(page, 'Hint').tap();

  const hide = button(page, 'Hide hint');
  await expect(hide).toHaveAttribute('aria-expanded', 'true');
  await expect(hide).not.toHaveAttribute('aria-pressed');
  await expect(hide.locator('svg')).toBeVisible();
  await expect(hide.getByText('Hide hint', { exact: true })).toHaveAttribute('aria-hidden', 'true');
  await expect(tools.locator('svg:not([aria-hidden="true"])')).toHaveCount(0);
  // Every drawing in the hint card (light bulb, Close, Show why) is decorative.
  const card = page.getByTestId('play-message');
  await expect(card.locator('svg').first()).toBeVisible();
  await expect(card.locator('svg:not([aria-hidden="true"])')).toHaveCount(0);
  await expect(button(page, 'Close hint').locator('svg')).toHaveAttribute('aria-hidden', 'true');
  await button(page, 'Show why').tap();
  await expect(button(page, 'Previous step').locator('svg')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#us3-a11y-live-region')).toContainText('Logic hint');
  await hide.tap();
  await expect(button(page, 'Hint')).toHaveAttribute('aria-expanded', 'false');
  await expect(button(page, 'Close hint')).toHaveCount(0);
});

test('pause after a hint focuses Resume and keeps the summary separate from announcements', async ({ page }) => {
  await button(page, 'Start puzzle').click();
  await button(page, 'Hint').click();
  await button(page, 'Show why').click();
  await button(page, 'Next step').click();
  const announcements = page.locator('#us3-a11y-live-region');
  await expect(announcements).toContainText('Logic hint');
  await button(page, 'Close hint').click();
  await button(page, 'Pause game').click();

  const pause = page.getByRole('region', { name: 'Paused', exact: true });
  await expect(pause).toBeVisible();
  await expect(pause).not.toHaveAttribute('aria-modal', 'true');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(button(page, 'Resume')).toBeFocused();
  const details = pause.getByRole('group', { name: 'Puzzle details' });
  await expect(details).toHaveAttribute('aria-live', 'off');
  await expect(details.getByLabel('Hints used: 1')).toBeVisible();
  await expect(announcements).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Cell row / })).toHaveCount(0);

  // Reading order: Resume game (the X), Resume, Save and go Home, the rules, ... Restart puzzle,
  // and focus wraps within the pause screen.
  await page.keyboard.press('Tab');
  await expect(button(page, 'Save and go Home')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(button(page, 'Classic Sudoku rules')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(button(page, 'Resume game')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(button(page, 'Restart puzzle')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(button(page, 'Resume game')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(button(page, 'Resume')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(pause).toHaveCount(0);
  await expect(page.getByTestId('puzzle-board')).toBeVisible();
  await button(page, 'Pause game').click();
  await button(page, 'Restart puzzle').click();
  const restart = page.getByRole('dialog', { name: 'Restart this puzzle?' });
  await expect(restart).toHaveAttribute('aria-modal', 'true');
  await button(page, 'Cancel restart').click();
  await expect(restart).toHaveCount(0);
  await expect(button(page, 'Resume')).toBeFocused();
  // The X closes it too.
  await button(page, 'Resume game').click();
  await expect(pause).toHaveCount(0);
});

test('returning from the background keeps the board hidden until the player resumes', async ({ page }) => {
  await button(page, 'Start puzzle').click();
  const grid = page.getByTestId('puzzle-board');
  await page.getByRole('button', { name: /^Cell row .+, empty/ }).first().click();
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Reflect.deleteProperty(document, 'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(button(page, 'Resume')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Welcome back', exact: true })).toBeVisible();
  await expect(button(page, 'Resume')).toBeFocused();
  await expect(grid).toBeHidden();
  await page.keyboard.press('6');
  await button(page, 'Resume').click();
  await expect(grid).toBeVisible();
  await expect(page.getByRole('button', { name: /, entered/ })).toHaveCount(0);
});

test('Play again waits for a completed save, then starts a clean puzzle at the same level', async ({ page }) => {
  await button(page, 'Start puzzle').click();
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('cynnix.save.sudoku.main') ?? 'null')?.data);
  await expect.poll(async () => (await saved())?.serializedSolution ?? '').toHaveLength(81);
  const original = await saved();
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'cynnix.save.sudoku.main' && JSON.parse(value).data.runStatus === 'completed')
        throw new DOMException('Full device', 'QuotaExceededError');
      return write.call(this, key, value);
    };
    window.addEventListener('free-space', () => { Storage.prototype.setItem = write; }, { once: true });
  });
  const blanks = await page.getByRole('button', { name: /^Cell row .+, empty/ }).evaluateAll((items) =>
    items.map((el) => el.getAttribute('aria-label')!.split(', empty')[0]!));
  for (const label of blanks) {
    const [, row, col] = label.match(/row (\d), column (\d)/)!;
    // Use the actual touch target and verify selection before sending the digit.
    const cell = page.getByRole('button', { name: new RegExp('^' + label + ',') });
    const box = (await cell.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(cell).toHaveAccessibleName(/selected/);
    await page.keyboard.press(original.serializedSolution[(Number(row) - 1) * 9 + Number(col) - 1]);
  }
  await button(page, 'Play again').click();
  await expect(page.getByRole('dialog', { name: 'Puzzle complete' })).toBeVisible();
  await expect(button(page, 'Retry save')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('free-space')));
  await button(page, 'Retry save').click();
  await expect(button(page, 'Undo')).toBeDisabled();
  // Redo keeps its place (decision D3, rule X7) and is inactive with nothing to redo.
  await expect(button(page, 'Redo')).toBeDisabled();
  await expect(page.getByRole('button', { name: /, entered/ })).toHaveCount(0);
  await expect.poll(saved).toMatchObject({
    runId: expect.not.stringMatching(new RegExp('^' + original.runId + '$')),
    variantId: 'classic', difficulty: 'novice', runStatus: 'paused', moves: [], undoStack: [], redoStack: [],
  });
});
