import { expect, test } from '@playwright/test';
import { join } from 'node:path';

const stage = 'https://stage.sudoku.cynnix.com';
const prod = 'https://sudoku.cynnix.com';
const verify = 'https://qrepdrrqycovpizbjvpj.supabase.co/auth/v1/verify';
const hash = 'ab'.repeat(28);

test.use({ serviceWorkers: 'block', viewport: { width: 320, height: 568 } });

// Use the real origins for redirect checks. No requests leave this test.
for (const [site, type] of [[stage, 'signup'], [stage, 'magiclink'], [prod, 'magiclink']]) {
  test(`${site} ${type} waits for confirmation and fixes the destination`, async ({ page }) => {
    const contacted: URL[] = [];
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === site && ['/confirm', '/confirm.js'].includes(url.pathname)) {
        const file = url.pathname === '/confirm' ? 'confirm.html' : 'confirm.js';
        return route.fulfill({ path: join(__dirname, '../public', file) });
      }
      contacted.push(url);
      return route.fulfill({ body: 'Test destination' });
    });
    await page.goto(`${site}/confirm?redirect_to=https://untrusted.invalid#${type}-${hash}`);
    await expect(page).toHaveURL(site + '/confirm');
    const button = page.getByRole('button', { name: 'Continue to Sudoku' });
    await expect(button).toBeInViewport();
    expect(contacted).toHaveLength(0);
    await button.press('Enter');
    await expect.poll(() => contacted.length).toBe(1);
    expect(contacted[0].origin + contacted[0].pathname).toBe(verify);
    expect(Object.fromEntries(contacted[0].searchParams)).toEqual({ type, token: hash, redirect_to: site });
  });
}

test('rejects incomplete links, extra parameters, unexpected actions and other hosts', async ({ page }) => {
  const unexpected: string[] = [];
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (['/confirm', '/confirm.js'].includes(url.pathname)) {
      const file = url.pathname === '/confirm' ? 'confirm.html' : 'confirm.js';
      return route.fulfill({ path: join(__dirname, '../public', file) });
    }
    unexpected.push(url.origin);
    return route.abort();
  });
  for (const link of [
    stage + '/confirm',
    stage + '/confirm#magiclink-123',
    stage + '/confirm#recovery-' + hash,
    stage + '/confirm#signup-' + hash + '&extra=data',
    'https://stage.sudoku.cynnix.com.invalid/confirm#signup-' + hash,
  ]) {
    await page.goto(link);
    await expect(page.getByRole('button')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Back to the game' })).toBeVisible();
    expect(new URL(page.url()).hash).toBe('');
  }
  expect(unexpected).toEqual([]);
});
