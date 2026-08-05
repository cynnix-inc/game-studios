import { expect, test } from '@playwright/test';

test('make theme: home hub renders gradient background + card + primary button', async ({ page }) => {
  await page.goto('/');

  const screen = page.getByTestId('make-screen');
  await expect(screen).toBeVisible();

  const gradient = await screen.evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(gradient).toContain('linear-gradient');

  const card = page.getByTestId('make-card').first();
  await expect(card).toBeVisible();
  const cardBg = await card.evaluate((el) => getComputedStyle(el).backgroundColor);
  // Midnight Focus replaced the earlier glassmorphism with opaque card surfaces,
  // so assert the card is actually painted with the theme's card colour rather
  // than being translucent or unstyled.
  expect(cardBg).toBe('rgb(26, 35, 40)');

  const play = page.getByRole('button', { name: 'Free Play play' });
  await expect(play).toBeVisible();
  const playBgLayer = play.getByTestId('make-button-primary-bg');
  await expect(playBgLayer).toBeVisible();
  const playBg = await playBgLayer.evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(playBg).toContain('linear-gradient');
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


