import { expect, test } from '@playwright/test';

test('home: renders Make menu and navigates within the new screen state machine', async ({ page }) => {
  await page.goto('/');

  // Title
  await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();

  // Account control (unauthenticated path)
  await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();

  // Daily challenge card + actions
  await expect(page.getByText('Daily Challenge')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Daily play' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Daily calendar' })).toBeVisible();

  // Free Play card + actions
  await expect(page.getByText('Free Play')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Free Play setup' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Free Play play' })).toBeVisible();

  // Icon tiles
  await expect(page.getByRole('button', { name: 'Leaderboard' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stats' })).toBeVisible();

  // Navigation: Free Play -> difficulty -> game
  await page.getByRole('button', { name: 'Free Play play' }).click();
  await expect(page.getByText('Choose Your Puzzle')).toBeVisible();
  await page.getByRole('button', { name: 'Classic Sudoku' }).click();
  await expect(page.getByText('Select Difficulty')).toBeVisible();
  await page.getByRole('button', { name: 'Skilled' }).click();
  await expect(page.getByLabel('Sudoku grid')).toBeVisible();

  // Exit back to menu using in-game menu
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Exit' }).click();
  await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();

  // Navigation: Daily Challenge -> daily challenges screen (calendar button)
  await page.getByRole('button', { name: 'Daily calendar' }).click();
  await expect(page.getByRole('button', { name: 'Back' })).toBeVisible();
  // The calendar is the hero now (This Week strip removed); today is pre-selected
  // so the single Play button reads 'Play today' on a fresh profile.
  await expect(page.getByRole('button', { name: 'Play today' })).toBeVisible();

  // Navigation: Leaderboard and Settings
  await page.goto('/');
  await page.getByRole('button', { name: 'Leaderboard' }).click();
  await expect(page.getByText('Leaderboard', { exact: true })).toBeVisible();

  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByText('Settings', { exact: true })).toBeVisible();
});

// The 'journey buttons are disabled (coming soon)' test was removed with the
// Journey card itself: a COMING SOON card with disabled buttons was vaporware
// (owner ruling 2026-08-06). The concept lives on in the plan as the technique
// campaign; a test returns when there is a real screen to drive.
