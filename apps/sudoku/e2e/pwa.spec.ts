import { expect, test } from '@playwright/test';

/**
 * PWA installability + offline shell.
 *
 * Runs against the static export served by `e2e/start-server.mjs` (see
 * playwright.config.ts), because the manifest, the icons and `sw.js` are all
 * `public/` files that only exist once `expo export` has copied them to `dist/`.
 */

type ManifestIcon = { src: string; sizes?: string; type?: string; purpose?: string };
type Manifest = {
  name?: string;
  start_url?: string;
  display?: string;
  theme_color?: string;
  background_color?: string;
  icons?: ManifestIcon[];
};

// Midnight Focus ground — makeThemeDefault.backgroundGradient[0] in src/theme/makeTheme.ts.
const MIDNIGHT_BACKGROUND = '#10161A';

test('pwa: manifest is served, themed, and has a maskable icon', async ({ page }) => {
  const res = await page.request.get('/manifest.webmanifest');
  expect(res.status()).toBe(200);

  const manifest = JSON.parse(await res.text()) as Manifest;
  expect(manifest.name).toBe('Ultimate Sudoku');
  expect(manifest.start_url).toBe('/');
  expect(manifest.display).toBe('standalone');

  // Manifest colours must match the theme token the app actually renders.
  expect(manifest.theme_color?.toUpperCase()).toBe(MIDNIGHT_BACKGROUND);
  expect(manifest.background_color?.toUpperCase()).toBe(MIDNIGHT_BACKGROUND);

  const icons = manifest.icons ?? [];
  const maskable = icons.filter((icon) => (icon.purpose ?? '').split(/\s+/).includes('maskable'));
  expect(maskable.length).toBeGreaterThan(0);
  expect(maskable.some((icon) => icon.sizes === '512x512')).toBe(true);

  // Installability also needs a 192 and a 512 "any" icon.
  const anyPurpose = icons.filter((icon) => (icon.purpose ?? 'any').split(/\s+/).includes('any'));
  expect(anyPurpose.some((icon) => icon.sizes === '192x192')).toBe(true);
  expect(anyPurpose.some((icon) => icon.sizes === '512x512')).toBe(true);

  // Every declared icon must actually exist.
  for (const icon of icons) {
    const iconRes = await page.request.get(icon.src);
    expect(iconRes.status(), `icon ${icon.src}`).toBe(200);
  }
});

test('pwa: document links the manifest and declares installed-app metadata', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', MIDNIGHT_BACKGROUND);
  await expect(page.locator('meta[name="mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
  await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toHaveAttribute('content', 'black');
});

test('pwa: service worker registers and activates', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();

  const active = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return { hasActive: Boolean(registration.active), scope: registration.scope };
  });
  expect(active.hasActive).toBe(true);
  expect(new URL(active.scope).pathname).toBe('/');
});

test('pwa: first offline reload works with the Pages index redirect', async ({ page, context }) => {
  const index = await page.request.get('/index.html', { maxRedirects: 0 });
  expect(index.status()).toBe(308);
  expect(new URL(index.headers().location!, index.url()).pathname).toBe('/');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();

  // The worker pre-caches the shell during install, so `ready` means it is cached.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));

  await context.setOffline(true);
  try {
    const offline = await page.reload();
    expect(offline?.fromServiceWorker()).toBe(true);
    expect(offline?.status()).toBe(200);
    await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New Game' })).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});

test('pwa: install hint appears only on browser signal, and stays dismissed', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();

  const installButton = page.getByRole('button', { name: 'Install this game' });

  // No eligibility signal from the browser -> no affordance at all.
  await expect(installButton).toHaveCount(0);

  // Simulate the browser declaring the app installable.
  await page.evaluate(() => {
    window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true }));
  });
  await expect(installButton).toBeVisible();

  await page.getByRole('button', { name: 'Dismiss install hint' }).click();
  await expect(installButton).toHaveCount(0);

  // Dismissal is persisted: the hint must not come back on the next visit.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Ultimate Sudoku' })).toBeVisible();
  await page.evaluate(() => {
    window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true }));
  });
  await expect(installButton).toHaveCount(0);
});
