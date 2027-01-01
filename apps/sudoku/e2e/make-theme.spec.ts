import { expect, test } from '@playwright/test';

test('make theme: home hub renders a flat ground, landscape and primary button', async ({ page }) => {
  await page.goto('/');

  const screen = page.getByTestId('make-screen');
  await expect(screen).toBeVisible();

  // Design system rule 3, "Quiet ground, solid surfaces": a flat ground, no gradient behind content.
  const ground = await screen.evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(ground).toBe('none');

  const card = page.getByRole('button', { name: /^Daily Challenge, / });
  await expect(card).toBeVisible();
  const cardBg = await card.evaluate((el) => getComputedStyle(el).backgroundColor);
  // Midnight Focus replaced the earlier glassmorphism with opaque card surfaces,
  // so assert the card is actually painted with the theme's card colour rather
  // than being translucent or unstyled.
  expect(cardBg).toBe('rgb(26, 35, 40)');

  const play = page.getByRole('button', { name: 'New Game' });
  await expect(play).toBeVisible();
  expect(await play.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(47, 196, 214)');

  // Scroll bars with a mouse: slim, rounded, no arrows, in border-control. Without these rules
  // Windows draws a light grey bar with arrows on every dark sheet (Neil, 25 Dec 2026).
  const bar = await page.evaluate(() => {
    const rules: CSSStyleRule[] = [];
    const walk = (list: CSSRuleList) => {
      for (const rule of Array.from(list)) {
        if (rule instanceof CSSStyleRule) rules.push(rule);
        if ('cssRules' in rule) walk((rule as CSSGroupingRule).cssRules);
      }
    };
    for (const sheet of Array.from(document.styleSheets)) walk(sheet.cssRules);
    const rule = (selector: string) => rules.find((r) => r.selectorText === selector)?.style;
    return {
      colour: getComputedStyle(document.documentElement).getPropertyValue('--us-scrollbar').trim(),
      thumb: rule('::-webkit-scrollbar-thumb')?.getPropertyValue('background') ?? '',
      arrows: rule('::-webkit-scrollbar-button')?.getPropertyValue('display') ?? '',
    };
  });
  expect(bar).toEqual({ colour: '#7c8b90', thumb: expect.stringContaining('var(--us-scrollbar'), arrows: 'none' });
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

  // Settings is grouped lists; each group is an opaque, card-coloured surface (no glass).
  const row = page.getByRole('button', { name: 'Gameplay', exact: true });
  await expect(row).toBeVisible();
  const surface = await row.evaluate((el) => {
    let node = el.parentElement;
    while (node && getComputedStyle(node).backgroundColor === 'rgba(0, 0, 0, 0)') node = node.parentElement;
    return node ? getComputedStyle(node).backgroundColor : null;
  });
  expect(surface).toBe('rgb(26, 35, 40)');
});
