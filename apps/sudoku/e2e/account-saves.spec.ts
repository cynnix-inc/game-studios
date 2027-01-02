import { expect, test, type Browser, type Page } from '@playwright/test';
import novice from '../src/freeplayPacks/bundled/novice.json';

// Only local synthetic sessions, in brand-new browser profiles. Every account
// endpoint is intercepted here. Never contact a hosted account or leaderboard.
const first = '00000000-0000-4000-a000-000000000001';
const second = '00000000-0000-4000-a000-000000000002';
const email = (owner: string) => 'test-' + owner.slice(-1) + '@example.invalid';
/** The name Home makes from that address. */
const shownAs = (owner: string) => 'Test ' + owner.slice(-1);
function session(owner: string) {
  return {
    access_token: 'synthetic.' + owner, refresh_token: 'synthetic-refresh',
    expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer',
    user: { id: owner, email: email(owner), aud: 'authenticated', role: 'authenticated' },
  };
}

type Board = {
  version: string; head: { runId: string; deviceId: string; killerCages?: unknown[]; redoStack: unknown[] };
  backup?: { deviceId: string }; needsChoice?: boolean;
};
type Slot = { revision: number; value: unknown };
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const cells = (page: Page) => page.getByRole('button', { name: /^Cell row / });

async function device(browser: Browser, baseURL: string, accounts: Map<string, Record<string, Slot>>, phone: boolean) {
  const origin = new URL(baseURL);
  if (!['localhost', '127.0.0.1'].includes(origin.hostname)) throw new Error('Use the local test build only.');
  const context = await browser.newContext({
    baseURL, storageState: { cookies: [], origins: [] }, serviceWorkers: 'block', reducedMotion: 'reduce',
    viewport: phone ? { width: 375, height: 667 } : { width: 1280, height: 860 },
  });
  let offline = false;
  let refusedLogouts = 0;
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin.origin && req.method() === 'GET') return route.continue();
    if (url.hostname !== '127.0.0.1') return route.abort();
    if (offline) {
      if (url.pathname === '/auth/v1/logout') refusedLogouts++;
      return route.abort();
    }
    const headers = {
      'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': '*',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const reply = (data: unknown) => route.fulfill({ json: data, headers });
    const owner = [first, second].find((id) => req.headers().authorization === 'Bearer synthetic.' + id);
    if (url.pathname.startsWith('/rest/v1/rpc/sudoku_v2_')) {
      if (!owner) return route.fulfill({ status: 401, headers });
      const slots = accounts.get(owner)!;
      if (url.pathname.endsWith('_snapshot')) {
        return reply({ owner, slots, daily: [], legacy: {}, today: new Date().toISOString().slice(0, 10) });
      }
      if (url.pathname.endsWith('_cas')) {
        const { p_slot: slot, p_revision: revision, p_value: value } = req.postDataJSON();
        if ((slots[slot]?.revision ?? 0) !== revision) return reply({ owner, slot, applied: false });
        slots[slot] = { revision: revision + 1, value };
        return reply({ owner, slot, applied: true, ...slots[slot] });
      }
    }
    // Only the first account is on the owner's list for Send feedback.
    if (url.pathname.endsWith('/sudoku_feedback_hello')) {
      return reply(owner === first ? { name: 'Alex', owner: false, first: false, unread: 0, newest: null, waiting: 0 } : null);
    }
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers });
    if (url.pathname === '/auth/v1/user' && owner) return reply(session(owner).user);
    if (url.pathname.startsWith('/rest/v1/')) return reply([]);
    return reply({ ok: true });
  });
  await context.addInitScript((value) => {
    if (sessionStorage.getItem('fixture-created')) return;
    localStorage.setItem('sb-127-auth-token', JSON.stringify(value));
    sessionStorage.setItem('fixture-created', '1');
  }, session(first));
  const page = await context.newPage();
  await page.goto('/');
  await expect(button(page, 'Profile, ' + shownAs(first))).toBeVisible();
  return {
    context, page,
    refusedLogouts: () => refusedLogouts,
    disconnect() { offline = true; },
    async reconnect() {
      offline = false;
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
    },
  };
}

async function leave(page: Page) {
  await button(page, 'Pause game').click();
  await button(page, 'Save and go Home').click();
  await expect(button(page, 'Saved games')).toBeVisible();
}

async function enterNote(page: Page, digit: string) {
  await button(page, 'Notes off').click();
  await page.getByRole('button', { name: /^Cell row .+, empty/ }).first().click();
  await page.keyboard.press(digit);
  await expect(page.getByRole('button', { name: new RegExp('notes .*' + digit) }).first()).toBeVisible();
  await button(page, 'Notes on').click();
}

// Both devices open this same run before either makes its first move. Keep
// two digits free so the wrong entry is available even with digit counts on.
const solution = novice.puzzles[0]!.solution.join('');
function sharedRun() {
  const pausedAtMs = Date.now();
  const head = {
    v: 1, mode: 'free', variantId: 'classic', difficulty: 'novice', runId: 'shared-classic',
    serializedPuzzle: '..' + solution.slice(2), serializedSolution: solution,
    givensMask: Array.from({ length: 81 }, (_, index) => index >= 2),
    runStatus: 'paused', statsStartedCounted: false, zenModeAtStart: false,
    runTimer: { startedAtMs: pausedAtMs - 120_000, totalPausedMs: 0, pausedAtMs },
    mistakes: 0, hintsUsedCount: 0, hintBreakdown: {},
  };
  return new Map<string, Record<string, Slot>>([
    [first, { 'free:classic': { revision: 1, value: { version: 'shared-start', head } } }],
    [second, {}],
  ]);
}

async function finishSharedRun(page: Page) {
  await button(page, 'Continue').click();
  await expect(cells(page)).toHaveCount(81);
  await cells(page).nth(0).click();
  await page.keyboard.press(solution[1]!);
  await expect(page.getByLabel('Mistakes: 1', { exact: true })).toBeVisible();
  for (const index of [0, 1]) {
    await cells(page).nth(index).click();
    await page.keyboard.press(solution[index]!);
  }
  await expect(page.getByRole('dialog', { name: 'Puzzle complete' })).toBeVisible();
}

async function checkSharedResult(page: Page) {
  await button(page, 'Progress').click();
  await expect(page.getByText('puzzle solved', { exact: true })).toBeVisible();
  await expect(page.getByText(/Average solve 02:\d\d\s+·\s+Play time 2m/)).toBeVisible();
  await expect(page.getByLabel(/^Classic · Novice, .+, 02:\d\d$/)).toBeVisible();
  await button(page, 'By difficulty').click();
  await expect(page.getByText('1 of 1 solved · 100%')).toBeVisible();
  await button(page, 'Play details').click();
  await expect(page.getByLabel('Puzzles started, 1', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Ended unsolved, 0', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Mistakes, 1', { exact: true })).toBeVisible();
}

// A clean profile can only see what actually reached the account.
async function checkAccountResult(browser: Browser, baseURL: string, accounts: Map<string, Record<string, Slot>>) {
  const fresh = await device(browser, baseURL, accounts, false);
  try {
    await button(fresh.page, 'Profile, ' + shownAs(first)).click();
    await expect(fresh.page.getByText('Saved to account')).toBeVisible();
    await button(fresh.page, 'Back to Home').click();
    await checkSharedResult(fresh.page);
  } finally {
    await fresh.context.close();
  }
}

test('two offline completions of the same run count once after both devices sync', async ({ browser, baseURL }) => {
  const accounts = sharedRun();
  const phone = await device(browser, baseURL!, accounts, true);
  let desktop: Awaited<ReturnType<typeof device>> | undefined;
  try {
    desktop = await device(browser, baseURL!, accounts, false);
    const copies = [phone, desktop];
    for (const copy of copies) {
      await expect(button(copy.page, 'Continue')).toBeVisible();
      copy.disconnect();
      await finishSharedRun(copy.page);
      await expect(copy.page.getByText('First recorded time')).toBeVisible();
      await button(copy.page, 'Home').click();
      await button(copy.page, 'Profile, ' + shownAs(first)).click();
      await expect(copy.page.getByText('Account save unavailable')).toBeVisible();
    }
    for (const copy of copies) {
      await copy.reconnect();
      await expect(copy.page.getByText('Saved to account')).toBeVisible();
      await button(copy.page, 'Back to Home').click();
      await checkSharedResult(copy.page);
    }
    await checkAccountResult(browser, baseURL!, accounts);
  } finally {
    await desktop?.context.close();
    await phone.context.close();
  }
});

for (const slot of ['stats', 'personal_bests_v1']) {
  test('a failed ' + slot + ' write stays visible until retry and saves the result once', async ({ browser, baseURL }) => {
    const accounts = sharedRun();
    const phone = await device(browser, baseURL!, accounts, true);
    const { page } = phone;
    try {
      await expect(button(page, 'Continue')).toBeVisible();
      await page.evaluate((blocked) => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === blocked) throw new DOMException('Full device', 'QuotaExceededError');
          return write.call(this, key, value);
        };
        window.addEventListener('free-space', () => { Storage.prototype.setItem = write; }, { once: true });
      }, 'cynnix.save.sudoku.' + slot + ':account:' + first);
      await finishSharedRun(page);
      const warning = page.getByTestId('record-save-warning');
      const retry = page.getByTestId('retry-record-save');
      await expect(warning).toBeVisible();
      await button(page, 'Home').click();
      await button(page, 'Profile, ' + shownAs(first)).click();
      await expect(warning).toBeVisible();
      await button(page, 'Sign out').click();
      await expect(button(page, 'Sign out anyway')).toBeVisible();
      await expect(page.getByText('Saved to account')).toHaveCount(0);
      await button(page, 'Cancel').click();
      await retry.click();
      await expect(warning).toBeVisible();
      await page.evaluate(() => window.dispatchEvent(new Event('free-space')));
      await retry.click();
      await expect(warning).toHaveCount(0);
      await expect(page.getByText('Saved to account')).toBeVisible();
      await page.reload();
      await expect(button(page, 'Profile, ' + shownAs(first))).toBeVisible();
      await checkSharedResult(page);
      await checkAccountResult(browser, baseURL!, accounts);
    } finally {
      await phone.context.close();
    }
  });
}

test('offline phone and desktop keep two playable Killer copies without touching Classic', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const accounts = new Map<string, Record<string, Slot>>([[first, {}], [second, {}]]);
  const slots = accounts.get(first)!;
  const killer = () => slots['free:killer']?.value as Board | undefined;
  const phone = await device(browser, baseURL!, accounts, true);
  const a = phone.page;
  let desktop: Awaited<ReturnType<typeof device>> | undefined;
  try {
    await button(a, 'New Game').click();
    await button(a, 'Change puzzle type').click();
    await button(a, 'Choose Killer Sudoku').click();
    await button(a, 'Ultimate, level 6 of 6').click();
    await button(a, 'Start puzzle').click();
    await expect(cells(a)).toHaveCount(81);
    await button(a, 'Notes off').click();
    await a.getByRole('button', { name: /^Cell row .+, empty/ }).first().click();
    await a.keyboard.press('2');
    await a.keyboard.press('8');
    await a.keyboard.press('u');
    await button(a, 'Notes on').click();
    await expect(a.getByRole('button', { name: /notes 2/ })).toHaveCount(1);
    await leave(a);
    await expect.poll(() => killer()?.head.redoStack.length).toBe(1);
    expect(killer()?.head.killerCages?.length).toBeGreaterThan(0);
    const phoneId = killer()!.head.deviceId;
    await button(a, 'New Game').click();
    await button(a, 'Change puzzle type').click();
    await button(a, 'Choose Classic Sudoku').click();
    await button(a, 'Novice, level 1 of 6').click();
    await button(a, 'Start puzzle').click();
    await expect(cells(a)).toHaveCount(81);
    await leave(a);
    await expect.poll(() => slots['free:classic']?.revision).toBeGreaterThan(0);
    const classic = JSON.stringify(slots['free:classic']);
    phone.disconnect();
    await button(a, 'Saved games').click();
    await button(a, 'Continue Killer · Ultimate').click();
    await enterNote(a, '3');
    await leave(a);

    desktop = await device(browser, baseURL!, accounts, false);
    const b = desktop.page;
    await button(b, 'Saved games').click();
    await button(b, 'Continue Killer · Ultimate').click();
    await expect(b.getByRole('button', { name: /in a cage/ })).toHaveCount(81);
    await expect(b.getByRole('button', { name: /notes 2/ })).toHaveCount(1);
    await button(b, 'Redo').click();
    await expect(b.getByRole('button', { name: /notes 2, 8/ })).toHaveCount(1);
    await leave(b);
    await expect.poll(() => killer()?.head.deviceId).not.toBe(phoneId);
    await phone.reconnect();
    await expect.poll(() => killer()?.needsChoice).toBe(true);
    expect(killer()?.backup?.deviceId).toBe(phoneId);
    await expect(button(a, 'Decide later')).toHaveCount(0);
    await button(a, 'Continue').click();
    await button(a, 'Decide later').click();
    expect(killer()?.needsChoice).toBe(true);
    await button(a, 'Continue').click();
    await a.getByRole('button', { name: /Continue this copy, This device/ }).click();
    await expect(a.getByRole('button', { name: /notes .*3/ })).toHaveCount(1);
    await leave(a);
    await button(a, 'Saved games').click();
    await button(a, 'Killer').click();
    await a.getByRole('button', { name: /Restore this copy/ }).click();
    await expect(a.getByRole('button', { name: /Restore this copy/ })).toHaveCount(0);
    await button(a, 'Continue Killer · Ultimate').click();
    await expect(a.getByRole('button', { name: /notes 2, 8/ })).toHaveCount(1);
    expect(JSON.stringify(slots['free:classic'])).toBe(classic);
  } finally {
    await desktop?.context.close();
    await phone.context.close();
  }
});

test('failed account saves warn before sign-out and stay separate on the same device', async ({ browser, baseURL }) => {
  const accounts = new Map<string, Record<string, Slot>>([[first, {}], [second, {}]]);
  const phone = await device(browser, baseURL!, accounts, true);
  const page = phone.page;
  const feedback = page.getByTestId('send-feedback');
  try {
    await expect(feedback).toBeVisible();
    phone.disconnect();
    await button(page, 'New Game').click();
    await button(page, 'Start puzzle').click();
    await expect(cells(page)).toHaveCount(81);
    await leave(page);
    await button(page, 'Profile, ' + shownAs(first)).click();
    await expect(page.getByText('Account save unavailable')).toBeVisible();
    await button(page, 'Sign out').click();
    await expect(button(page, 'Sign out anyway')).toBeVisible();
    await button(page, 'Cancel').click();
    await button(page, 'Sign out').click();
    await button(page, 'Retry').last().click();
    await expect(button(page, 'Sign out anyway')).toBeEnabled();
    await phone.reconnect();
    await expect(page.getByText('Saved to account')).toBeVisible();
    await button(page, 'Sign out anyway').click();
    await expect(button(page, 'Sign in')).toBeVisible();
    await expect(feedback).toHaveCount(0);
    await page.evaluate((value) => localStorage.setItem('sb-127-auth-token', JSON.stringify(value)), session(second));
    await page.reload();
    await expect(button(page, 'Profile, ' + shownAs(second))).toBeVisible();
    await expect(button(page, 'Continue')).toHaveCount(0);
    await expect(feedback).toHaveCount(0);
    expect(Object.keys(accounts.get(second)!).filter((slot) => slot.startsWith('free:'))).toEqual([]);
    await page.evaluate((value) => localStorage.setItem('sb-127-auth-token', JSON.stringify(value)), session(first));
    await page.reload();
    await expect(button(page, 'Profile, ' + shownAs(first))).toBeVisible();
    await expect(button(page, 'Continue')).toBeVisible();
    await expect(feedback).toBeVisible();
  } finally {
    await phone.context.close();
  }
});

test('explicit offline sign-out clears this session across reload and preserves the account puzzle for later', async ({ browser, baseURL }) => {
  const accounts = new Map<string, Record<string, Slot>>([[first, {}], [second, {}]]);
  const phone = await device(browser, baseURL!, accounts, true);
  const page = phone.page;
  try {
    await page.evaluate(() => localStorage.setItem('sb-unrelated-auth-token', 'synthetic-other-project'));
    phone.disconnect();
    await button(page, 'New Game').click();
    await button(page, 'Start puzzle').click();
    await expect(cells(page)).toHaveCount(81);
    await enterNote(page, '4');
    await leave(page);
    await button(page, 'Profile, ' + shownAs(first)).click();
    await expect(page.getByText('Account save unavailable')).toBeVisible();
    await button(page, 'Sign out').click();
    await button(page, 'Sign out anyway').click();
    await expect(button(page, 'Sign in')).toBeVisible({ timeout: 25000 });
    expect(phone.refusedLogouts()).toBeGreaterThan(0);
    await page.reload();
    await expect(button(page, 'Sign in')).toBeVisible();
    await expect(button(page, 'Continue')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('sb-127-auth-token') === null)).toBe(true);
    expect(await page.evaluate(() => localStorage.getItem('sb-unrelated-auth-token'))).toBe('synthetic-other-project');
    await phone.reconnect();
    await page.evaluate((value) => localStorage.setItem('sb-127-auth-token', JSON.stringify(value)), session(first));
    await page.reload();
    await expect(button(page, 'Profile, ' + shownAs(first))).toBeVisible();
    await button(page, 'Continue').click();
    await expect(page.getByRole('button', { name: /notes 4/ })).toHaveCount(1);
    await expect.poll(() => accounts.get(first)?.['free:classic']?.revision).toBeGreaterThan(0);
  } finally {
    await phone.context.close();
  }
});
