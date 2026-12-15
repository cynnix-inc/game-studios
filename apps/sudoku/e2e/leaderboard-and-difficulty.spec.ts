import { expect, test } from '@playwright/test';
import { prepareForVisualSnapshot } from './visual/visualHarness';

test('Daily rankings emphasize the selected time even when Free Play Zen is on', async ({ page }) => {
  await prepareForVisualSnapshot(page, 'mobile', { ultimateState: { screen: 'leaderboard' } });
  await page.addInitScript(() => {
    localStorage.setItem(
      'cynnix.save.sudoku.settings',
      JSON.stringify({
        gameKey: 'sudoku',
        slot: 'settings',
        updatedAtMs: 0,
        data: {
          schemaVersion: 1,
          kind: 'sudoku_settings',
          updatedAtMs: 0,
          updatedByDeviceId: 'e2e',
          toggles: { zenMode: true },
        },
      }),
    );
  });
  await page.goto('/');
  // The 42-second solve incurred two mistakes. A clean 48-second solve beats it by score.
  // Rows carry values only (the column names are written once above the list); the figure the
  // list is sorted by is the bolder one.
  const weight = (row: ReturnType<typeof page.getByRole>, value: string) =>
    row.getByText(value, { exact: true }).evaluate((node) => Number(getComputedStyle(node).fontWeight));
  const leader = page.getByRole('button', { name: /^Rank 1, ElitePlayer, raw time \d\d:\d\d, score \d\d:\d\d/ });
  await expect(leader).toBeVisible();
  const quick = page.getByRole('button', { name: /^Rank 3, ProGamer2024, raw time 00:42, score 01:42/ });
  expect(await weight(quick, '01:42')).toBeGreaterThan(await weight(quick, '00:42'));
  await quick.click();
  await expect(page.getByText('2 mistakes · 0 hints · Penalty +01:00')).toBeVisible();
  await page.getByRole('tab', { name: 'Raw time ranking' }).click();
  const fastest = page.getByRole('button', { name: /^Rank 1, ProGamer2024, raw time 00:42, score 01:42/ });
  await expect(fastest).toBeVisible();
  expect(await weight(fastest, '00:42')).toBeGreaterThan(await weight(fastest, '01:42'));
});

test('a completed archive day opens its own rankings and keeps its first result', async ({ page }) => {
  await prepareForVisualSnapshot(page, 'mobile', { ultimateState: { screen: 'dailyChallenges' } });
  await page.addInitScript(() => {
    const slot = 'daily:completion_index_v1';
    const finish = {
      completedAtMs: Date.parse('2026-07-31T15:00:00Z'),
      rawTimeMs: 91_000,
      scoreMs: 121_000,
      mistakesCount: 1,
      hintsUsedCount: 0,
    };
    localStorage.setItem('cynnix.save.sudoku.' + slot, JSON.stringify({
      gameKey: 'sudoku', slot, updatedAtMs: 0, data: { v: 1, byDateKey: { '2026-07-31': finish } },
    }));
    localStorage.setItem('cynnix.save.sudoku.main', JSON.stringify({
      gameKey: 'sudoku', slot: 'main', updatedAtMs: 0,
      data: {
        v: 1, mode: 'daily', dailyDateKey: '2026-07-30', runStatus: 'paused',
        serializedPuzzle: '123' + '.'.repeat(78),
        givensMask: Array.from({ length: 81 }, (_, index) => index < 2),
        mistakes: 0, hintsUsedCount: 0, hintBreakdown: {},
        runTimer: { startedAtMs: Date.now(), totalPausedMs: 0, pausedAtMs: Date.now() },
      },
    }));
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByRole('button', { name: 'July 31, solved' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('First solve · 1 mistake · 0 hints')).toBeVisible();
  await expect(page.getByLabel('Raw time 01:31')).toBeVisible();
  await expect(page.getByLabel('Penalty +00:30')).toBeVisible();
  await expect(page.getByLabel('Score 02:01')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play July 31 again' })).toBeVisible();
  await page.getByRole('button', { name: 'View rankings' }).click();
  await expect(page.getByRole('heading', { name: 'July 31, 2026' })).toBeVisible();
  await page.getByRole('button', { name: 'Previous day' }).click();
  await page.getByRole('button', { name: 'Open calendar' }).click();
  await expect(page.getByRole('button', { name: 'Resume July 30' })).toBeVisible();
  await expect(page.getByText('In progress · 1 of 79 filled')).toBeVisible();
  await expect(page.getByLabel('Score 02:01')).toHaveCount(0);
  await expect(page.getByText('Practice only · No rank or streak change')).toBeVisible();
  await page.getByRole('button', { name: 'Jump back to today' }).click();
  await expect(page.getByRole('button', { name: 'Play today' })).toBeVisible();
});

test('each playable puzzle gets one labelled row and its rule', async ({ page }) => {
  await prepareForVisualSnapshot(page, 'mobile', { ultimateState: { screen: 'variantSelect' } });
  await page.goto('/');
  await page.getByRole('button', { name: 'Change puzzle type' }).click();
  await expect(page.getByRole('button', { name: /^Choose / })).toHaveCount(5);
  for (const [name, rule] of [
    ['Classic Sudoku', /row, column and box/],
    ['Sudoku X', /both long diagonals/i],
    ['Killer Sudoku', /add up to its total.*No repeats in a cage/],
    ['Even/Odd Sudoku', /circled cells are even.*other cells are odd/i],
    ['Windoku', /four shaded boxes/i],
  ] as const) {
    const choice = page.getByRole('button', { name: `Choose ${name}`, exact: true });
    await expect(choice).toHaveAccessibleDescription(rule);
    await expect(choice).toBeInViewport({ ratio: 1 });
  }
  await page.getByRole('button', { name: 'Choose Sudoku X' }).press('Enter');
  await expect(page.getByText('Sudoku X', { exact: true })).toBeVisible();
  await expect(page.getByText('Select Difficulty')).toBeVisible();
});

test('Classic explains its ratings without fixed clue counts and waits for Start puzzle', async ({ page }) => {
  await prepareForVisualSnapshot(page, 'mobile', { ultimateState: { screen: 'difficulty', selectedVariant: 'classic' } });
  await page.goto('/');
  await expect(page.getByText(/\d+ clues$/)).toHaveCount(0);
  const start = page.getByRole('button', { name: 'Start puzzle', exact: true });
  await expect(start).toBeInViewport({ ratio: 1 });
  const novice = page.getByRole('button', { name: 'Novice, level 1 of 6', exact: true });
  await expect(novice).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/just one possible digit/)).toBeVisible();
  const expert = page.getByRole('button', { name: 'Expert, level 4 of 6', exact: true });
  await expert.press('Space');
  await expect(expert).toHaveAttribute('aria-pressed', 'true');
  await expect(novice).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText(/just one possible digit/)).toHaveCount(0);
  await expect(page.getByText(/X-Wing/)).toBeVisible();
  await expect(page.getByLabel('Sudoku grid')).toHaveCount(0);
  await start.press('Enter');
  await expect(page.getByLabel('Sudoku grid')).toBeVisible();
});

test('Zen is one keyboard-operable switch and survives leaving setup', async ({ page }) => {
  await prepareForVisualSnapshot(page, 'mobile', { ultimateState: { screen: 'difficulty', selectedVariant: 'classic' } });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/');
  const zen = page.getByRole('switch', { name: 'Zen mode' });
  await expect(zen).not.toBeChecked();
  await zen.press('Space');
  await expect(zen).toBeChecked();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'New Game', exact: true }).click();
  await expect(zen).toBeChecked();
  await page.getByRole('button', { name: 'Change puzzle type' }).click();
  await page.getByRole('button', { name: 'Choose Killer Sudoku' }).click();
  await expect(zen).toBeChecked();
  await expect(page.getByRole('button', { name: 'Start puzzle' })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

for (const [selectedVariant, novice, ultimate] of [
  ['sudoku-x', '34 clues', '20 clues'],
  ['windoku', '32 clues', '17 clues'],
  ['even-odd', '26 clues', '12 clues'],
  ['killer', '26 starting digits', 'no starting digits'],
] as const) {
  test(`${selectedVariant} shows its own starting counts`, async ({ page }) => {
    await prepareForVisualSnapshot(page, 'mobile', { ultimateState: { screen: 'difficulty', selectedVariant } });
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Novice, level 1 of 6', exact: true })).toContainText(novice);
    await expect(page.getByRole('button', { name: 'Ultimate, level 6 of 6', exact: true })).toContainText(ultimate);
  });
}
