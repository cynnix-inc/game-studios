import { expect, test, type Page } from '@playwright/test';
import { prepareForVisualSnapshot } from './visualHarness';

test.describe('visual: settings (Ultimate Sudoku)', () => {
  async function gotoSettings(page: Page) {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByText('Settings', { exact: true })).toBeVisible();
  }

  async function snap(page: Page, name: string) {
    const vp = page.viewportSize();
    if (vp) await page.mouse.move(vp.width - 1, vp.height - 1);
    await expect(page.getByTestId('make-screen')).toHaveScreenshot(name);
  }

  // Settings scrolls inside its own panel, not the window, so scroll that panel to its end.
  async function scrollToBottom(page: Page) {
    await page.getByTestId('make-screen').evaluate((screen) => {
      for (const el of [screen, ...Array.from(screen.querySelectorAll('*'))]) {
        if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) {
          el.scrollTop = el.scrollHeight;
        }
      }
    });
  }

  test('mobile.top', async ({ page }) => {
    await prepareForVisualSnapshot(page, 'mobile');
    await gotoSettings(page);
    await snap(page, 'settings.top.mobile.png');
  });

  test('mobile.bottom', async ({ page }) => {
    await prepareForVisualSnapshot(page, 'mobile');
    await gotoSettings(page);
    await scrollToBottom(page);
    await snap(page, 'settings.bottom.mobile.png');
  });

  test('tablet.top', async ({ page }) => {
    await prepareForVisualSnapshot(page, 'tablet');
    await gotoSettings(page);
    await snap(page, 'settings.top.tablet.png');
  });

  test('tablet.bottom', async ({ page }) => {
    await prepareForVisualSnapshot(page, 'tablet');
    await gotoSettings(page);
    await scrollToBottom(page);
    await snap(page, 'settings.bottom.tablet.png');
  });

  test('desktop.top', async ({ page }) => {
    await prepareForVisualSnapshot(page, 'desktop');
    await gotoSettings(page);
    await snap(page, 'settings.top.desktop.png');
  });

  test('desktop.bottom', async ({ page }) => {
    await prepareForVisualSnapshot(page, 'desktop');
    await gotoSettings(page);
    await scrollToBottom(page);
    await snap(page, 'settings.bottom.desktop.png');
  });
});


