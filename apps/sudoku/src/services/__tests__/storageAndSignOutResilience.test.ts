/**
 * Two "fails hard where it must fail soft" regressions in game-foundation:
 *  - a corrupt stored value made every read throw, which bricked boot / stats / resume;
 *  - sign-out silently kept the session when the server could not be reached (offline), so the
 *    user was signed back in on the next load.
 */

import { createSaveService, signOut, type SaveStorage } from '@cynnix-studios/game-foundation';

function makeStorage(initial: Record<string, string>): SaveStorage & { map: Map<string, string> } {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    map,
    async getItem(key: string) {
      return map.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      map.set(key, value);
    },
    async removeItem(key: string) {
      map.delete(key);
    },
  };
}

describe('saveService.local.read fails soft', () => {
  test('a corrupt (truncated) value reads as null and is dropped so the slot can self-heal', async () => {
    const storage = makeStorage({ 'cynnix.save.sudoku.main': '{"gameKey":"sudoku","data":{"v":1' });
    const service = createSaveService({ storage });

    await expect(service.local.read('sudoku', 'main')).resolves.toBeNull();
    expect(storage.map.has('cynnix.save.sudoku.main')).toBe(false);
  });

  test('unreadable storage reads as null instead of throwing', async () => {
    const service = createSaveService({
      storage: {
        async getItem() {
          throw new Error('SecurityError: storage is blocked');
        },
        async setItem() {
          throw new Error('SecurityError: storage is blocked');
        },
        async removeItem() {
          throw new Error('SecurityError: storage is blocked');
        },
      },
    });

    await expect(service.local.read('sudoku', 'settings')).resolves.toBeNull();
  });

  test('a valid value still round-trips', async () => {
    const storage = makeStorage({});
    const service = createSaveService({ storage });
    await service.local.write({ gameKey: 'sudoku', slot: 'main', data: { v: 1 } });
    await expect(service.local.read('sudoku', 'main')).resolves.toMatchObject({ data: { v: 1 } });
  });
});

describe('signOut always clears the local session', () => {
  function fakeClient(results: Array<{ error: unknown } | Error>) {
    const calls: Array<unknown> = [];
    let i = 0;
    const auth = {
      signOut: jest.fn(async (opts?: unknown) => {
        calls.push(opts);
        const result = results[i++] ?? { error: null };
        if (result instanceof Error) throw result;
        return result;
      }),
    };
    return { client: { auth } as never, auth, calls };
  }

  test('falls back to a local-scope sign-out when the server call fails (offline)', async () => {
    const { client, auth, calls } = fakeClient([{ error: { name: 'AuthRetryableFetchError' } }]);

    await signOut(client);

    expect(auth.signOut).toHaveBeenCalledTimes(2);
    expect(calls[1]).toEqual({ scope: 'local' });
  });

  test('falls back when the sign-out call throws outright', async () => {
    const { client, auth, calls } = fakeClient([new Error('Network request failed')]);

    await signOut(client);

    expect(auth.signOut).toHaveBeenCalledTimes(2);
    expect(calls[1]).toEqual({ scope: 'local' });
  });

  test('a successful sign-out does not make a second call', async () => {
    const { client, auth } = fakeClient([{ error: null }]);

    await signOut(client);

    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });
});
