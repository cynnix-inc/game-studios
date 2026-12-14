const fetchMock = jest.fn();
const sessionMock = jest.fn();
jest.mock('../../state/usePlayerStore', () => ({ usePlayerStore: { getState: () => ({}) } }));
jest.mock('../auth', () => ({ getStoredAccessSession: () => sessionMock() }));
jest.mock('@cynnix-studios/game-foundation', () => ({
  fetchWithTimeout: (...args: unknown[]) => fetchMock(...args),
}));
jest.mock('@cynnix-studios/supabase', () => ({
  getSupabasePublicEnv: () => ({ url: 'https://test.invalid', anonKey: 'test' }),
}));
import { pullSave, pushSave } from '../sync';
import { setAccountOwner } from '../accountScope';

const original = process.env.EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL;
beforeEach(() => {
  process.env.EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL = 'https://test.invalid/functions';
  setAccountOwner('A');
  sessionMock.mockReset().mockResolvedValue({ userId: 'A', token: 'test-A' });
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => [{ data: { test: true } }] });
});
afterEach(() => {
  if (original === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL;
  else process.env.EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL = original;
  setAccountOwner(null);
});

test('account settings pull and push use the same verified user and bound token', async () => {
  expect(await pullSave('settings', 'A')).toEqual({ ok: true, data: { test: true } });
  expect(await pushSave('settings', { test: true }, 'A')).toEqual({ ok: true, applied: true });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  for (const [, init] of fetchMock.mock.calls) expect(init.headers.authorization).toBe('Bearer test-A');
});

test('a different session cannot be used to send A’s settings or to read another player’s settings', async () => {
  sessionMock.mockResolvedValue({ userId: 'B', token: 'test-B' });
  expect(await pullSave('settings', 'A')).toMatchObject({ ok: false });
  expect(await pushSave('settings', {}, 'A')).toMatchObject({ applied: false });
  expect(fetchMock).not.toHaveBeenCalled();
});

test('changing accounts during the token lookup prevents even the upload attempt', async () => {
  sessionMock.mockImplementationOnce(async () => {
    setAccountOwner('B');
    return { userId: 'A', token: 'test-A' };
  });
  expect(await pushSave('settings', {}, 'A')).toMatchObject({ applied: false });
  expect(fetchMock).not.toHaveBeenCalled();
});
