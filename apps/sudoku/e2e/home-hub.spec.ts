import { expect, test } from '@playwright/test';

test('home: renders Make menu and navigates within the new screen state machine', async ({ page }) => {
  await page.goto('/');

  // Title
  await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();

  // Account control (unauthenticated path)
  await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();

  // Today's puzzle and the archive each have one destination.
  await expect(page.getByText('Daily Challenge')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Daily Challenge, / })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Archive' })).toBeVisible();

  // Only one chooser on first launch. No fake save or extra sign-in banner.
  await expect(page.getByText('Choose a level or play today’s puzzle.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Saved games' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'New Game' })).toHaveText('New Game');

  // Named navigation links
  await expect(page.getByRole('button', { name: 'Rankings' })).toHaveText('Rankings');
  await expect(page.getByRole('button', { name: 'Settings' })).toHaveText('Settings');
  await expect(page.getByRole('button', { name: 'Progress' })).toHaveText('Progress');
  await expect(page.getByRole('button', { name: 'Archive' })).toHaveText('Archive');

  // Navigation: Free Play -> difficulty -> game
  await page.getByRole('button', { name: 'New Game' }).click();
  await page.getByRole('button', { name: 'Change puzzle type' }).click();
  await expect(page.getByText('Puzzle type', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Choose Classic Sudoku', exact: true }).click();
  await expect(page.getByText('Select Difficulty')).toBeVisible();
  await page.getByRole('button', { name: 'Skilled, level 2 of 6', exact: true }).click();
  await page.getByRole('button', { name: 'Start puzzle' }).click();
  await expect(page.getByLabel('Sudoku grid')).toBeVisible();

  // Exit back to menu using in-game menu
  await page.getByRole('button', { name: 'Pause game' }).click();
  await page.getByRole('button', { name: 'Save and go Home', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue' })).toHaveText('Continue');
  await expect(page.getByTestId('free-play-summary')).toContainText('Classic');
  await expect(page.getByTestId('free-play-summary')).toContainText('Skilled');
  await expect(page.getByTestId('free-play-summary')).toContainText(/0 of \d+ filled/);
  await expect(page.getByRole('button', { name: 'New Game' })).toHaveText('New Game');
  await expect(page.getByRole('button', { name: 'Saved games' })).toHaveCount(0);

  // Navigation: Daily Challenge -> daily challenges screen (calendar button)
  await page.getByRole('button', { name: 'Archive' }).click();
  const back = page.getByRole('button', { name: 'Back to Home', exact: true });
  await expect(back).toBeVisible();
  // The calendar is the hero now (This Week strip removed); today is pre-selected
  // so the single Play button reads 'Play today' on a fresh profile.
  await expect(page.getByRole('button', { name: 'Play today' })).toBeVisible();

  // Navigation: Back returns Home from each screen, and each link opens the screen it names.
  for (const name of ['Rankings', 'Progress', 'Settings']) {
    await back.click();
    await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  }
});

test('home: a remembered setup starts immediately and still allows choosing another puzzle', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('lastFreePlaySetup', JSON.stringify({ variantId: 'sudoku-x', difficulty: 'novice' }));
  });
  await page.goto('/');
  const summary = page.getByTestId('free-play-summary');
  await expect(summary).toContainText('Sudoku X');
  await expect(summary).toContainText('Novice');
  await expect(summary).not.toContainText('filled');
  await expect(page.getByRole('button', { name: 'Saved games' })).toHaveCount(0);
  await page.getByRole('button', { name: 'New Game' }).click();
  await page.getByRole('button', { name: 'Change puzzle type' }).click();
  await expect(page.getByText('Puzzle type', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back to New Game', exact: true }).click();
  await expect(page.getByText('Select difficulty', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  const quick = page.getByRole('button', { name: 'Play again' });
  await expect(quick).toHaveText('Play again');
  await quick.click();
  await expect(page.getByLabel('Sudoku X grid')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Cell row .*diagonal/ })).toHaveCount(17);
});
