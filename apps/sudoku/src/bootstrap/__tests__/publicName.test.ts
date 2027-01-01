/** The name a signed-in player sees on Home: kept on the device, and never given to another account. */

type Profile = { mode: string; userId?: string; email?: string | null; displayName?: string | null } | null;
const mockSaved = new Map<string, unknown>();
let mockStorageBlocked = false;
let mockProfile: Profile = null;

jest.mock('@cynnix-studios/game-foundation', () => ({
  createSaveService: () => ({
    local: {
      read: async (_game: string, slot: string) => {
        if (mockStorageBlocked) throw new Error('storage is blocked');
        return mockSaved.has(slot) ? { data: mockSaved.get(slot) } : null;
      },
      write: async ({ slot, data }: { slot: string; data: unknown }) => {
        if (mockStorageBlocked) throw new Error('storage is blocked');
        mockSaved.set(slot, data);
      },
      clear: async (_game: string, slot: string) => { mockSaved.delete(slot); },
    },
  }),
}));
jest.mock('../../state/usePlayerStore', () => ({
  usePlayerStore: { getState: () => ({ profile: mockProfile, setProfile: (next: Profile) => { mockProfile = next; } }) },
}));

const SLOT = 'last_signed_in_user_v1';
/** A fresh copy of the modules is a fresh start of the app: only what was saved is left. */
async function start() {
  jest.resetModules();
  return { ...(await import('../publicName')), ...(await import('../lastSignedInUser')) };
}
const signIn = (userId: string) => { mockProfile = { mode: 'supabase', userId, email: userId + '@example.com', displayName: 'Derived' }; };

beforeEach(() => {
  mockSaved.clear();
  mockStorageBlocked = false;
  mockProfile = null;
});

test('a confirmed name shows at once and is still known at the next start', async () => {
  const app = await start();
  signIn('a');
  await app.writeLastSignedInUser({ userId: 'a', email: 'a@example.com', fullName: 'Ana Cruz', publicName: null });
  await app.rememberPublicName('a', 'SudokuShark');
  expect(mockProfile).toMatchObject({ userId: 'a', displayName: 'SudokuShark' });

  const next = await start();
  expect(await next.recallPublicName('a')).toBe('SudokuShark');
  expect(await next.readLastSignedInUser()).toEqual({
    userId: 'a', email: 'a@example.com', fullName: 'Ana Cruz', publicName: 'SudokuShark',
  });
});

test('a name that arrives after another account signed in is not shown or saved for them', async () => {
  const app = await start();
  signIn('b');
  await app.writeLastSignedInUser({ userId: 'b', email: 'b@example.com', fullName: null, publicName: null });
  await app.rememberPublicName('a', 'SudokuShark');
  expect(mockProfile).toMatchObject({ userId: 'b', displayName: 'Derived' });
  expect(await app.recallPublicName('b')).toBeNull();
  expect(mockSaved.get(SLOT)).toMatchObject({ userId: 'b', publicName: null });
});

test('a guest never gets an account name, and signing out forgets the saved one', async () => {
  const app = await start();
  signIn('a');
  await app.writeLastSignedInUser({ userId: 'a', email: null, fullName: null, publicName: 'SudokuShark' });
  await app.clearLastSignedInUser();
  mockProfile = { mode: 'guest', displayName: 'Guest' };
  await app.rememberPublicName('a', 'SudokuShark');
  expect(mockProfile).toEqual({ mode: 'guest', displayName: 'Guest' });
  expect(await (await start()).recallPublicName('a')).toBeNull();
});

test('with storage blocked, the name still holds until the app closes', async () => {
  mockStorageBlocked = true;
  const app = await start();
  signIn('a');
  await app.rememberPublicName('a', 'SudokuShark');
  expect(mockProfile).toMatchObject({ displayName: 'SudokuShark' });
  expect(await app.recallPublicName('a')).toBe('SudokuShark');
});

test('a record saved before names were kept still restores the player offline', async () => {
  mockSaved.set(SLOT, { userId: 'a', email: 'a@example.com' });
  const app = await start();
  expect(await app.readLastSignedInUser()).toEqual({ userId: 'a', email: 'a@example.com', fullName: null, publicName: null });
  expect(await app.recallPublicName('a')).toBeNull();
});
