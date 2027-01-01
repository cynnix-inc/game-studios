import { expect, test } from '@playwright/test';

test('ultimate UI: can start free play and see the grid', async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e;
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();

  await page.getByRole('button', { name: 'New Game' }).click();
  await page.getByRole('button', { name: 'Change puzzle type' }).click();
  await expect(page.getByText('Puzzle type', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Classic Sudoku' }).click();
  await expect(page.getByText('Select Difficulty')).toBeVisible();
  await page.getByRole('button', { name: 'Skilled, level 2 of 6', exact: true }).click();
  await page.getByRole('button', { name: 'Start puzzle' }).click();

  await expect(page.getByLabel('Sudoku grid')).toBeVisible();
});

test('ultimate UI: free play creates a resumable in-progress save', async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e;
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();

  // Start a game
  await page.getByRole('button', { name: 'New Game' }).click();
  await page.getByRole('button', { name: 'Change puzzle type' }).click();
  await page.getByRole('button', { name: 'Classic Sudoku' }).click();
  await page.getByRole('button', { name: 'Skilled, level 2 of 6', exact: true }).click();
  await page.getByRole('button', { name: 'Start puzzle' }).click();
  await expect(page.getByLabel('Sudoku grid')).toBeVisible();

  // Give autosave a moment to persist.
  await page.waitForTimeout(600);

  // Reload and ensure Resume is available.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();
  const resume = page.getByRole('button', { name: 'Continue' });
  await expect(resume).toBeVisible();

  // Hovering Continue must leave the game summary visible.
  await resume.hover();
  const summary = page.getByTestId('free-play-summary');
  await expect(summary).toBeInViewport({ ratio: 1 });
  await expect(summary).toContainText('Classic');
  await expect(summary).toContainText('Skilled');
  await expect(summary).toContainText(/0 of \d+ filled/);
});

test('ultimate UI: in-game menu opens and shows main sections', async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e;
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();

  await page.getByRole('button', { name: 'New Game' }).click();
  await page.getByRole('button', { name: 'Change puzzle type' }).click();
  await page.getByRole('button', { name: 'Classic Sudoku' }).click();
  await page.getByRole('button', { name: 'Skilled, level 2 of 6', exact: true }).click();
  await page.getByRole('button', { name: 'Start puzzle' }).click();
  await expect(page.getByLabel('Sudoku grid')).toBeVisible();

  // Open in-game menu (header button)
  await page.getByRole('button', { name: 'Pause game' }).click();

  // Menu actions + sections. The in-game drawer has no Audio card: sound and
  // haptics live on the Settings screen, and music is still unimplemented.
  await expect(page.getByRole('button', { name: 'Audio Settings' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Gameplay Assists' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Customize Grid' })).toBeVisible();

  // Expand gameplay and verify Make-parity controls exist
  await page.getByRole('button', { name: 'Gameplay Assists' }).click();
  await expect(page.getByRole('switch', { name: 'Auto-advance' })).toBeVisible();
  // Hint mode is the same choice row as in Settings: it opens in place (no dropdown modal, by
  // owner ruling), and the one-time helpers are visible rows.
  await page.getByRole('button', { name: 'Select hint mode' }).click();
  await expect(page.getByRole('radio', { name: 'Hint mode: Direct' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Check Board' })).toBeVisible();
});

test('ultimate UI: settings screen opens and grid customizer can open', async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e;
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();

  // Open Settings from home hub
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('button', { name: 'Back' })).toBeVisible();

  // Grid customization entry + modal
  await expect(page.getByRole('button', { name: 'Customize Grid' })).toBeVisible();
  await page.getByRole('button', { name: 'Customize Grid' }).click();
  await expect(page.getByRole('button', { name: 'Apply settings' })).toBeVisible();
});

test('ultimate UI: zen mode hides header status (Make parity)', async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e;
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();

  // Zen is chosen as a mode in Free Play setup (it is no longer a Settings
  // switch), so pick it on the way into the game.
  await page.getByRole('button', { name: 'New Game' }).click();
  await page.getByRole('button', { name: 'Change puzzle type' }).click();
  await page.getByRole('button', { name: 'Classic Sudoku' }).click();
  await page.getByRole('switch', { name: 'Zen mode' }).click();
  await page.getByRole('button', { name: 'Skilled, level 2 of 6', exact: true }).click();
  await page.getByRole('button', { name: 'Start puzzle' }).click();
  await expect(page.getByLabel('Sudoku grid')).toBeVisible();

  // Header status rows should be hidden in Zen mode.
  await expect(page.getByText('Mistakes')).toHaveCount(0);
  await expect(page.getByText('Time')).toHaveCount(0);
});
