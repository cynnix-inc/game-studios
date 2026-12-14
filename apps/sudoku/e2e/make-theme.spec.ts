import { expect, test } from '@playwright/test';

test('make theme: home hub renders gradient background, landscape and primary button', async ({ page }) => {
  await page.goto('/');

  const screen = page.getByTestId('make-screen');
  await expect(screen).toBeVisible();

  const gradient = await screen.evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(gradient).toContain('linear-gradient');

  const card = page.getByRole('button', { name: 'Daily Challenge' });
  await expect(card).toBeVisible();
  const cardBg = await card.evaluate((el) => getComputedStyle(el).backgroundColor);
  // Midnight Focus replaced the earlier glassmorphism with opaque card surfaces,
  // so assert the card is actually painted with the theme's card colour rather
  // than being translucent or unstyled.
  expect(cardBg).toBe('rgb(26, 35, 40)');

  const play = page.getByRole('button', { name: 'New Game' });
  await expect(play).toBeVisible();
  expect(await play.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(47, 196, 214)');
  const scene = page.getByTestId('home-art');
  await expect(scene).toBeInViewport();
  const frame = (await scene.boundingBox())!;
  const image = (await scene.locator('img').locator('..').boundingBox())!;
  expect(image.width).toBeCloseTo(frame.width, 0);
  expect(image.height).toBeCloseTo(frame.height, 0);
  await expect.poll(() => scene.locator('img').evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(900);
});

test('make theme: settings screen uses Make theme wrappers', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByText('Settings', { exact: true })).toBeVisible();

  const screen = page.getByTestId('make-screen');
  await expect(screen).toBeVisible();

  const card = page.getByTestId('make-card').first();
  await expect(card).toBeVisible();
});
