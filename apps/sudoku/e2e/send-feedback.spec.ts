import { expect, test, type Page, type Request } from '@playwright/test';

const KEY = '0123456789abcdef'.repeat(2);
const OWNER_KEY = 'fedcba9876543210'.repeat(2);
const DOT = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
/** The feedback screens lie over the page, which has an Undo and a Close of its own. */
const inFeedback = (page: Page, name: string | RegExp) => page.locator('[data-feedback="screen"]').getByRole('button', { name, exact: true });
const feedbackButton = (page: Page) => page.getByTestId('send-feedback');

type Item = { id: number; status: string; words: string; place: string; unread: boolean; replies: { kind: string; words: string; mine: boolean }[] };
type Sent = { p_ref: string; p_site: string; p_place: string; p_words: string; p_details: Record<string, unknown>; p_picture: { jpeg: string; small: string; mark: number[] | null } };

/**
 * Stands in for the database functions (supabase/migrations/0008 and 0009), as far as the app can tell.
 * The functions themselves are tested in supabase/tests/sudoku_feedback.sql.
 */
async function serveFeedback(page: Page) {
  const server = {
    items: [] as Item[],
    people: [{ id: 'a', name: 'Robin', email: null as string | null, owner: true, you: true }, { id: 'b', name: 'Alex', email: null as string | null, owner: false, you: false }],
    sent: [] as Sent[],
    asked: 0,
    /** With which key, or as which account. */
    askedBy: new Set<unknown>(),
    /** The owner added whoever is signed in. */
    byEmail: false,
    /** The link was taken away. */
    refuse: false,
    /** How many more times sending fails. */
    failures: 0,
  };
  const at = new Date().toISOString();
  const full = (item: Item) => ({ ...item, created_at: at, mine: true, by: 'Alex', site: 'test', small: DOT, picture: DOT, replies: item.replies.map((reply) => ({ ...reply, created_at: at, by: reply.mine ? 'Alex' : 'Claude' })) });
  const answers: Record<string, (args: Record<string, unknown>) => unknown> = {
    hello: ({ p_key }) => {
      if (p_key === null && !server.byEmail) return null;
      const unread = server.items.filter((item) => item.unread);
      const waiting = server.items.filter((item) => item.status === 'question' || item.status === 'testing').length;
      return { name: p_key === OWNER_KEY ? 'Robin' : 'Alex', owner: p_key === OWNER_KEY, first: p_key === null, unread: unread.length, newest: unread[unread.length - 1]?.id ?? null, waiting };
    },
    send: (args) => {
      server.sent.push(args as Sent);
      if (server.failures-- > 0) return undefined;
      server.items.push({ id: server.items.length + 1, status: 'new', words: String(args.p_words), place: String(args.p_place), unread: false, replies: [] });
      return { id: server.items.length };
    },
    list: () => server.items.map(full),
    item: ({ p_id }) => {
      const item = server.items.find(({ id }) => id === p_id)!;
      item.unread = false;
      return full(item);
    },
    reply: ({ p_id, p_say, p_words }) => {
      const item = server.items.find(({ id }) => id === p_id)!;
      item.status = p_say === 'good' ? 'good' : 'new';
      item.replies.push({ kind: String(p_say), words: String(p_words), mine: true });
      return { status: item.status };
    },
    people_list: () => server.people.map((person) => ({ ...person, opened_at: null, sent: 0 })),
    invite: ({ p_name, p_person, p_email }) => {
      const person = server.people.find(({ id }) => id === p_person) ?? { id: String(p_name), name: String(p_name), email: null, owner: false, you: false };
      if (server.people.some((other) => other !== person && (other.name === p_name || (p_email && other.email === p_email)))) return { code: 'PT409' };
      if (!p_person) server.people.push(person);
      if (p_email) person.email = String(p_email);
      return { id: person.id, name: person.name, email: person.email, key: p_email ? null : KEY };
    },
    remove: ({ p_person }) => {
      server.people = server.people.filter(({ id }) => id !== p_person);
      return { id: p_person };
    },
  };
  await page.route('**/rest/v1/rpc/sudoku_feedback_*', async (route) => {
    server.asked++;
    const name = new URL(route.request().url()).pathname.split('sudoku_feedback_')[1]!;
    const args = route.request().postDataJSON();
    server.askedBy.add(args.p_key ?? route.request().headers().authorization);
    const answer = server.refuse ? { code: 'PT403' } : answers[name]!(args);
    const refused = (answer as { code?: string } | null | undefined)?.code;
    await route.fulfill({
      status: refused ? Number(refused.slice(2)) : answer === undefined ? 500 : 200,
      headers: { 'access-control-allow-origin': '*' }, json: answer === undefined ? { message: 'broken' } : answer,
    });
  });
  return server;
}

async function openLink(page: Page, key = KEY) {
  await page.goto('/#feedback=' + key);
  await button(page, 'Got it').click();
  await expect(feedbackButton(page)).toBeVisible();
}

/** A made-up session, in this browser only. */
const signIn = (page: Page) => page.addInitScript(() => {
  if (sessionStorage.getItem('signed-in')) return;
  sessionStorage.setItem('signed-in', 'once');
  localStorage.setItem('sb-127-auth-token', JSON.stringify({
    access_token: 'synthetic', refresh_token: 'synthetic', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 86_400,
    user: { id: '00000000-0000-4000-a000-000000000001', email: 'alex@example.invalid', aud: 'authenticated', role: 'authenticated', user_metadata: {} },
  }));
});

async function startGame(page: Page) {
  await button(page, 'New Game').click();
  await button(page, 'Novice, level 1 of 6').click();
  await button(page, 'Start puzzle').click();
  await expect(page.getByLabel('Sudoku grid')).toBeVisible();
}

/** With a finger that still moves when it lifts, as a real one does. */
async function circle(page: Page) {
  const box = (await page.getByTestId('feedback-ink').boundingBox())!;
  const at = (turn: number) => ({ x: box.x + box.width * (0.5 + 0.2 * Math.cos(turn)), y: box.y + box.height * (0.4 + 0.1 * Math.sin(turn)) });
  const finger = await page.context().newCDPSession(page);
  await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(0)] });
  for (let step = 1; step <= 24; step++) await finger.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at((step / 24) * 2 * Math.PI)] });
  await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test.use({ viewport: { width: 412, height: 892 }, hasTouch: true });

test('a guest without a private link sees and loads nothing of it', async ({ page }) => {
  const server = await serveFeedback(page);
  const loaded: string[] = [];
  page.on('request', (request: Request) => loaded.push(request.url()));
  await page.goto('/');
  await startGame(page);
  await expect(feedbackButton(page)).toHaveCount(0);
  await button(page, 'Pause game').click();
  await expect(page.getByText('Paused', { exact: true })).toBeVisible();
  await expect(feedbackButton(page)).toHaveCount(0);
  expect(server.asked).toBe(0);
  // No code but the game's own.
  expect(loaded.filter((url) => url.includes('/_expo/static/js/') && !url.includes('/entry-'))).toEqual([]);
});

test('a private link leaves the address, stays on the device whoever is signed in, and never ends a game', async ({ page }) => {
  await serveFeedback(page);
  await signIn(page);
  await page.goto('/#feedback=' + KEY);
  await expect(button(page, 'Profile, Alex')).toBeAttached();
  await expect(page.getByRole('heading', { name: 'Hi Alex' })).toBeVisible();
  expect(page.url()).not.toContain('feedback');
  await page.evaluate(() => localStorage.removeItem('sb-127-auth-token'));
  await page.reload();
  await expect(button(page, 'Sign in')).toBeVisible();
  await expect(feedbackButton(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Hi Alex' })).toHaveCount(0);

  // The installed game can be open already when the link is tapped.
  await startGame(page);
  const cells = page.getByRole('button', { name: /^Cell row / });
  const before = await cells.evaluateAll((all) => all.map((cell) => cell.getAttribute('aria-label')));
  await page.evaluate((key) => { window.location.hash = '#feedback=' + key; }, KEY);
  await button(page, 'Got it').click();
  expect(page.url()).not.toContain('feedback');
  expect(await cells.evaluateAll((all) => all.map((cell) => cell.getAttribute('aria-label')))).toEqual(before);
});

test('by email: the button is there while they are signed in, with no link to open', async ({ page }) => {
  await page.clock.install();
  const server = await serveFeedback(page);
  const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await signIn(page);
  await page.goto('/');
  await expect(button(page, 'Profile, Alex')).toBeVisible();
  // Not on the list: one question, and no trace of it.
  await expect.poll(() => server.asked).toBe(1);
  await expect(feedbackButton(page)).toHaveCount(0);

  // The owner adds them while the game is open. It asks when they come back to it, now and then.
  server.byEmail = true;
  await comeBack();
  expect(server.asked).toBe(1);
  await page.clock.fastForward(5 * 60_000);
  await comeBack();
  await expect(page.getByRole('heading', { name: 'Hi Alex' })).toBeVisible();
  await button(page, 'Got it').click();
  await feedbackButton(page).click();
  await page.getByLabel('What should change?').fill('Brighter stars');
  await inFeedback(page, 'Send').click();
  await expect(page.getByTestId('feedback-sent')).toBeVisible();
  expect(server.sent.map(({ p_words }) => p_words)).toEqual(['Brighter stars']);
  expect([...server.askedBy]).toEqual(['Bearer synthetic']);

  await page.reload();
  await expect(feedbackButton(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Hi Alex' })).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem('sb-127-auth-token'));
  await page.reload();
  await expect(button(page, 'Sign in')).toBeVisible();
  await expect(feedbackButton(page)).toHaveCount(0);
});

test('circle it, say it, send it: the clock stands still and the board hears nothing', async ({ page }) => {
  await page.clock.install();
  const server = await serveFeedback(page);
  await openLink(page);
  await startGame(page);
  const clock = () => page.getByTestId('game-header').getByText(/^\d\d:\d\d$/).textContent();
  await page.clock.fastForward(65_000);
  await expect.poll(clock).toMatch(/^01:0\d$/);

  await page.getByRole('button', { name: /^Cell row .+, empty/ }).first().click();
  await feedbackButton(page).click();
  await expect(page.getByTestId('feedback-ink')).toBeVisible();
  await page.keyboard.press('5');
  await page.clock.fastForward(120_000);

  await inFeedback(page, 'Send').click();
  await expect(page.getByText('Circle something, or say what should change.')).toBeVisible();
  await circle(page);
  await inFeedback(page, 'Undo').tap();
  await expect(inFeedback(page, 'Undo')).toHaveCount(0);
  await page.keyboard.press('5');
  await page.getByLabel('What should change?').fill('Make these 5 bigger');
  await circle(page);
  await inFeedback(page, 'Send').tap();
  await expect(page.getByTestId('feedback-sent')).toBeVisible();

  const [sent] = server.sent;
  expect(sent).toMatchObject({ p_site: 'test', p_place: 'Classic Sudoku', p_words: 'Make these 5 bigger' });
  expect(sent!.p_details).toMatchObject({ picture: 'taken', look: 'default', game: { level: 'novice', status: 'paused' } });
  // Base64 of a JPEG's first bytes.
  expect(sent!.p_picture.jpeg).toMatch(/^\/9j\//);
  expect(sent!.p_picture.small).toMatch(/^\/9j\//);
  const [x, y, width, height] = sent!.p_picture.mark!;
  expect(Math.min(x!, y!)).toBeGreaterThan(0);
  expect(width!).toBeGreaterThan(200);
  expect(height!).toBeGreaterThan(200);

  // It closes by itself, and the game goes on where it was.
  await page.clock.fastForward(3_000);
  await expect(page.getByTestId('feedback-sent')).toHaveCount(0);
  expect(await clock()).toMatch(/^01:[01]\d$/);
  await expect(page.getByRole('button', { name: /, entered/ })).toHaveCount(0);
});

test('what could not be sent is still there, and sending again is the same one', async ({ page }) => {
  const server = await serveFeedback(page);
  server.failures = 1;
  await openLink(page);
  await feedbackButton(page).click();
  await expect(page.getByTestId('feedback-ink')).toBeVisible();
  await page.getByLabel('What should change?').fill('Brighter stars');
  await inFeedback(page, 'Send').click();
  await expect(page.getByText('Not sent. Try again.')).toBeVisible();
  await inFeedback(page, 'Send').click();
  await expect(page.getByTestId('feedback-sent')).toBeVisible();
  expect(server.sent.map(({ p_words }) => p_words)).toEqual(['Brighter stars', 'Brighter stars']);
  expect(server.sent[0]!.p_ref).toBe(server.sent[1]!.p_ref);
});

test('an answer puts a number on the button, and can be answered back', async ({ page }) => {
  const server = await serveFeedback(page);
  server.items.push({ id: 7, status: 'testing', words: 'Bigger notes', place: 'Killer', unread: true, replies: [{ kind: 'testing', words: 'They are bigger now.', mine: false }] });
  await openLink(page);
  await expect(page.getByTestId('feedback-unread')).toHaveText('1');
  await button(page, 'Send feedback, 1 answer to read').click();
  await button(page, '1 new answer').click();
  await expect(page.getByText('They are bigger now.')).toBeVisible();
  await expect(page.getByTestId('feedback-unread')).toHaveCount(0);

  await inFeedback(page, 'Not yet').click();
  await page.getByLabel('What’s still not right?').fill('Still small on my phone');
  await inFeedback(page, 'Send').click();
  await expect(page.getByText('Still small on my phone')).toBeVisible();
  await expect(page.getByText('Not done yet')).toBeVisible();

  server.items[0]!.status = 'testing';
  server.items[0]!.replies.push({ kind: 'testing', words: 'And now on phones too.', mine: false });
  await inFeedback(page, 'Back').click();
  await inFeedback(page, /^Earlier feedback/).click();
  await inFeedback(page, /^Bigger notes/).click();
  await inFeedback(page, 'Looks good').click();
  await expect(page.getByText('Waiting to go live')).toBeVisible();
  expect(server.items[0]!.replies.map(({ kind }) => kind)).toEqual(['testing', 'not_yet', 'testing', 'good']);
});

test('the owner adds people by email or with a private link, and takes it away again', async ({ page }) => {
  const server = await serveFeedback(page);
  // A long list on a small phone: a refusal and a new link have to show where the owner is looking.
  server.people.push(...Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, name: `Player ${i}`, email: `player${i}@example.invalid`, owner: false, you: false })));
  await page.setViewportSize({ width: 360, height: 640 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => { document.title = text; } } });
  });
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  const email = page.getByRole('textbox', { name: 'Email', exact: true });
  await openLink(page, OWNER_KEY);
  await button(page, 'Settings').click();
  await button(page, 'Feedback access').click();
  await button(page, 'Add person').click();
  await name.fill('Kim');
  await email.fill('kim@example');
  await expect(button(page, 'Add')).toBeDisabled();
  await email.fill('player1@example.invalid');
  await button(page, 'Add').click();
  await expect(page.getByText('Someone already has that name or email.')).toBeInViewport();
  await email.fill('kim@example.invalid');
  await button(page, 'Add').click();
  await button(page, 'Kim kim@example.invalid · Not signed in yet').click();
  await button(page, 'Change email').click();
  await email.fill('player1@example.invalid');
  await button(page, 'Save').click();
  await expect(page.getByText('Someone already has that email.')).toBeInViewport();
  await email.fill('kim.new@example.invalid');
  await button(page, 'Save').click();
  await expect(button(page, 'Kim kim.new@example.invalid · Not signed in yet')).toBeVisible();

  await button(page, 'Add person').click();
  await page.getByRole('tab', { name: 'Link' }).click();
  await name.fill('Sam');
  await button(page, 'Create link').click();
  await expect(page.getByText('Sam’s private link')).toBeInViewport();
  await button(page, 'Copy link').click();
  await expect(button(page, 'Link copied')).toBeVisible();
  expect(await page.title()).toBe(new URL(page.url()).origin + '/#feedback=' + KEY);
  await button(page, 'Done').click();

  await button(page, /^Sam/).click();
  await button(page, 'Remove').click();
  await button(page, 'Remove Sam').click();
  await expect(button(page, /^Sam/)).toHaveCount(0);
  expect(server.people.map((person) => person.name)).not.toContain('Sam');
});

test('other players do not get the owner’s screen, and a link that was taken away takes the button with it', async ({ page }) => {
  const server = await serveFeedback(page);
  await openLink(page);
  await button(page, 'Settings').click();
  await expect(button(page, /^How to play/)).toBeVisible();
  await expect(page.getByText('Feedback access')).toHaveCount(0);
  server.refuse = true;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(feedbackButton(page)).toHaveCount(0);
  await page.reload();
  await expect(button(page, 'Settings')).toBeVisible();
  await expect(feedbackButton(page)).toHaveCount(0);
});

test('with a keyboard: Tab stays inside, Escape goes back a step, and unsent words are asked about', async ({ page }) => {
  await serveFeedback(page);
  await openLink(page);
  await button(page, 'How to play').click();
  await feedbackButton(page).click();
  await expect(page.getByTestId('feedback-ink')).toBeVisible();
  // The lesson behind it keeps Tab to itself too. It has to let go.
  const reached = new Set<string>();
  for (let press = 0; press < 8; press++) {
    await page.keyboard.press('Tab');
    reached.add(await page.evaluate(() => {
      const element = document.activeElement;
      return element?.closest('[data-feedback="screen"]') ? element.getAttribute('aria-label') ?? element.textContent ?? '' : 'something behind it';
    }));
  }
  expect([...reached]).toEqual(expect.arrayContaining(['Close feedback', 'What should change?', 'Send', 'Earlier feedback']));
  expect(reached).not.toContain('something behind it');
  await page.getByLabel('What should change?').fill('Say more about notes');
  await inFeedback(page, 'Earlier feedback').click();
  await expect(page.getByText('Nothing yet')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('What should change?')).toHaveValue('Say more about notes');
  await page.keyboard.press('Escape');
  await expect(page.getByText('Discard this feedback?')).toBeVisible();
  // The question has the keyboard, not the words behind it.
  await expect(inFeedback(page, 'Cancel')).toBeFocused();
  await page.keyboard.type('x');
  await page.keyboard.press('Tab');
  await expect(button(page, 'Discard')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(inFeedback(page, 'Cancel')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Discard this feedback?')).toHaveCount(0);
  await expect(page.getByLabel('What should change?')).toHaveValue('Say more about notes');
  await inFeedback(page, 'Close feedback').click();
  await button(page, 'Discard').click();
  await expect(feedbackButton(page)).toBeFocused();
  // The lesson behind it never moved.
  await expect(page.getByText('Step 1 of 3', { exact: true })).toBeVisible();
});
