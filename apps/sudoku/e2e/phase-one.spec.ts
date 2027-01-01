import { expect, test, type Page } from '@playwright/test';

const variants = [
  { name: 'Classic Sudoku', label: 'Classic', level: 'Novice', markings: 0 },
  { name: 'Sudoku X', label: 'Sudoku X', level: 'Advanced', markings: 17 },
  { name: 'Windoku', label: 'Windoku', level: 'Expert', markings: 36 },
  { name: 'Even/Odd Sudoku', label: 'Even/Odd', level: 'Skilled', markings: 81 },
  { name: 'Killer Sudoku', label: 'Killer', level: 'Ultimate', markings: 81 },
] as const;

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const home = (page: Page) => page.getByRole('heading', { name: 'Ultimate Sudoku', exact: true });
const cells = (page: Page) => page.getByRole('button', { name: /^Cell row / });

test.use({
  storageState: { cookies: [], origins: [] },
  serviceWorkers: 'block',
  contextOptions: { reducedMotion: 'reduce' },
});
test.setTimeout(120_000);

test.beforeEach(async ({ page, baseURL }) => {
  const site = new URL(baseURL!);
  const local = ['localhost', '127.0.0.1'].includes(site.hostname);
  if (!local && site.origin !== 'https://stage.sudoku.cynnix.com')
    throw new Error('Use staging or localhost');

  // Guest-only play. Allow static assets and puzzles, including the local runner's
  // separate Daily fixture server. Never send scores, telemetry or account requests.
  await page.context().route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const fixture = local && url.hostname === '127.0.0.1' && url.pathname.startsWith('/daily/');
    return request.method() === 'GET' && (url.origin === site.origin || fixture)
      ? route.continue()
      : route.abort();
  });
  // Staging shows first-run help. The local test build suppresses these cards.
  await page.addLocatorHandler(
    page.getByRole('button', { name: /^Dismiss (tip:|.+ rules$)/ }),
    (tip) => tip.click(),
    { noWaitAfter: true },
  );
  await page.goto('/');
  const skip = button(page, 'Skip intro');
  await expect(skip.or(home(page))).toBeVisible();
  if (await skip.isVisible()) await skip.click();
  await expect(home(page)).toBeVisible();
});

async function choose(page: Page, name: string, level: string) {
  const setup = button(page, 'New Game');
  await expect(page.getByTestId('free-play-summary')).toBeVisible();
  await setup.click();
  await button(page, 'Change puzzle type').click();
  await button(page, 'Choose ' + name).click();
  await page.getByRole('button', { name: new RegExp('^' + level + ', level \\d of 6$') }).click();
  await button(page, 'Start puzzle').click();
}

async function leave(page: Page) {
  await button(page, 'Pause game').click();
  await button(page, 'Save and go Home').click();
  await expect(home(page)).toBeVisible();
}

// Compare all 81 cells, including clues, notes, cage sizes/totals and other
// rule markings. Focus and temporary error highlights do not survive a reload.
async function board(page: Page) {
  await expect(cells(page)).toHaveCount(81);
  return cells(page).evaluateAll((items) =>
    items.map((item) => item.getAttribute('aria-label')!.replace(/, (selected|conflict)/g, '')),
  );
}

async function makeMove(page: Page, note = false) {
  if (note) await button(page, 'Notes off').click();
  await page
    .getByRole('button', { name: /^Cell row .+, empty/ })
    .first()
    .click();
  await page
    .getByRole('button', { name: /^Digit [1-9]/, disabled: false })
    .first()
    .click();
  const changed = note ? /, notes \d/ : /, entered/;
  await expect(page.getByRole('button', { name: changed }).first()).toBeVisible();
  if (note) await button(page, 'Notes on').click();
  return board(page);
}

async function archive(page: Page) {
  await button(page, 'Archive').click();
  await expect(page.getByRole('button', { name: /^(Play|Resume) today’s puzzle$/ })).toBeVisible();
  // Select yesterday, including across month boundaries. Future days and today
  // carry suffixes, so only past dates match the plain day label ("December 14").
  if (await page.getByRole('button', { name: /^[A-Za-z]+ 1, today/ }).isVisible()) await button(page, 'Previous month').click();
  await page
    .getByRole('button', { name: /^[A-Za-z]+ \d+(, in progress)?$/ })
    .last()
    .click();
  await page.getByRole('button', { name: /^(Play|Resume) [A-Za-z]+ \d+$/ }).click();
}

test('all five Free Play boards and two Daily dates survive switching and reloading', async ({
  page,
}) => {
  const saved = new Map<string, string[]>();
  for (const { name, label, level, markings } of variants) {
    await test.step('Save ' + label, async () => {
      await choose(page, name, level);
      const game = await makeMove(page);
      expect(
        game.filter((cell) => /diagonal|shaded box|digits only|in a cage/.test(cell)),
      ).toHaveLength(markings);
      saved.set(label, game);
      await leave(page);
      await expect(page.getByTestId('free-play-summary')).toContainText('1 of ');
    });
  }

  // Only add pencil marks to Daily puzzles. Even the local one-blank fixture
  // must remain incomplete, and both dates must be independently resumable.
  await page.getByRole('button', { name: /^Daily Challenge, / }).click();
  const today = await makeMove(page, true);
  await leave(page);
  await archive(page);
  const previous = await makeMove(page, true);
  await leave(page);
  await page.reload();
  await expect(page.getByRole('button', { name: /^Resume Daily, / })).toBeVisible();

  // The latest Free Play game uses the large Continue card. Each of the
  // other four is available under Saved games.
  for (const { label, level } of [...variants].reverse()) {
    await test.step('Resume ' + label, async () => {
      const action = label === 'Killer' ? 'Continue' : 'Continue ' + label + ' · ' + level;
      if (label !== 'Killer') await button(page, 'Saved games').click();
      await button(page, action).click();
      expect(await board(page)).toEqual(saved.get(label));
      await leave(page);
    });
  }
  await page.getByRole('button', { name: /^Resume Daily, / }).click();
  expect(await board(page)).toEqual(today);
  await leave(page);
  await archive(page);
  expect(await board(page)).toEqual(previous);
});

test('replacing a parked game requires confirmation and keeps other variants', async ({ page }) => {
  await choose(page, 'Classic Sudoku', 'Novice');
  const classic = await makeMove(page);
  await leave(page);
  await choose(page, 'Killer Sudoku', 'Ultimate');
  const killer = await makeMove(page);
  await leave(page);

  await choose(page, 'Classic Sudoku', 'Skilled');
  await expect(page.getByText('Replace your Classic game?', { exact: true })).toBeVisible();
  await button(page, 'Keep saved game').click();
  await button(page, 'Close').click();
  await expect(home(page)).toBeVisible();
  await button(page, 'Saved games').click();
  await button(page, 'Continue Classic · Novice').click();
  expect(await board(page)).toEqual(classic);
  await leave(page);

  await choose(page, 'Classic Sudoku', 'Skilled');
  await button(page, 'Replace and start').click();
  const replacement = await board(page);
  expect(replacement).not.toEqual(classic);
  expect(replacement.some((cell) => cell.includes(', entered'))).toBe(false);
  await leave(page);
  await page.reload();
  await expect(page.getByTestId('free-play-summary')).toContainText('Skilled');
  await button(page, 'Saved games').click();
  await button(page, 'Continue Killer · Ultimate').click();
  expect(await board(page)).toEqual(killer);
  await leave(page);
  await button(page, 'Saved games').click();
  await button(page, 'Continue Classic · Skilled').click();
  expect(await board(page)).toEqual(replacement);
});

test('Restart clears entries and notes but keeps the original Killer clues and cages', async ({
  page,
}) => {
  await choose(page, 'Killer Sudoku', 'Novice');
  const original = await board(page);
  expect(original.some((cell) => cell.includes(', given'))).toBe(true);
  expect(original.every((cell) => cell.includes('in a cage'))).toBe(true);
  await makeMove(page);
  await makeMove(page, true);
  await expect(button(page, 'Undo')).toBeEnabled();

  await button(page, 'Pause game').click();
  await button(page, 'Restart puzzle').click();
  await expect(page.getByText('Restart this puzzle?', { exact: true })).toBeVisible();
  await button(page, 'Restart puzzle').click();
  await expect(button(page, 'Pause game')).toBeVisible();
  expect(await board(page)).toEqual(original);
  await expect(button(page, 'Undo')).toBeDisabled();

  await leave(page);
  await page.reload();
  await button(page, 'Continue').click();
  expect(await board(page)).toEqual(original);
});

test('the first hint explains the move without obscuring the grid or filling a square', async ({
  page,
}) => {
  await choose(page, 'Classic Sudoku', 'Novice');
  const original = await board(page);
  await button(page, 'Hint').click();
  const prompt = page.getByTestId('play-message');
  await expect(prompt).toContainText('?');
  for (const size of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 768, height: 1024 },
    { width: 844, height: 390 },
    { width: 1366, height: 768 },
  ]) {
    await page.setViewportSize(size);
    await expect(async () => {
      const bottom = (await cells(page).last().boundingBox())!;
      const explanation = (await prompt.boundingBox())!;
      const keys = (await page.getByTestId('digit-pad').boundingBox())!;
      if (size.width > size.height) {
        expect(explanation.x).toBeGreaterThanOrEqual(bottom.x + bottom.width);
      } else {
        expect(explanation.y).toBeGreaterThanOrEqual(bottom.y + bottom.height - 1);
      }
      expect(explanation.y + explanation.height).toBeLessThanOrEqual(keys.y);
      expect(keys.y + keys.height).toBeLessThanOrEqual(size.height);
      expect(keys.x + keys.width).toBeLessThanOrEqual(size.width);
      expect(bottom.y + bottom.height).toBeLessThanOrEqual(size.height);
    }).toPass({ timeout: 3000 });
  }
  const grid = page.getByTestId('puzzle-board');
  const position = await grid.boundingBox();
  await button(page, 'Show why').click();
  await expect(prompt).toContainText(/Full house|Naked single|Hidden single/);
  await button(page, 'Previous step').click();
  expect(await grid.boundingBox()).toEqual(position);
  expect(await board(page)).toEqual(original);
  await page.getByRole('button', { name: /^Digit [1-9]/, disabled: false }).first().click();
  await expect(prompt).toHaveCount(0);
  await expect(page.getByRole('button', { name: /, entered/ })).toHaveCount(1);
  await button(page, 'Pause game').click();
  await expect(page.getByLabel('Hints used: 1')).toBeVisible();
  await button(page, 'Resume').first().click();
  await leave(page);
  await page.getByRole('button', { name: /^Daily Challenge, / }).click();
  await expect(button(page, 'Hint +30s')).toBeVisible();
});

test('keyboard input works from Why, and Erase and Undo work for entries and pencil marks', async ({ page }) => {
  await choose(page, 'Classic Sudoku', 'Novice');
  const original = await board(page);
  await expect(button(page, 'Erase')).toBeDisabled();
  await button(page, 'Hint').click();
  await button(page, 'Show why').click();
  await page.keyboard.press('1');
  await expect(page.getByRole('button', { name: /, entered/ })).toHaveCount(1);
  await button(page, 'Erase').click();
  expect(await board(page)).toEqual(original);
  await button(page, 'Notes off').click();
  await expect(button(page, 'Notes on')).toBeFocused();
  await page.keyboard.press('2');
  await page.keyboard.press('5');
  const notes = await board(page);
  expect(notes.join(' ')).toMatch(/notes 2.*5/);
  await button(page, 'Erase').click();
  expect(await board(page)).toEqual(original);
  await button(page, 'Undo').click();
  expect(await board(page)).toEqual(notes);
});

test('keypad preferences persist and Escalate never primes Reveal for another square', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await choose(page, 'Classic Sudoku', 'Novice');
  const pad = page.getByTestId('digit-pad');
  await expect(pad).toBeVisible();
  expect((await pad.boundingBox())!.height).toBeGreaterThan(140);
  await button(page, 'Pause game').click();
  await button(page, 'Gameplay assists').click();
  for (const name of ['Single-row keypad', 'Show remaining counts']) {
    const setting = page.getByRole('switch', { name });
    await setting.click();
    await expect(setting).toBeChecked();
  }
  await button(page, 'Select hint mode').click();
  await page.getByRole('radio', { name: 'Hint mode: Escalate' }).click();
  await button(page, 'Resume').first().click();
  await button(page, 'Hint').click();
  await button(page, 'Assist').click();
  await expect(button(page, 'Reveal')).toBeVisible();
  await page.getByRole('button', { name: /, given/ }).first().click();
  await expect(button(page, 'Hint')).toBeVisible();
  await expect(page.getByText(/Possible digits/)).toHaveCount(0);
  await leave(page);
  await page.reload();
  await button(page, 'Continue').click();
  await expect(pad).toBeVisible();
  expect((await pad.boundingBox())!.height).toBeLessThan(65);
  await expect(page.getByRole('button', { name: /^Digit 1,/ })).toHaveText(/^1[0-9]$/);
});

test('a full device offers retry and an explicit exit instead of stranding the player', async ({
  page,
}) => {
  await choose(page, 'Classic Sudoku', 'Novice');
  const game = await makeMove(page);
  await button(page, 'Pause game').click();
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'cynnix.save.sudoku.main')
        throw new DOMException('Storage full', 'QuotaExceededError');
      return write.call(this, key, value);
    };
    window.addEventListener(
      'storage-restored',
      () => {
        Storage.prototype.setItem = write;
      },
      { once: true },
    );
  });
  await button(page, 'Save and go Home').click();
  await expect(button(page, 'Exit without saving')).toBeVisible();
  await button(page, 'Retry save').focus();
  await page.keyboard.press('Tab');
  await expect(button(page, 'Stay in game')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(button(page, 'Exit without saving')).toBeFocused();
  await button(page, 'Stay in game').click();
  await button(page, 'Save and go Home').click();
  await expect(button(page, 'Retry save')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('storage-restored')));
  await button(page, 'Retry save').click();
  await expect(home(page)).toBeVisible();
  await button(page, 'Continue').click();
  expect(await board(page)).toEqual(game);
});

test('practice from a paused Killer starts with cages and preserves the game', async ({ page }) => {
  await choose(page, 'Killer Sudoku', 'Novice');
  const original = await makeMove(page, true);
  await button(page, 'Pause game').click();
  await button(page, 'Practice techniques').click();
  const lesson = page.getByRole('dialog').filter({ hasText: 'Step 1 of 3' });
  await expect(lesson.getByText('Finish a cage')).toBeVisible();
  await page.keyboard.press('4');
  await expect(lesson.getByText('3 + 4 makes 7. The cage needs 10.')).toBeVisible();
  await page.keyboard.press('7');
  await expect(lesson.getByText(/10 minus 3 leaves 7/)).toBeVisible();
  await lesson.getByRole('button', { name: 'Back to game', exact: true }).click();
  await expect(button(page, 'Save and go Home')).toBeVisible();
  await expect(page.getByLabel('Hints used: 0')).toBeVisible();
  await button(page, 'Resume').first().click();
  expect(await board(page)).toEqual(original);
});

test('a shared archive link opens its date and leaves a parked puzzle alone', async ({ page }) => {
  await choose(page, 'Classic Sudoku', 'Novice');
  const original = await makeMove(page);
  await leave(page);
  await page.goto('/?daily=2026-07-06');
  await expect(button(page, 'Play July 6')).toBeVisible();
  await button(page, 'View rankings').click();
  await expect(page.getByRole('heading', { name: 'July 6, 2026', exact: true })).toBeVisible();
  await button(page, 'Open calendar').click();
  await expect(button(page, 'Play July 6')).toBeVisible();
  await button(page, 'Back to Home').click();
  await button(page, 'Continue').click();
  expect(await board(page)).toEqual(original);
});

// Read the exact puzzle installed by the game. The test server and the public
// web export deliberately supply different boards on the same day.
async function cachedSolution(page: Page, dateKey: string): Promise<string> {
  const value = await page.evaluate((day) =>
    JSON.parse(localStorage.getItem('cynnix.save.sudoku.daily:' + day)!).data.solution.join(''), dateKey);
  expect(value).toHaveLength(81);
  return value;
}

async function solveLocalPuzzle(page: Page, solution: string) {
  const initial = await board(page);
  for (const [index, label] of initial.entries()) {
    if (!label.includes(', empty')) continue;
    const [, row, col] = label.match(/row (\d), column (\d)/)!;
    const digit = solution[(Number(row) - 1) * 9 + Number(col) - 1];
    await cells(page).nth(index).click();
    await page.keyboard.press(digit!);
  }
  await expect(page.getByRole('dialog', { name: 'Puzzle complete' })).toBeVisible();
}

test('Number Lock is one tap away and repeats a digit without shifting the keypad', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await choose(page, 'Classic Sudoku', 'Novice');
  await expect(page.getByLabel('Mistakes: 0', { exact: true })).toBeVisible();
  const solution = () => page.evaluate(() => JSON.parse(localStorage.getItem('cynnix.save.sudoku.main') || 'null')?.data?.serializedSolution ?? '');
  await expect.poll(solution).toHaveLength(81);
  const answers = await solution();
  const blanks = (await board(page)).filter(label => label.includes(', empty')).map(label => {
    const [, row, column] = label.match(/row (\d), column (\d)/)!;
    return { position: label.split(', empty')[0]!, digit: answers[9 * (Number(row) - 1) + Number(column) - 1]! };
  });
  const first = blanks.find(a => blanks.some(b => a !== b && a.digit === b.digit))!;
  const pair = blanks.filter(cell => cell.digit === first.digit).slice(0, 2);
  expect(pair).toHaveLength(2);
  const pad = page.getByTestId('digit-pad');
  const initial = await pad.boundingBox();
  await button(page, 'Lock mode off').click();
  const key = pad.getByRole('button', { name: new RegExp('^Digit ' + first.digit + '(,|$)') });
  await key.click();
  await expect(page.getByTestId('play-readout')).toContainText('Lock mode: placing ' + first.digit);
  for (const { position, digit } of pair) {
    const target = page.getByRole('button', { name: new RegExp('^' + position + ',') });
    await target.click();
    await expect(target).toHaveAccessibleName(new RegExp('contains ' + digit + ', entered'));
  }
  await expect(page.getByLabel('Mistakes: 0', { exact: true })).toBeVisible();
  await button(page, 'Undo').click();
  // The newly blank square disables Erase. Retap the first entry to enable
  // all six controls without changing it or discarding the pending redo.
  await page.getByRole('button', { name: new RegExp('^' + first.position + ', contains ' + first.digit) }).click();
  await expect(button(page, 'Erase')).toBeEnabled();
  await expect(button(page, 'Redo')).toBeEnabled();
  for (const size of [{ width: 320, height: 568 }, { width: 568, height: 320 }]) {
    await page.setViewportSize(size);
    await expect(async () => {
      const tools = await page.getByTestId('play-tools').getByRole('button').evaluateAll(items =>
        items.map(item => {
          const box = item.getBoundingClientRect();
          return box.width >= 44 && box.height >= 44 && box.left >= 0 && box.right <= innerWidth &&
            box.bottom <= innerHeight && item.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        }));
      expect(tools).toEqual(Array(6).fill(true));
    }).toPass({ timeout: 5000 });
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await button(page, 'Redo').click();
  await expect.poll(() => pad.boundingBox()).toEqual(initial);
  await leave(page);
  await page.reload();
  await button(page, 'Continue').click();
  await button(page, 'Lock mode on').click();
  await expect(button(page, 'Lock mode off')).toBeVisible();
  await expect(page.getByTestId('play-readout')).not.toContainText('Lock mode');
});

test('guest solve survives a failed save and a retry restores the result without double counting', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await choose(page, 'Classic Sudoku', 'Novice');
  const solution = () => page.evaluate(() => JSON.parse(localStorage.getItem('cynnix.save.sudoku.main') || 'null')?.data?.serializedSolution ?? '');
  await expect.poll(solution).toHaveLength(81);
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'cynnix.save.sudoku.stats' || key.startsWith('cynnix.save.sudoku.personal_bests_v1:')) {
        throw new DOMException('Out of space', 'QuotaExceededError');
      }
      return original.call(this, key, value);
    };
    window.addEventListener('restore-storage', () => { Storage.prototype.setItem = original; }, { once: true });
  });
  await solveLocalPuzzle(page, await solution());
  const warning = page.getByTestId('record-save-warning');
  await expect(warning).toContainText('Stats and best time unsaved');
  await expect(page.getByText('First recorded time')).toHaveCount(0);
  const canLeave = () => page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  expect(await canLeave()).toBe(false);
  await page.evaluate(() => window.dispatchEvent(new Event('restore-storage')));
  await page.getByTestId('retry-record-save').click();
  await expect(warning).toHaveCount(0);
  await expect(page.getByText('First recorded time')).toBeVisible();
  expect(await canLeave()).toBe(true);
  await button(page, 'Home').click();
  await expect(home(page)).toBeVisible();
  await page.reload();
  await button(page, 'Progress').click();
  await expect(page.getByText('puzzle solved', { exact: true })).toBeVisible();
  await button(page, 'By difficulty').click();
  await expect(page.getByText('1 of 1 solved · 100%')).toBeVisible();
  await expect(page.getByText('Classic · Novice', { exact: true })).toBeVisible();
});

test('the first new timed solve sets a record and survives reload', async ({ page }) => {
  await choose(page, 'Classic Sudoku', 'Novice');
  const solution = () => page.evaluate(() => JSON.parse(localStorage.getItem('cynnix.save.sudoku.main') || 'null')?.data?.serializedSolution ?? '');
  await expect.poll(solution).toHaveLength(81);
  await solveLocalPuzzle(page, await solution());
  await expect(page.getByText('First recorded time')).toBeVisible();
  await button(page, 'Home').click();
  await expect(home(page)).toBeVisible();
  await page.reload();
  await button(page, 'Progress').click();
  await expect(page.getByText('Classic · Novice', { exact: true })).toBeVisible();
});

test('a guest Daily shows the time cost, queues once, and keeps the first result on replay', async ({ page }) => {
  const today = new Date().toISOString().slice(0, 10);
  await page.getByRole('button', { name: /^Daily Challenge, / }).click();
  await expect(cells(page)).toHaveCount(81);
  const solution = await cachedSolution(page, today);
  await button(page, 'Hint +30s').click();
  await expect(button(page, 'Show why')).toBeVisible();
  await solveLocalPuzzle(page, solution);
  await expect(page.getByTestId('result-status')).toContainText('Saved on this device');
  await expect(page.getByTestId('result-status')).toContainText('Sign in before your next Daily');
  await expect(page.getByText(/\+30s hints/)).toBeVisible();
  await expect(page.getByText('First recorded time')).toBeVisible();
  const result = () => page.evaluate(() => localStorage.getItem('cynnix.save.sudoku.daily:completion_index_v1'));
  const first = await result();
  expect(first).toContain(today);
  const queue = () => page.evaluate(() => localStorage.getItem('cynnix.save.sudoku.pending_daily_submissions'));
  const queued = await queue();
  expect(queued).toContain(today);
  await button(page, 'Replay').click();
  await solveLocalPuzzle(page, solution);
  await expect(page.getByText('Replay · Your first result stands')).toBeVisible();
  await expect(page.getByText(/First recorded time|New personal best/)).toHaveCount(0);
  expect(await result()).toEqual(first);
  expect(await queue()).toEqual(queued);
  await button(page, 'View rankings').click();
  await expect(button(page, 'Open calendar')).toBeVisible();
});

test('an archive finish is practice and never enters the score queue', async ({ page }) => {
  // Three days back: outside the ranked window, and still served by the local Daily server (which
  // only keeps the last 30 days, so a fixed date here stops working a month after it was written).
  const day = new Date(Date.now() - 3 * 86400000);
  const key = day.toISOString().slice(0, 10);
  const label = day.toLocaleString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
  await page.goto('/?daily=' + key);
  await button(page, 'Play ' + label).click();
  await expect(cells(page)).toHaveCount(81);
  const solution = await cachedSolution(page, key);
  await solveLocalPuzzle(page, solution);
  await expect(page.getByText('Archive practice · No rank or streak change')).toBeVisible();
  await expect(page.getByText(/First recorded time|New personal best/)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('cynnix.save.sudoku.pending_daily_submissions'))).toBeNull();
  await button(page, 'View rankings').click();
  await expect(page.getByRole('heading', { name: label + ', ' + day.getUTCFullYear(), exact: true })).toBeVisible();
  await button(page, 'Open calendar').click();
  await expect(page.getByText(/First solve/)).toBeVisible();
});

test('Settings on a small phone shows one group at a time and persists actual choices', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await button(page, 'Settings').click();
  await button(page, 'Gameplay').click();
  await button(page, 'Select hint mode').click();
  await page.getByRole('radio', { name: 'Hint mode: Escalate' }).click();
  await expect(button(page, 'Select hint mode')).toBeFocused();
  const zen = page.getByRole('switch', { name: 'Zen mode' });
  await zen.focus();
  await page.keyboard.press('Space');
  await expect(zen).toBeChecked();
  await expect(page.getByRole('slider', { name: 'Lives limit' })).toBeDisabled();
  await button(page, 'Theme and keypad').click();
  await expect(zen).toHaveCount(0);
  const counts = page.getByRole('switch', { name: 'Show remaining counts' });
  const initial = await counts.isChecked();
  await counts.click();
  await button(page, 'Back to Home').click();
  await page.reload();
  await button(page, 'Settings').click();
  await button(page, 'Theme and keypad').click();
  await expect(counts).toBeChecked({ checked: !initial });
  await button(page, 'Gameplay').click();
  await expect(zen).toBeChecked();
  await expect(button(page, 'Select hint mode')).toContainText('Escalate');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('Zen completion has no clock or timed record and New game reopens the saved setup', async ({ page }) => {
  await button(page, 'New Game').click();
  await page.getByRole('switch', { name: 'Zen mode' }).click();
  await button(page, 'Start puzzle').click();
  await expect(page.getByText('Zen · Novice')).toBeVisible();
  const solution = () => page.evaluate(() => JSON.parse(localStorage.getItem('cynnix.save.sudoku.main') || 'null')?.data?.serializedSolution ?? '');
  await expect.poll(solution).toHaveLength(81);
  await solveLocalPuzzle(page, await solution());
  await expect(page.getByLabel(/^Time: /)).toHaveCount(0);
  await expect(page.getByText(/First recorded time|New personal best/)).toHaveCount(0);
  await button(page, 'New game').click();
  await expect(button(page, 'Novice, level 1 of 6')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('switch', { name: 'Zen mode' })).toBeChecked();
  await button(page, 'Start puzzle').click();
  await expect(cells(page)).toHaveCount(81);
  await expect(page.getByText('Zen · Novice')).toBeVisible();
});

test('losing the last life offers a fresh attempt with the same clues and no prior mistakes', async ({ page }) => {
  await button(page, 'Settings').click();
  await button(page, 'Gameplay').click();
  const lives = page.getByRole('slider', { name: 'Lives limit' });
  await lives.press('Home');
  await lives.press('ArrowRight');
  await expect(lives).toHaveValue('1');
  await button(page, 'Back to Home').click();
  await choose(page, 'Classic Sudoku', 'Novice');
  const initial = await board(page);
  const empty = initial.findIndex(c => c.includes(', empty'));
  const solution = () => page.evaluate(() => JSON.parse(localStorage.getItem('cynnix.save.sudoku.main') || 'null')?.data?.serializedSolution ?? '');
  await expect.poll(solution).toHaveLength(81);
  await cells(page).nth(empty).click();
  await page.keyboard.press(String(Number((await solution())[empty]) % 9 + 1));
  const over = page.getByRole('dialog', { name: 'Game over' });
  await expect(over).toBeVisible();
  await expect(over.getByText('1 mistake. No hints.', { exact: true })).toBeVisible();
  await button(page, 'Try Again').click();
  expect(await board(page)).toEqual(initial);
  await button(page, 'Pause game').click();
  await expect(page.getByText(/0 mistakes/)).toBeVisible();
});

test('a scene choice survives reload, never displaces the pinned scene and supports a daily rotation', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    const slot = 'progress_v2';
    const solves = Object.fromEntries(Array.from({ length: 5 }, (_, i) =>
      ['free:sample' + i, { variant: 'classic', level: 'novice', at: Date.now() - 5000 + i }]));
    localStorage.setItem('cynnix.save.sudoku.' + slot, JSON.stringify({
      gameKey: 'sudoku', slot, updatedAtMs: Date.now(), data: { v: 2, solves, guestBaseline: true },
    }));
  });
  await page.reload();
  await button(page, 'Settings').click();
  await button(page, 'Home scenes').click();
  await expect(page.getByText(/1 choice left/)).toBeVisible();
  // Locked scenes stay in view to choose from, but after the player's own and dimmed, and an
  // exclusive one says how it is earned (decision D11).
  const heading = (name: string) => page.getByRole('heading', { name, exact: true });
  const top = async (name: string, role: 'heading' | 'button') =>
    (await (role === 'heading' ? heading(name) : button(page, name)).boundingBox())!.y;
  const dimmed = (name: string) => button(page, name).evaluate((card) =>
    [...card.querySelectorAll('*')].some((node) => getComputedStyle(node).opacity === '0.45'));
  for (const name of ['Your scenes', 'Unlock with a choice', 'Exclusive rewards']) await expect(heading(name)).toBeVisible();
  await expect(page.getByText('Win 12 Weekly Challenges', { exact: true })).toBeVisible();
  expect(await dimmed('Cedar Mist')).toBe(true);
  expect(await dimmed('First Light')).toBe(false);
  expect(await top('Cedar Mist', 'button')).toBeGreaterThan(await top('Unlock with a choice', 'heading'));
  await button(page, 'Northern Lights').click();
  await expect(page.getByText('Win 12 Weekly Challenges.')).toBeVisible();
  await expect(button(page, 'Use one choice')).toHaveCount(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await button(page, 'Cedar Mist').click();
  await button(page, 'Use one choice').click();
  await expect(page.getByText('First Light · Pinned')).toBeVisible();
  await expect(button(page, 'Set up daily rotation')).toBeVisible();
  // The chosen scene joins the player's own, at full brightness.
  expect(await dimmed('Cedar Mist')).toBe(false);
  expect(await top('Cedar Mist', 'button')).toBeGreaterThan(await top('Your scenes', 'heading'));
  expect(await top('Cedar Mist', 'button')).toBeLessThan(await top('Unlock with a choice', 'heading'));
  await button(page, 'Cedar Mist').click();
  await button(page, 'Pin to Home').click();
  await expect(page.getByText('Cedar Mist · Pinned')).toBeVisible();
  await button(page, 'Set up daily rotation').click();
  await button(page, 'Rotate 2 scenes').click();
  await expect(button(page, 'Stop rotation')).toBeVisible();
  await page.reload();
  await button(page, 'Settings').click();
  await button(page, 'Home scenes').click();
  await button(page, 'Stop rotation').click();
  await expect(page.getByText('Cedar Mist · Pinned')).toBeVisible();
  await button(page, 'Winter Pines').click();
  await expect(button(page, 'Use one choice')).toHaveCount(0);
  await expect(page.getByText(/Earn a scene choice/)).toBeVisible();
});

test('blocked storage cannot bypass replacement consent or lose the original board', async ({ page }) => {
  await choose(page, 'Classic Sudoku', 'Novice');
  const saved = await makeMove(page, true);
  await leave(page);
  await button(page, 'New Game').click();
  await button(page, 'Skilled, level 2 of 6').click();
  await page.evaluate(() => {
    const read = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (key === 'cynnix.save.sudoku.main') throw new DOMException('Read blocked', 'SecurityError');
      return read.call(this, key);
    };
    window.addEventListener('reads-restored', () => { Storage.prototype.getItem = read; }, { once: true });
  });
  await button(page, 'Start puzzle').click();
  await expect(page.getByRole('alert').filter({ hasText: /Cannot read saved puzzles/ })).toBeVisible();
  await expect(cells(page)).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('reads-restored')));
  await button(page, 'Start puzzle').click();
  await expect(page.getByText('Replace your Classic game?', { exact: true })).toBeVisible();
  await button(page, 'Keep saved game').click();
  await button(page, 'Close').click();
  await button(page, 'Continue').click();
  expect(await board(page)).toEqual(saved);
});

test('a shared Daily link reopens the selected date without starting a game', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (value: string) => { document.body.dataset.copied = value; } },
    });
  });
  await button(page, 'Archive').click();
  await expect(button(page, 'Play today’s puzzle')).toBeVisible();
  if (await page.getByRole('button', { name: /^[A-Za-z]+ 1, today/ }).isVisible()) await button(page, 'Previous month').click();
  await page.getByRole('button', { name: /^[A-Za-z]+ \d+$/ }).last().click();
  const action = page.getByRole('button', { name: /^Play [A-Za-z]+ \d+$/ });
  await expect(action).toBeVisible();
  const original = await action.innerText();
  await button(page, 'Share puzzle').click();
  await expect(button(page, 'Link copied')).toBeVisible();
  const link = await page.locator('body').getAttribute('data-copied');
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  expect(link).toBe('https://sudoku.cynnix.com/?daily=' + yesterday);
  await page.goto('/' + new URL(link!).search);
  await expect(action).toHaveText(original);
  await expect(cells(page)).toHaveCount(0);
});
