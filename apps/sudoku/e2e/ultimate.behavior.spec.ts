import { expect, test, type Locator, type Page } from '@playwright/test';

test.describe('ultimate: behavior gates (Figma Make parity)', () => {
  // Expo web startup + first render can be close to the default 60s on slower machines.
  test.describe.configure({ timeout: 120_000 });

  async function gotoMenu(page: Page) {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();
  }

  test('auth modal opens and closes (overlay + close button)', async ({ page }) => {
    await gotoMenu(page);

    const sheet = page.getByRole('heading', { name: 'Sign in', exact: true });
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(sheet).toBeVisible();

    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(sheet).toHaveCount(0);

    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(sheet).toBeVisible();

    // Close via overlay click (outside the card).
    await page.mouse.click(5, 5);
    await expect(sheet).toHaveCount(0);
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
    await button('Sign in').click();
    await page.getByLabel('Email address', { exact: true }).fill(account);
    await button('Send sign-in link').click();
    await expect(page.getByText('Check your email', { exact: true })).toBeVisible();
    await expect(page.getByText(/check spam or try Google/)).toBeVisible();
    await button('Back to sign-in options').click();
    await expect(button('Sign in with Google')).toBeEnabled();
    await expect(page.getByLabel('Email address', { exact: true })).toHaveValue(account);
    expect(requests).toBe(1);
    await page.getByLabel('Email address', { exact: true }).fill('limited@example.invalid');
    await button('Send sign-in link').click();
    await expect(page.getByRole('alert').filter({ hasText: 'Too many sign-in emails' })).toBeVisible();
    await expect(button('Sign in with Google')).toBeInViewport();
    await expect(button('Sign in with Google')).toBeEnabled();
    await expect(page.getByText('Check your email', { exact: true })).toHaveCount(0);
    expect(requests).toBe(2);
  });

  test('pause screen opens and closes (Pause game button + its close button)', async ({ page }) => {
    await gotoMenu(page);

    await page.getByRole('button', { name: 'New Game' }).click();
    await page.getByRole('button', { name: 'Change puzzle type' }).click();
    // Change the type and return to the same setup.
    await page.getByRole('button', { name: 'Choose Classic Sudoku' }).click();
    await expect(page.getByText('Select difficulty', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Novice, level 1 of 6', exact: true }).click();
    await page.getByRole('button', { name: 'Start puzzle' }).click();

    // Pause screen closed
    await expect(page.getByRole('button', { name: 'Pause game' })).toBeVisible();
    await expect(page.getByLabel('Resume game', { exact: true })).toHaveCount(0);

    // Open
    await page.getByRole('button', { name: 'Pause game' }).click();
    await expect(page.getByLabel('Resume game', { exact: true })).toBeVisible();

    // Close with its X
    await page.getByLabel('Resume game', { exact: true }).click();
    await expect(page.getByLabel('Resume game', { exact: true })).toHaveCount(0);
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
    await page.getByRole('button', { name: 'Choose Classic Sudoku' }).click();
    await expect(page.getByText('Select difficulty', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Novice, level 1 of 6', exact: true }).click();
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
    await page.getByRole('button', { name: 'Choose Classic Sudoku' }).click();
    await expect(page.getByText('Select difficulty', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Novice, level 1 of 6', exact: true }).click();
    await page.getByRole('button', { name: 'Start puzzle' }).click();
    await expect(page.getByLabel('Sudoku grid')).toBeVisible();

    // Open the pause screen
    await page.getByRole('button', { name: 'Pause game' }).click();
    await expect(page.getByLabel('Resume game', { exact: true })).toBeVisible();

    // Expand gameplay assists in place
    await page.getByRole('button', { name: 'Gameplay assists', exact: true }).click();
    const autoAdvance = page.getByRole('switch', { name: 'Auto-advance' });
    await expect(autoAdvance).toBeVisible();

    // Resume so we can interact with the board.
    await page.getByRole('button', { name: 'Resume', exact: true }).click();
    await expect(page.getByLabel('Resume game', { exact: true })).toHaveCount(0);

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
    await page.getByRole('button', { name: 'Choose Classic Sudoku' }).click();
    await expect(page.getByText('Select difficulty', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Novice, level 1 of 6', exact: true }).click();
    await page.getByRole('button', { name: 'Start puzzle' }).click();
    await expect(page.getByLabel('Sudoku grid')).toBeVisible();

    // Number Lock must be accessible directly from the board, before selecting a cell.
    await page.getByTestId('play-tools').getByRole('button', { name: 'Lock mode off' }).click();
    await expect(page.getByRole('button', { name: 'Lock mode on', exact: true })).toBeVisible();
    // The readout under the board says what Lock is doing.
    await expect(page.getByTestId('play-readout')).toContainText('Lock mode: pick a digit');

    // Choose a locked digit (should not require a selected cell).
    await page.getByRole('button', { name: new RegExp('^Digit 5(,|$)') }).click();

    const target = page.getByRole('button', { name: /^Cell row .+, empty/ }).first();
    const position = (await target.getAttribute('aria-label'))!.split(', empty')[0]!;
    await target.click();
    await expect(page.getByRole('button', { name: new RegExp('^' + position + ', contains 5, entered') })).toBeVisible();
  });

  test('lock mode: picking a digit lights every square that holds it, with no square selected', async ({ page }) => {
    await gotoMenu(page);

    await page.getByRole('button', { name: 'New Game' }).click();
    await page.getByRole('button', { name: 'Change puzzle type' }).click();
    await page.getByRole('button', { name: 'Choose Classic Sudoku' }).click();
    await expect(page.getByText('Select difficulty', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Novice, level 1 of 6', exact: true }).click();
    await page.getByRole('button', { name: 'Start puzzle' }).click();
    await expect(page.getByLabel('Sudoku grid')).toBeVisible();

    await page.getByTestId('play-tools').getByRole('button', { name: 'Lock mode off' }).click();
    await expect(page.getByTestId('play-readout')).toContainText('Lock mode: pick a digit');
    await expect(page.getByRole('button', { name: /^Cell row .+, selected$/ })).toHaveCount(0);

    // A digit the board already shows. Every square rests on one plain ground until it is picked.
    const given = (await page.getByRole('button', { name: /^Cell row .+, contains \d, given/ }).first().getAttribute('aria-label'))!;
    const digit = given.match(/contains (\d)/)![1]!;
    const grounds = async (name: RegExp) => new Set(await page.getByRole('button', { name })
      .evaluateAll((cells) => cells.map((cell) => getComputedStyle(cell).backgroundColor)));
    const holders = new RegExp(`^Cell row .+, contains ${digit},`);
    const others = /^Cell row .+, (empty|contains (?!DIGIT)\d)/;
    const plain = [...(await grounds(/^Cell row .+, empty/))];
    expect(plain).toHaveLength(1);
    expect([...(await grounds(holders))]).toEqual(plain);

    // Pick it on the keypad: every square holding it shares one lit ground, and nothing else lights.
    const key = page.getByRole('button', { name: new RegExp('^Digit ' + digit + '(,|$)') });
    await key.click();
    await expect(page.getByTestId('play-readout')).toContainText('Lock mode: placing ' + digit);
    await expect.poll(async () => {
      const lit = await grounds(holders);
      return lit.size === 1 && !lit.has(plain[0]!);
    }).toBe(true);
    expect([...(await grounds(new RegExp(others.source.replace('DIGIT', digit))))]).toEqual(plain);

    // Picking it again lets go, and the board is plain again.
    await key.click();
    await expect(page.getByTestId('play-readout')).toContainText('Lock mode: pick a digit');
    await expect.poll(async () => [...(await grounds(holders))]).toEqual(plain);

    // A pencil note of the picked digit lights its own ninth of the square, in the very colour of the
    // big lit squares (decision D12, 31 Dec 2026). In Lock mode with Notes on, tapping a square where
    // the digit can still go pencils it in.
    const squares = (await page.getByRole('button', { name: /^Cell row / })
      .evaluateAll((cells) => cells.map((cell) => cell.getAttribute('aria-label') ?? '')))
      .map((label) => {
        const [, r, c, v] = /^Cell row (\d), column (\d), (?:contains (\d))?/.exec(label) ?? [];
        return { r: Number(r), c: Number(c), v: v ? Number(v) : 0 };
      });
    const sees = (a: { r: number; c: number }, b: { r: number; c: number }) => a.r === b.r || a.c === b.c
      || (Math.ceil(a.r / 3) === Math.ceil(b.r / 3) && Math.ceil(a.c / 3) === Math.ceil(b.c / 3));
    const spot = squares.find((s) => s.v === 0 && !squares.some((o) => o.v === Number(digit) && sees(o, s)))!;
    const square = page.getByRole('button', { name: new RegExp(`^Cell row ${spot.r}, column ${spot.c},`) });
    await key.click();
    await page.getByTestId('play-tools').getByRole('button', { name: 'Notes off' }).click();
    await square.click();
    await expect(square).toHaveAttribute('aria-label', new RegExp(`, notes ${digit}(,|$)`));
    const note = square.getByText(digit, { exact: true });
    const lit = square.getByTestId('lit-note');
    await expect(lit).toBeVisible();
    await expect(page.getByTestId('lit-note')).toHaveCount(1);
    await expect(note).toHaveCSS('font-weight', '800');
    // The square just tapped is still fading to its selected colour; the lit squares have settled.
    await expect.poll(async () => {
      const big = [...(await grounds(holders))];
      return big.length === 1 && big[0] === (await lit.evaluate((el) => getComputedStyle(el).backgroundColor));
    }).toBe(true);

    // It is an exact ninth of the square, and the digit sits in the middle of it. The digit's box is cut
    // down to the digit itself (well under its font size), or "the middle" would be the middle of a line
    // of text, which leaves digits sitting low. Big numbers and keypad digits are centred the same way.
    const centred = async (ink: Locator, area: Locator) => {
      const [i, a] = [(await ink.boundingBox())!, (await area.boundingBox())!];
      const fontSize = await ink.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(i.height).toBeLessThan(fontSize * 0.8);
      // Within a pixel: a square's own box also counts the grid line on its right and bottom edge.
      expect(Math.abs(i.x + i.width / 2 - (a.x + a.width / 2))).toBeLessThan(1);
      expect(Math.abs(i.y + i.height / 2 - (a.y + a.height / 2))).toBeLessThan(1);
    };
    const [ninth, whole] = [(await lit.boundingBox())!, (await square.boundingBox())!];
    expect(Math.abs(ninth.width - whole.width / 3)).toBeLessThan(1);
    expect(Math.abs(ninth.height - whole.height / 3)).toBeLessThan(1);
    await centred(note, lit);
    const big = page.getByRole('button', { name: holders }).first();
    await centred(big.getByText(digit, { exact: true }), big);
    await centred(key.getByText(digit, { exact: true }).first(), key);

    // Letting go of the digit makes it an ordinary note again.
    await key.click();
    await expect(page.getByTestId('lit-note')).toHaveCount(0);
    await expect(note).toHaveCSS('font-weight', '600');
  });

  test('Killer: cage totals stay clear of every digit, and big digits sit in the middle, at each digit size', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoMenu(page);

    // With every note showing, each square that has a total also has digits for it to run into.
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Gameplay', exact: true }).click();
    await page.getByRole('switch', { name: 'Auto candidates', exact: true }).click();
    await gotoMenu(page);
    await page.getByRole('button', { name: 'New Game' }).click();
    await page.getByRole('button', { name: 'Change puzzle type' }).click();
    await page.getByRole('button', { name: 'Choose Killer Sudoku' }).click();
    await page.getByRole('button', { name: 'Novice, level 1 of 6', exact: true }).click();
    await page.getByRole('button', { name: 'Start puzzle' }).click();
    await expect(page.getByTestId('cage-total').first()).toBeVisible();

    for (const size of ['M', 'L', 'XL']) {
      if (size !== 'M') {
        await page.getByRole('button', { name: 'Pause game' }).click();
        await page.getByRole('button', { name: 'Gameplay assists', exact: true }).click();
        await page.getByRole('button', { name: 'Customize grid', exact: true }).click();
        await page.getByRole('button', { name: 'Digit size ' + size, exact: true }).click();
        await page.getByRole('button', { name: 'Apply settings', exact: true }).click();
        await page.getByRole('button', { name: 'Resume', exact: true }).click();
      }
      const found = await page.getByTestId('puzzle-board').evaluate((board) => {
        const count = { notes: 0, big: 0 }, touching: string[] = [], offCentre: number[] = [];
        for (const square of board.querySelectorAll('[aria-label^="Cell row "]')) {
          const totalEl = square.querySelector('[data-testid="cage-total"]');
          const total = totalEl?.getBoundingClientRect();
          const area = square.getBoundingClientRect();
          for (const el of square.querySelectorAll('*')) {
            if (el.childElementCount || el === totalEl || !/^\d$/.test(el.textContent ?? '')) continue;
            const ink = el.getBoundingClientRect(), big = el.parentElement === square;
            count[big ? 'big' : 'notes'] += 1;
            if (big) offCentre.push(Math.abs(ink.y + ink.height / 2 - area.y - area.height / 2));
            if (total && ink.top < total.bottom && ink.bottom > total.top && ink.left < total.right && ink.right > total.left)
              touching.push(`${square.getAttribute('aria-label')}: ${el.textContent}`);
          }
        }
        return { count, touching, offCentre: Math.max(...offCentre) };
      });
      expect(found.count.notes).toBeGreaterThan(0);
      expect(found.count.big).toBeGreaterThan(0);
      expect(found.touching).toEqual([]);
      // A square's own box also counts the grid line on its bottom edge. L and XL digits move down a
      // touch on a phone, by just what it takes to clear the total.
      expect(found.offCentre).toBeLessThan(size === 'M' ? 1 : 2.5);
    }
  });

  test('lock mode: tapping a filled cell selects that digit as the locked digit (does not erase)', async ({ page }) => {
    await gotoMenu(page);

    await page.getByRole('button', { name: 'New Game' }).click();
    await page.getByRole('button', { name: 'Change puzzle type' }).click();
    // Change the type and return to the same setup.
    await page.getByRole('button', { name: 'Choose Classic Sudoku' }).click();
    await expect(page.getByText('Select difficulty', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Novice, level 1 of 6', exact: true }).click();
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
    await page.getByRole('button', { name: 'Pause game', exact: true }).click();
    await page.getByRole('button', { name: 'Gameplay assists', exact: true }).click();
    await page.getByRole('switch', { name: 'Lock mode', exact: true }).click();
    await page.getByRole('button', { name: 'Resume', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Lock mode on', exact: true })).toBeVisible();

    // Tapping a filled cell should set the locked digit to 7 and must NOT erase the cell.
    await filledCell.click();
    await expect(filledCell).toContainText('7');

    // Now tap a second empty square. The first entry must stay in place.
    const target = page.getByRole('button', { name: new RegExp(`^${targetLabel},`) });
    await target.click();
    await expect(target).toContainText('7');
    await expect(filledCell).toContainText('7');
    await expect(page.getByTestId('play-readout')).toContainText('Lock mode: placing 7');
    await page.getByRole('button', { name: 'Lock mode on', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Lock mode off', exact: true })).toBeVisible();
    await expect(page.getByTestId('play-readout')).not.toContainText('Lock mode');
  });

  test('settings has its core sections (Gameplay, Customize grid, Theme and keypad, Sound and haptics)', async ({ page }) => {
    await gotoMenu(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByText('Settings', { exact: true })).toBeVisible();

    // Sections from Make Settings.
    await expect(page.getByText('Gameplay', { exact: true })).toBeVisible();
    await expect(page.getByText('Customize grid', { exact: true })).toBeVisible();
    await expect(page.getByText('Theme and keypad', { exact: true })).toBeVisible();
    // Sound effects and haptics are real now and live under this heading. The
    // old catch-all "Audio" section stays gone: it also promised music, which
    // still has nothing behind it.
    await expect(page.getByText('Sound and haptics', { exact: true })).toBeVisible();
    await expect(page.getByText('Audio', { exact: true })).toHaveCount(0);
  });

  test('menu tiles navigate to Stats/Profile/Leaderboard (no disabled placeholders)', async ({ page }) => {
    await gotoMenu(page);

    // Stats
    await page.getByRole('button', { name: 'Progress', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Progress', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back to Home', exact: true }).click();

    // Rankings
    await page.getByRole('button', { name: 'Rankings', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Rankings', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back to Home', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();

    // Profile requires auth in the Make design; for parity we still expect navigation to be possible when signed-in.
    // This assertion is implemented once profile tile is enabled and auth state is available in E2E.
  });
});
