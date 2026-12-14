import { createTypedSupabaseClient, forgetSessionOnDevice } from '@cynnix-studios/supabase';

type Storage = {
  setItem(key: string, raw: string): Promise<void>;
  getItem(key: string): Promise<string | null>;
  removeItem(key: string): Promise<void>;
};
type Options = { auth: { storage: Storage; storageKey: string } };
const mockSignOut = jest.fn();
const mockGetSession = jest.fn();
let mockOptions: Options;

jest.mock('@supabase/supabase-js', () => ({
  createClient: (_url: string, _key: string, options: Options) => {
    mockOptions = options;
    return { auth: { signOut: mockSignOut, getSession: mockGetSession } };
  },
}));

const fake = { url: 'https://fixture.example.invalid', anonKey: 'synthetic-key' };
const account = JSON.stringify({ user: { id: 'test-player' } });

beforeEach(() => {
  mockSignOut.mockReset().mockResolvedValue({ error: null });
  mockGetSession.mockReset().mockResolvedValue({ data: { session: null }, error: null });
});

test('an explicitly forgotten in-memory session stays separate from another project and emits a local sign-out', async () => {
  const client = createTypedSupabaseClient(fake, { offlineSignOut: true });
  const { storage, storageKey } = mockOptions.auth;
  expect(storageKey).toBe('sb-fixture-auth-token');
  await storage.setItem(storageKey, account);
  await storage.setItem('sb-unrelated-auth-token', 'unrelated');
  await forgetSessionOnDevice(client, 'test-player');
  expect(await storage.getItem(storageKey)).toBeNull();
  expect(await storage.getItem('sb-unrelated-auth-token')).toBe('unrelated');
  expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' });
  expect(mockGetSession).toHaveBeenCalledTimes(1);
});

test('a changed account is left untouched even when an earlier sign-out was requested', async () => {
  const client = createTypedSupabaseClient(fake, { offlineSignOut: true });
  const { storage, storageKey } = mockOptions.auth;
  await storage.setItem(storageKey, account);
  await expect(forgetSessionOnDevice(client, 'other-player')).rejects.toThrow('changed');
  expect(await storage.getItem(storageKey)).toBe(account);
  expect(mockSignOut).not.toHaveBeenCalled();
});

test('the SDK must confirm it no longer has a session', async () => {
  const client = createTypedSupabaseClient(fake, { offlineSignOut: true });
  mockGetSession.mockResolvedValue({ data: { session: { user: { id: 'still-active' } } }, error: null });
  await expect(forgetSessionOnDevice(client, 'test-player')).rejects.toThrow('Could not confirm');
});

test('failed local removal cannot report success or clear a different application', async () => {
  const client = createTypedSupabaseClient(fake, { offlineSignOut: true });
  const { storage, storageKey } = mockOptions.auth;
  await storage.setItem(storageKey, account);
  jest.spyOn(storage, 'removeItem').mockResolvedValue(undefined);
  await expect(forgetSessionOnDevice(client, 'test-player')).rejects.toThrow('Could not clear');
  expect(await storage.getItem(storageKey)).toBe(account);
  expect(mockSignOut).not.toHaveBeenCalled();
});
