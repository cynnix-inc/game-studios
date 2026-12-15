import { expect, test, type Page } from '@playwright/test';

test.describe('ultimate: behavior gates (Figma Make parity)', () => {
  // Expo web startup + first render can be close to the default 60s on slower machines.
  test.describe.configure({ timeout: 120_000 });

  async function gotoMenu(page: Page) {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();
  }

  test('auth modal opens and closes (overlay + close button)', async ({ page }) => {
    await gotoMenu(page);

    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('Welcome to Ultimate Sudoku', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByText('Welcome to Ultimate Sudoku', { exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('Welcome to Ultimate Sudoku', { exact: true })).toBeVisible();

    // Close via overlay click (outside the card).
    await page.mouse.click(5, 5);
    await expect(page.getByText('Welcome to Ultimate Sudoku', { exact: true })).toHaveCount(0);
  });

  test('email sign-in offers a way back to Google after acceptance or a delivery limit', async ({ page, baseURL }) => {
    if (!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname)) throw new Error('Local test only');
    await page.setViewportSize({ width: 375, height: 667 });
    const account = 'player@example.invalid';
    let requests = 0;
    page.on('request', (req) => {
      if (req.method() === 'POST' && new URL(req.url()).pathname === '/auth/v1/otp') requests++;
    });
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await gotoMenu(page);
    await button('Sign In').click();
    await page.getByLabel('Email', { exact: true }).fill(account);
    await button('Send sign-in link').click();
    await expect(page.getByText('Check your email', { exact: true })).toBeVisible();
    await expect(page.getByText(/check spam or try Google/)).toBeVisible();
    await button('Back to sign-in options').click();
    await expect(button('Sign in with Google')).toBeEnabled();
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue(account);
    expect(requests).toBe(1);
    await page.getByLabel('Email', { exact: true }).fill('limited@example.invalid');
    await button('Send sign-in link').click();
    await expect(page.getByRole('alert').filter({ hasText: 'Too many sign-in emails' })).toBeVisible();
    await expect(button('Sign in with Google')).toBeInViewport();
    await expect(button('Sign in with Google')).toBeEnabled();
    await expect(page.getByText('Check your email', { exact: true })).toHaveCount(0);
    expect(requests).toBe(2);
  });

  test('game menu opens and closes (Menu button + overlay)', async ({ page }) => {
    await gotoMenu(page);

    await page.getByRole('button', { name: 'New Game' }).click();
    await page.getByRole('button', { name: 'Change puzzle type' }).click();
    // Change the type and return to the same setup.
    await page.getByRole('button', { name: 'Play Classic Sudoku' }).click();
    await expect(page.getByText('Select Difficulty', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Novice' }).click();
    await page.getByRole('button', { name: 'Start puzzle' }).click();

    // Menu closed
    await expect(page.getByRole('button', { name: 'Menu' })).toBeVisible();
    await expect(page.getByLabel('Close menu')).toHaveCount(0);

    // Open
    await page.getByRole('button', { name: 'Menu' }).click();
    await expect(page.getByLabel('Close menu')).toBeVisible();

    // Close via overlay
    await page.getByLabel('Close menu').click();
    await expect(page.getByLabel('Close menu')).toHaveCount(0);
  });

  // The 'in-game menu sliders are interactive (music volume updates)' test was
  // removed with the in-game Audio Settings card. Sound effects and haptics now
  // live on the Settings screen (covered below); music remains unimplemented, so
  // there is still no music slider anywhere to drive.

  test('game layout: grid does not overflow viewport width (no horizontal scroll) on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoMenu(page);

    await page.getByRole('button', { name: 'New Game' }).click();
    await page.getByRole('button', { name: 'Change puzzle type' }).click();
    // Change the type and return to the same setup.
    await page.getByRole('button', { name: 'Play Classic Sudoku' }).click();
    await expect(page.getByText('Select Difficulty', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Novice' }).click();
    await page.getByRole('button', { name: 'Start puzzle' }).click();

    const grid = page.getByLabel('Sudoku grid');
    await expect(grid).toBeVisible();

    const box = await grid.boundingBox();
    expect(box, 'Expected Sudoku grid to have a bounding box').not.toBeNull();
    if (!box) return;

    // Guardrail: the rendered grid must fit within the viewport width.
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390 + 1);

    // Stronger guardrail: no horizontal scrolling on the page.
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  });

  test('auto-advance moves selection to the next empty editable cell after digit entry', async ({ page }) => {
    // Seed settings deterministically so we don't rely on RN-web switch semantics for this gate.
    // The app loads settings from local save key: `cynnix.save.${gameKey}.${slot}`.
    await page.addInitScript(() => {
      const key = 'cynnix.save.sudoku.settings';
      const save = {
        gameKey: 'sudoku',
        slot: 'settings',
        updatedAtMs: 0,
        data: {
          schemaVersion: 1,
          kind: 'sudoku_settings',
          updatedAtMs: 0,
          updatedByDeviceId: 'e2e',
          toggles: { autoAdvance: true },
          extra: {},
        },
      };
      window.localStorage.setItem(key, JSON.stringify(save));
    });

    await gotoMenu(page);

    await page.getByRole('button', { name: 'New Game' }).click();
    await page.getByRole('button', { name: 'Change puzzle type' }).click();
    // Change the type and return to the same setup.
    await page.getByRole('button', { name: 'Play Classic Sudoku' }).click();
    await expect(page.getByText('Select Difficulty', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Novice' }).click();
    await page.getByRole('button', { name: 'Start puzzle' }).click();
    await expect(page.getByLabel('Sudoku grid')).toBeVisible();

    // Open in-game menu
    await page.getByRole('button', { name: 'Menu' }).click();
    await expect(page.getByLabel('Close menu')).toBeVisible();

    // Expand gameplay section
    await page.getByRole('button', { name: 'Gameplay Assists' }).click();
    const autoAdvance = page.getByRole('switch', { name: 'Auto-advance' });
    await expect(autoAdvance).toBeVisible();

    // Close menu so we can interact with the board.
    // On web there can be 2 "Resume" buttons (header + menu). Prefer header toggle for stability.
    await page.getByRole('button', { name: 'Resume' }).first().click();
    await expect(page.getByLabel('Close menu')).toHaveCount(0);

    // Find a non-given cell in the top-left region to keep this deterministic across puzzles.
    // We scan a small region and pick the first cell that is not marked as "given".
    let startLabel: string | null = null;
    for (let r = 1; r <= 3 && !startLabel; r++) {
      for (let c = 1; c <= 3 && !startLabel; c++) {
        const label = `Cell row ${r}, column ${c}`;
        const cell = page.getByRole('button', { name: new RegExp(`^${label},`) });
        const aria = (await cell.first().getAttribute('aria-label')) ?? '';
        if (!aria.includes('given')) startLabel = label;
      }
    }
    expect(startLabel, 'Expected at least one editable cell in the 3x3 top-left region').not.toBeNull();

    // Select the start cell and enter a digit
    const startCell = page.getByRole('button', { name: new RegExp(`^${startLabel},`) });
    await startCell.click();
    await page.getByRole('button', { name: new RegExp('^Digit 5(,|$)') }).click();

    // Sanity: digit was applied (avoids false positives if keypad is disabled).
    await expect(startCell).toContainText('5');

    // Auto-advance should move selection away from the start cell.
    await expect(page.getByRole('button', { name: new RegExp(`^${startLabel},.*, selected$`) })).toHaveCount(0);

    // And some other cell should now be selected.
    await expect(page.getByRole('button', { name: /, selected$/ })).toBeVisible();
  });

  test('lock mode: choosing a digit and tapping an empty cell places that digit', async ({ page }) => {
    await gotoMenu(page);

    await page.getByRole('button', { name: 'New Game' }).click();
    await page.getByRole('button', { name: 'Change puzzle type' }).click();
    // Change the type and return to the same setup.
    await page.getByRole('button', { name: 'Play Classic Sudoku' }).click();
    await expect(page.getByText('Select Difficulty', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Novice' }).click();
    await page.getByRole('button', { name: 'Start puzzle' }).click();
    await expect(page.getByLabel('Sudoku grid')).toBeVisible();

    // Number Lock must be accessible directly from the board, before selecting a cell.
    await page.getByTestId('play-tools').getByRole('button', { name: 'Lock mode off' }).click();
    await expect(page.getByRole('button', { name: 'Lock mode on', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Turn off lock mode' })).toBeVisible();

    // Choose a locked digit (should not require a selected cell).
    await page.getByRole('button', { name: new RegExp('^Digit 5(,|$)') }).click();

    const target = page.getByRole('button', { name: /^Cell row .+, empty/ }).first();
    const position = (await target.getAttribute('aria-label'))!.split(', empty')[0]!;
    await target.click();
    await expect(page.getByRole('button', { name: new RegExp('^' + position + ', contains 5, entered') })).toBeVisible();
  });

  test('lock mode: tapping a filled cell selects that digit as the locked digit (does not erase)', async ({ page }) => {
    await gotoMenu(page);

    await page.getByRole('button', { name: 'New Game' }).click();
    await page.getByRole('button', { name: 'Change puzzle type' }).click();
    // Change the type and return to the same setup.
    await page.getByRole('button', { name: 'Play Classic Sudoku' }).click();
    await expect(page.getByText('Select Difficulty', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Novice' }).click();
    await page.getByRole('button', { name: 'Start puzzle' }).click();
    await expect(page.getByLabel('Sudoku grid')).toBeVisible();

    // A real Novice board can have only one opening in its first box. Find two
    // different editable squares in the same box, and keep addressing both by position.
    const blanks = await page.getByRole('button', { name: /^Cell row .+, empty/ })
      .evaluateAll((elements) => elements.map((el) => el.getAttribute('aria-label')!.split(', empty')[0]!));
    const boxOf = (label: string) => {
      const [r, c] = label.match(/\d/g)!.map(Number);
      return 3 * Math.floor((r! - 1) / 3) + Math.floor((c! - 1) / 3);
    };
    const filledLabel = blanks.find((a) => blanks.some((b) => a !== b && boxOf(a) === boxOf(b)))!;
    const targetLabel = blanks.find((b) => b !== filledLabel && boxOf(b) === boxOf(filledLabel))!;
    expect(filledLabel).toBeDefined();
    expect(targetLabel).toBeDefined();
    const filledCell = page.getByRole('button', { name: new RegExp('^' + filledLabel + ',') });
    await filledCell.click();
    await page.getByRole('button', { name: new RegExp('^Digit 7(,|$)') }).click();
    await expect(filledCell).toContainText('7');

    // Enable lock mode.
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'Gameplay Assists' }).click();
    await page.getByRole('switch', { name: 'Lock mode', exact: true }).click();
    await page.getByRole('button', { name: 'Resume' }).first().click();
    await expect(page.getByRole('button', { name: 'Turn off lock mode' })).toBeVisible();

    // Tapping a filled cell should set the locked digit to 7 and must NOT erase the cell.
    await filledCell.click();
    await expect(filledCell).toContainText('7');

    // Now tap a second empty square. The first entry must stay in place.
    const target = page.getByRole('button', { name: new RegExp(`^${targetLabel},`) });
    await target.click();
    await expect(target).toContainText('7');
    await expect(filledCell).toContainText('7');
    await page.getByRole('button', { name: 'Turn off lock mode' }).click();
    await expect(page.getByRole('button', { name: 'Turn off lock mode' })).toHaveCount(0);
  });

  test('settings has core sections shown in Make (Gameplay, Grid Customization, Preferences)', async ({ page }) => {
    await gotoMenu(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByText('Settings', { exact: true })).toBeVisible();

    // Sections from Make Settings.
    await expect(page.getByText('Gameplay', { exact: true })).toBeVisible();
    await expect(page.getByText('Grid Customization', { exact: true })).toBeVisible();
    await expect(page.getByText('Preferences', { exact: true })).toBeVisible();
    // Sound effects and haptics are real now and live under this heading. The
    // old catch-all "Audio" section stays gone: it also promised music, which
    // still has nothing behind it.
    await expect(page.getByText('Sound & Haptics', { exact: true })).toBeVisible();
    await expect(page.getByText('Audio', { exact: true })).toHaveCount(0);
  });

  test('menu tiles navigate to Stats/Profile/Leaderboard (no disabled placeholders)', async ({ page }) => {
    await gotoMenu(page);

    // Stats
    await page.getByRole('button', { name: 'Progress' }).click();
    await expect(page.getByText('Your Stats', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back' }).click();

    // Leaderboard
    await page.getByRole('button', { name: 'Rankings' }).click();
    await expect(page.getByText('Leaderboard', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back' }).click();

    // Profile requires auth in the Make design; for parity we still expect navigation to be possible when signed-in.
    // This assertion is implemented once profile tile is enabled and auth state is available in E2E.
  });
});
