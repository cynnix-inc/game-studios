import { expect, test, type Browser } from '@playwright/test';

// Who is signed in, on Home (design decision D16): initials and the name from Rankings at the top
// right, Settings in the bottom row. Only a local synthetic session: every account and Rankings
// request is answered here, and nothing reaches a hosted service.
const id = '00000000-0000-4000-a000-000000000003';
const PHONE = { width: 390, height: 844 };
const WIDE = { width: 1280, height: 860 };

async function signedIn(browser: Browser, baseURL: string, opts: {
  viewport: { width: number; height: number }; email: string; fullName?: string;
  /** The name in Rankings; null before the first ranked Daily. */
  ranked?: string | null;
  /** One of the few players with a Send feedback button beside their name (decision D17). */
  feedback?: boolean;
}) {
  if (!['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname)) throw new Error('Use the local test build only.');
  const server = { ranked: opts.ranked ?? null, offline: false };
  const user = {
    id, email: opts.email, aud: 'authenticated', role: 'authenticated',
    user_metadata: opts.fullName ? { full_name: opts.fullName } : {},
  };
  const context = await browser.newContext({
    baseURL, storageState: { cookies: [], origins: [] }, serviceWorkers: 'block', reducedMotion: 'reduce', viewport: opts.viewport,
  });
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === new URL(baseURL).origin && req.method() === 'GET') return route.continue();
    if (url.hostname !== '127.0.0.1' || server.offline) return route.abort();
    const headers = {
      'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS', 'access-control-allow-headers': '*',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const reply = (data: unknown) => route.fulfill({ json: data, headers });
    if (url.pathname.endsWith('_snapshot')) {
      return reply({ owner: id, slots: {}, daily: [], legacy: {}, today: new Date().toISOString().slice(0, 10) });
    }
    if (url.pathname.endsWith('_cas')) {
      const { p_slot: slot, p_revision: revision, p_value: value } = req.postDataJSON();
      return reply({ owner: id, slot, applied: true, revision: revision + 1, value });
    }
    if (url.pathname === '/auth/v1/user') return reply(user);
    if (url.pathname === '/rest/v1/players') {
      if (req.method() === 'PATCH') server.ranked = req.postDataJSON().display_name;
      return reply(server.ranked ? [{ id: 'player-1', display_name: server.ranked }] : []);
    }
    if (url.pathname.endsWith('/sudoku_feedback_hello')) return reply({ name: 'Alex', owner: false, unread: 2, newest: 2, waiting: 0 });
    if (url.pathname.startsWith('/rest/v1/')) return reply([]);
    return reply({ ok: true });
  });
  await context.addInitScript((session) => {
    if (sessionStorage.getItem('fixture-created')) return;
    localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    sessionStorage.setItem('fixture-created', '1');
  }, {
    access_token: 'synthetic.' + id, refresh_token: 'synthetic-refresh', token_type: 'bearer',
    expires_at: Math.floor(Date.now() / 1000) + 3600, user,
  });
  if (opts.feedback) {
    await context.addInitScript(() => localStorage.setItem('us3.feedback.v1', JSON.stringify({ key: '0'.repeat(32), name: 'Alex', owner: false })));
  }
  const page = await context.newPage();
  await page.goto('/');
  return { context, page, server, button: (name: string) => page.getByRole('button', { name, exact: true }) };
}

for (const [device, viewport] of Object.entries({ phone: PHONE, computer: WIDE })) {
  test(`${device}: Home shows initials and a name, never the email, and Settings ends the bottom row`, async ({ browser, baseURL }) => {
    const { context, page, button } = await signedIn(browser, baseURL!, { viewport, email: 'private.address@example.invalid', fullName: 'Alex Rivera' });
    try {
      const account = button('Profile, Alex R');
      await expect(account).toBeVisible();
      await expect(account.getByText('AR', { exact: true })).toBeVisible();
      await expect(account.getByText('Alex R', { exact: true })).toBeVisible();
      await expect(account.locator('svg')).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText('private.address');
      // On the painting the name has a dark ground of its own, so it reads on the brightest scene too.
      const ground = await account.getByText('Alex R', { exact: true }).evaluate((e) => getComputedStyle(e).backgroundColor);
      expect(ground === 'rgba(0, 0, 0, 0)').toBe(device === 'computer');

      const title = (await page.getByRole('heading', { name: 'Ultimate Sudoku' }).boundingBox())!;
      const corner = (await account.boundingBox())!;
      expect(corner.x).toBeGreaterThan(title.x + 180);
      expect(corner.y).toBeLessThan(title.y + title.height);

      const row = await Promise.all(['Progress', 'Archive', 'Rankings', 'Settings'].map(async (name) => {
        await expect(button(name)).toHaveText(name);
        return (await button(name).boundingBox())!;
      }));
      expect(row.map((box) => box.x)).toEqual(row.map((box) => box.x).sort((a, b) => a - b));
      expect(new Set(row.map((box) => Math.round(box.y))).size).toBe(1);
      expect(new Set(row.map((box) => Math.round(box.width))).size).toBe(1);
      expect(row[0]!.y).toBeGreaterThan(corner.y + 300);

      // The badge on Profile carries the same letters; the address shows there, labelled.
      await account.click();
      await expect(page.getByText('AR', { exact: true })).toBeVisible();
      await expect(page.getByText('private.address@example.invalid')).toBeVisible();
    } finally {
      await context.close();
    }
  });
}

test('the name in Rankings wins, follows a rename, and is still there with no connection', async ({ browser, baseURL }) => {
  const { context, page, server, button } = await signedIn(browser, baseURL!, {
    viewport: PHONE, email: 'alex@example.invalid', fullName: 'Alex Rivera', ranked: 'Cobalt Fox',
  });
  try {
    await expect(button('Profile, Cobalt Fox')).toBeVisible();
    await button('Profile, Cobalt Fox').click();
    await button('Change public name').click();
    await page.getByRole('textbox', { name: 'Public name' }).fill('Nine Lives');
    await button('Save name').click();
    await expect(page.getByText('Saved. Rankings now show your new name.')).toBeVisible();
    await expect(page.getByText('NL', { exact: true })).toBeVisible();
    expect(server.ranked).toBe('Nine Lives');
    await button('Back to Home').click();
    await expect(button('Profile, Nine Lives').getByText('NL', { exact: true })).toBeVisible();

    server.offline = true;
    await page.reload();
    await expect(button('Profile, Nine Lives')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('a name the server made up is not shown; the one it will become is', async ({ browser, baseURL }) => {
  const { context, page, button } = await signedIn(browser, baseURL!, { viewport: WIDE, email: 'mira.k@example.invalid', ranked: 'Player-397A' });
  try {
    await expect(button('Profile, Mira K')).toBeVisible();
    await expect(page.getByText('Player-397A')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('with no name to show, the person icon and the word Profile stand in', async ({ browser, baseURL }) => {
  const { context, button } = await signedIn(browser, baseURL!, { viewport: PHONE, email: 'x@example.invalid' });
  try {
    // The address is not read out by a screen reader here either.
    const account = button('Profile');
    await expect(account).toHaveText('Profile');
    await expect(account.locator('svg')).toHaveCount(1);
  } finally {
    await context.close();
  }
});

const sizes = [{ width: 280, height: 653 }, { width: 320, height: 568 }, { width: 390, height: 844 }, { width: 900, height: 700 }];
for (const [viewport, feedback] of sizes.flatMap((size) => [[size, false], [size, true]] as const)) {
  test(`a 20-letter name ${feedback ? 'beside Send feedback ' : ''}is cut short at ${viewport.width} wide, and nothing wraps or overflows`, async ({ browser, baseURL }) => {
    const { context, page, button } = await signedIn(browser, baseURL!, { viewport, email: 'x@example.invalid', ranked: 'WWWWWWWWWW MMMMMMMMM', feedback });
    try {
      const account = button('Profile, WWWWWWWWWW MMMMMMMMM');
      await expect(account).toBeVisible();
      const title = (await page.getByRole('heading', { name: 'Ultimate Sudoku' }).boundingBox())!;
      const corner = (await account.boundingBox())!;
      // Only the narrowest phone has no room for a second button on that line.
      if (!feedback || viewport.width >= 320) expect(title.height).toBeLessThan(40);
      expect(corner.x).toBeGreaterThanOrEqual(title.x + title.width - 1);
      await expect(page.getByTestId('send-feedback')).toHaveCount(feedback ? 1 : 0);
      if (feedback) {
        await expect(page.getByTestId('feedback-unread')).toHaveText('2');
        const beside = (await page.getByTestId('send-feedback').boundingBox())!;
        expect(Math.min(beside.width, beside.height)).toBeGreaterThanOrEqual(44);
        expect(beside.x).toBeGreaterThanOrEqual(title.x + title.width - 1);
        expect(beside.x + beside.width).toBeLessThanOrEqual(corner.x + 1);
      }
      expect(corner.x + corner.width).toBeLessThanOrEqual(viewport.width);
      expect(corner.width).toBeGreaterThanOrEqual(44);
      expect(corner.height).toBeGreaterThanOrEqual(44);
      for (const name of ['Progress', 'Archive', 'Rankings', 'Settings']) {
        const box = (await button(name).boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
        const text = (await button(name).getByText(name, { exact: true }).boundingBox())!;
        expect(text.height).toBeLessThan(20);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    } finally {
      await context.close();
    }
  });
}
