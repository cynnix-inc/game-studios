const mockGetSession = jest.fn();

jest.mock('@cynnix-studios/supabase', () => ({
  createTypedSupabaseClient: () => ({ auth: { getSession: mockGetSession } }),
  getSupabasePublicEnv: () => ({ url: 'https://example.supabase.co', anonKey: 'anon-key' }),
}));

jest.mock('@cynnix-studios/game-foundation', () => ({
  ...jest.requireActual('@cynnix-studios/game-foundation'),
  fetchWithTimeout: jest.fn(),
}));

import { fetchWithTimeout } from '@cynnix-studios/game-foundation';
import { GET_SESSION_TIMEOUT_MS, getAccessSession, getAccessToken, getSessionIdentity } from '../auth';
import { getDailyAroundYou } from '../leaderboard';

const mockedFetch = fetchWithTimeout as unknown as jest.Mock;
const day = { utcDate: '2026-08-10', tab: 'score' as const, window: 0 };
const owner = { ...day, expectedUserId: 'account-A' };
const originalOverride = process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN;

function session(id: string) {
  return {
    data: { session: {
      access_token: 'token-' + id,
      user: { id, email: 'test@example.org', user_metadata: { full_name: 'Test Player' } },
    } },
    error: null,
  };
}

function response(data: unknown) {
  return { ok: true, status: 200, json: async () => data };
}

beforeEach(() => {
  delete process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN;
  mockedFetch.mockReset();
  mockGetSession.mockReset().mockResolvedValue(session('account-A'));
});

afterEach(() => {
  jest.useRealTimers();
  if (originalOverride === undefined) delete process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN;
  else process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN = originalOverride;
});

test('one session read supplies both the token and account identifier', async () => {
  mockGetSession.mockResolvedValueOnce(session('account-A')).mockResolvedValue(session('account-B'));
  expect(await getAccessSession()).toEqual({ token: 'token-account-A', userId: 'account-A' });
  expect(mockGetSession).toHaveBeenCalledTimes(1);
  expect(await getSessionIdentity()).toEqual({ email: 'test@example.org', fullName: 'Test Player', userId: 'account-B' });
  expect(await getAccessToken()).toBe('token-account-B');
});

test('a wedged session read times out without an identity or token', async () => {
  jest.useFakeTimers();
  mockGetSession.mockReturnValue(new Promise(() => {}));
  const pending = getAccessSession();
  jest.advanceTimersByTime(GET_SESSION_TIMEOUT_MS);
  await expect(pending).resolves.toBeNull();
});

test('a failed session read leaves the token-only client and the paired reader signed out', async () => {
  mockGetSession.mockRejectedValue(new Error('offline'));
  await expect(getAccessSession()).resolves.toBeNull();
  await expect(getAccessToken()).resolves.toBeNull();
});

test('the token-only test override cannot authorize an account-specific lookup', async () => {
  process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN = 'test-only-token';
  expect(await getAccessToken()).toBe('test-only-token');
  expect(await getDailyAroundYou(owner)).toMatchObject({ ok: false, error: { code: 'account_changed' } });
  expect(mockedFetch).not.toHaveBeenCalled();
});

test('a changed session stops a completion rank lookup before the first request', async () => {
  mockGetSession.mockResolvedValue(session('account-B'));
  expect(await getDailyAroundYou(owner)).toMatchObject({ ok: false, error: { code: 'account_changed' } });
  expect(mockedFetch).not.toHaveBeenCalled();
});

test('a different server identity stops the lookup before any player data is read', async () => {
  mockedFetch.mockResolvedValueOnce(response({ id: 'account-B' }));
  expect(await getDailyAroundYou(owner)).toMatchObject({ ok: false, error: { code: 'account_changed' } });
  expect(mockedFetch).toHaveBeenCalledTimes(1);
});

test.each([owner, day])('a matching session can read the ranking, including ordinary leaderboard visits', async (request) => {
  const row = { rank: 2, player_id: 'player-A' };
  mockedFetch.mockResolvedValueOnce(response({ id: 'account-A' }))
    .mockResolvedValueOnce(response([{ id: 'player-A' }]))
    .mockResolvedValueOnce(response([row]))
    .mockResolvedValueOnce(response([row]));
  expect(await getDailyAroundYou(request)).toEqual({ ok: true, rows: [row], mePlayerId: 'player-A' });
  expect(mockGetSession).toHaveBeenCalledTimes(1);
  for (const [, init] of mockedFetch.mock.calls) expect(init.headers.authorization).toBe('Bearer token-account-A');
});
