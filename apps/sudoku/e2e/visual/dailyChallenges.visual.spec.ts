import { expect, test, type Page } from '@playwright/test';
import { prepareForVisualSnapshot } from './visualHarness';

test.describe('visual: dailyChallenges (Ultimate Sudoku)', () => {
  async function gotoDailyChallenges(page: Page) {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();
    await page.getByRole('button', { name: 'Archive' }).click();
    await expect(page.getByRole('button', { name: 'Back to Home', exact: true })).toBeVisible();
    // The calendar is the hero now (This Week strip removed); today is pre-selected
  // so the single Play button reads 'Play today' on a fresh profile.
  await expect(page.getByRole('button', { name: 'Play today' })).toBeVisible();
  }

  async function snap(page: Page, name: string) {
    // Wait for the published days to load: today alone in August, 26 days in July. The chosen
    // day's level is shown once, under the calendar (D4).
    const month = name.includes('prevMonth') ? 'July' : 'August';
    const playable = page.getByRole('button', { name: new RegExp('^' + month + ' \\d+(, today)?$'), disabled: false });
    await expect(playable).toHaveCount(name.includes('prevMonth') ? 26 : 1);
    await expect(page.getByTestId('daily-selected-level')).toHaveCount(1);
    const vp = page.viewportSize();
    if (vp) await page.mouse.move(vp.width - 1, vp.height - 1);
    await expect(page.getByTestId('make-screen')).toHaveScreenshot(name);
  }

  test('mobile.main', async ({ page }) => {
    await prepareForVisualSnapshot(page, 'mobile');
    await gotoDailyChallenges(page);
    await snap(page, 'daily.mobile.png');
  });

  test('mobile.fullCalendar', async ({ page }) => {
    await prepareForVisualSnapshot(page, 'mobile');
    await gotoDailyChallenges(page);
    await page.getByRole('button', { name: 'Previous month' }).click();
    await snap(page, 'daily.prevMonth.mobile.png');
  });

  test('tablet.main', async ({ page }) => {
    await prepareForVisualSnapshot(page, 'tablet');
    await gotoDailyChallenges(page);
    await snap(page, 'daily.tablet.png');
  });

  test('tablet.fullCalendar', async ({ page }) => {
    await prepareForVisualSnapshot(page, 'tablet');
    await gotoDailyChallenges(page);
    await page.getByRole('button', { name: 'Previous month' }).click();
    await snap(page, 'daily.prevMonth.tablet.png');
  });

  test('desktop.main', async ({ page }) => {
    await prepareForVisualSnapshot(page, 'desktop');
    await gotoDailyChallenges(page);
    await snap(page, 'daily.desktop.png');
  });

  test('desktop.fullCalendar', async ({ page }) => {
    await prepareForVisualSnapshot(page, 'desktop');
    await gotoDailyChallenges(page);
    await page.getByRole('button', { name: 'Previous month' }).click();
    await snap(page, 'daily.prevMonth.desktop.png');
  });
});


