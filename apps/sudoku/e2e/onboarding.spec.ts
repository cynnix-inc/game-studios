import { expect, test, type Page } from '@playwright/test';

/**
 * First-run onboarding (intro panels + skip persistence + start routing).
 *
 * The e2e server injects `__E2E_EXPO_PUBLIC_*` globals into the exported HTML,
 * and the onboarding gate (src/ultimate/screens/onboarding/introGate.ts)
 * deliberately hides the intro whenever those are present — the rest of this
 * suite assumes boot-to-menu. `__FORCE_INTRO__` is the sanctioned escape hatch
 * that re-enables the intro so THIS spec can exercise it. A persisted Skip
 * still wins over the force flag, which is what makes the reload test honest.
 *
 * Every test here starts from a fresh Playwright context (fresh localStorage),
 * i.e. a fresh profile.
 */
test.describe('onboarding: first-run intro', () => {
  // Expo web startup + first render can be close to the default 60s on slower machines.
  test.describe.configure({ timeout: 120_000 });

  async function gotoWithForcedIntro(page: Page) {
    await page.addInitScript(() => {
      (globalThis as { __FORCE_INTRO__?: boolean }).__FORCE_INTRO__ = true;
    });
    await page.goto('/');
  }

  const introHeading = (page: Page) => page.getByRole('heading', { name: 'Welcome to Ultimate Sudoku' });
  const menuHeading = (page: Page) => page.getByRole('heading', { name: 'Ultimate Sudoku', exact: true });

  test('fresh profile + __FORCE_INTRO__: the intro shows instead of the menu', async ({ page }) => {
    await gotoWithForcedIntro(page);

    await expect(introHeading(page)).toBeVisible();
    // Skippable at every step, from the very first panel.
    await expect(page.getByRole('button', { name: 'Skip intro' })).toBeVisible();
    // The intro replaces the menu; the menu heading must not be up at the same time.
    await expect(menuHeading(page)).toHaveCount(0);
  });

  test('without the force flag the e2e env suppresses the intro (fresh profile boots to menu)', async ({ page }) => {
    // This is the guarantee the rest of the suite relies on; pin it explicitly.
    await page.goto('/');
    await expect(menuHeading(page)).toBeVisible();
    await expect(introHeading(page)).toHaveCount(0);
  });

  test('Skip dismisses the intro and the dismissal persists across reload', async ({ page }) => {
    await gotoWithForcedIntro(page);
    await expect(introHeading(page)).toBeVisible();

    await page.getByRole('button', { name: 'Skip intro' }).click();
    await expect(menuHeading(page)).toBeVisible();
    await expect(introHeading(page)).toHaveCount(0);

    // The init script re-injects __FORCE_INTRO__ on this reload too, so this
    // proves the persisted flag beats the force flag — Skip really is forever.
    await page.reload();
    await expect(menuHeading(page)).toBeVisible();
    await expect(introHeading(page)).toHaveCount(0);
  });

  test('panels walk 1 → 2 → 3 with Next, and Back returns', async ({ page }) => {
    await gotoWithForcedIntro(page);
    await expect(introHeading(page)).toBeVisible();

    await page.getByRole('button', { name: 'Learn the controls', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Fill the board' })).toBeVisible();

    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Pick your start' })).toBeVisible();

    await page.getByRole('button', { name: 'Back to step 2', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Fill the board' })).toBeVisible();
  });

  test("panel 3 \"I'm new\" lands on a Novice classic Free Play board", async ({ page }) => {
    await gotoWithForcedIntro(page);
    await expect(introHeading(page)).toBeVisible();

    await page.getByRole('button', { name: 'Learn the controls', exact: true }).click();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Pick your start' })).toBeVisible();

    await page.getByRole('button', { name: "I'm new: start a Novice Free Play game" }).click();

    // The game screen, in classic Free Play, at Novice.
    await expect(page.getByLabel('Sudoku grid')).toBeVisible();
    const header = page.getByTestId('game-header');
    await expect(header.getByText('Classic Sudoku', { exact: true })).toBeVisible();
    await expect(header.getByText('Novice', { exact: true })).toBeVisible();

    // Starting a game also counts as seeing the intro: a reload must boot to
    // the menu, not the intro (the force flag is still injected).
    await page.reload();
    await expect(menuHeading(page)).toBeVisible();
    await expect(introHeading(page)).toHaveCount(0);
  });
});
