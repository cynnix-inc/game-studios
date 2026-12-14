/**
 * Leaderboard rename service. The name shown on public boards is the players.display_name row
 * (copied into daily_runs on each submission); this service is the only client-side writer.
 */

jest.mock('@cynnix-studios/game-foundation', () => ({
  fetchWithTimeout: jest.fn(),
}));

jest.mock('@cynnix-studios/supabase', () => ({
  getSupabasePublicEnv: () => ({ url: 'https://example.supabase.co', anonKey: 'anon-key' }),
}));

jest.mock('../backendConfig', () => ({
  isSupabaseConfigured: jest.fn(() => true),
}));

jest.mock('../auth', () => ({
  getAccessToken: jest.fn(async () => 'test-token'),
  getSessionIdentity: jest.fn(async () => null),
}));

import { fetchWithTimeout } from '@cynnix-studios/game-foundation';

import { getAccessToken, getSessionIdentity } from '../auth';
import {
  DISPLAY_NAME_MAX_LENGTH,
  deriveDefaultLeaderboardName,
  ensureDefaultLeaderboardName,
  getMyLeaderboardName,
  isAutoAssignedName,
  normalizeDisplayName,
  previewLeaderboardName,
  setMyLeaderboardName,
} from '../leaderboardName';

const mockedFetch = fetchWithTimeout as unknown as jest.Mock;
const mockedGetAccessToken = getAccessToken as unknown as jest.Mock;
const mockedGetSessionIdentity = getSessionIdentity as unknown as jest.Mock;

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

beforeEach(() => {
  mockedFetch.mockReset();
  mockedGetAccessToken.mockReset();
  mockedGetAccessToken.mockResolvedValue('test-token');
  mockedGetSessionIdentity.mockReset();
  mockedGetSessionIdentity.mockResolvedValue(null);
});

describe('isAutoAssignedName', () => {
  test('server-invented names count as auto-assigned; chosen names do not', () => {
    expect(isAutoAssignedName('Player-397A')).toBe(true);
    expect(isAutoAssignedName('Player')).toBe(true);
    expect(isAutoAssignedName(null)).toBe(true);
    expect(isAutoAssignedName('Neil')).toBe(false);
    expect(isAutoAssignedName('Player-neil')).toBe(false); // lowercase suffix = typed by a human
  });
});

describe('deriveDefaultLeaderboardName', () => {
  test('full name becomes "First L"', () => {
    expect(deriveDefaultLeaderboardName({ fullName: 'Neil Groulx' })).toBe('Neil G');
    expect(deriveDefaultLeaderboardName({ fullName: '  Ana  de la Cruz ' })).toBe('Ana C');
    expect(deriveDefaultLeaderboardName({ fullName: 'Prince' })).toBe('Prince');
  });

  test('falls back to a prettified email local part', () => {
    expect(deriveDefaultLeaderboardName({ email: 'xluorg@gmail.com' })).toBe('Xluorg');
    expect(deriveDefaultLeaderboardName({ email: 'neil.g+test@cynnix.com' })).toBe('Neil G');
  });

  test('returns null when nothing derivable fits', () => {
    expect(deriveDefaultLeaderboardName({})).toBeNull();
    expect(deriveDefaultLeaderboardName({ email: 'x@y.z' })).toBeNull(); // "X" is too short
  });
});

describe('normalizeDisplayName', () => {
  test('trims and collapses whitespace', () => {
    expect(normalizeDisplayName('  Neil   G  ')).toEqual({ ok: true, value: 'Neil G' });
  });

  test('rejects too-short and too-long names by their cleaned length', () => {
    expect(normalizeDisplayName(' N ')).toEqual({ ok: false, reason: 'too_short' });
    expect(normalizeDisplayName('x'.repeat(DISPLAY_NAME_MAX_LENGTH + 1))).toEqual({ ok: false, reason: 'too_long' });
    // Whitespace padding does not rescue an over-long cleaned value, nor fail a fitting one.
    expect(normalizeDisplayName(`  ${'x'.repeat(DISPLAY_NAME_MAX_LENGTH)}  `)).toEqual({
      ok: true,
      value: 'x'.repeat(DISPLAY_NAME_MAX_LENGTH),
    });
  });
});

describe('getMyLeaderboardName', () => {
  test('signed out -> not_authenticated', async () => {
    mockedGetAccessToken.mockResolvedValue(null);
    const res = await getMyLeaderboardName();
    expect(res).toEqual({ ok: false, error: expect.objectContaining({ code: 'not_authenticated' }) });
  });

  test('no players row -> playerId null (no ranked score submitted yet)', async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse(200, { id: 'user-1' })) // /auth/v1/user
      .mockResolvedValueOnce(jsonResponse(200, [])); // players select
    const res = await getMyLeaderboardName();
    expect(res).toEqual({ ok: true, playerId: null, name: null });
  });

  test('existing row -> id and name', async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse(200, { id: 'user-1' }))
      .mockResolvedValueOnce(jsonResponse(200, [{ id: 'player-1', display_name: 'Player-397A' }]));
    const res = await getMyLeaderboardName();
    expect(res).toEqual({ ok: true, playerId: 'player-1', name: 'Player-397A' });
  });
});

describe('previewLeaderboardName', () => {
  test('shows the current custom name with read-only requests', async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse(200, { id: 'u' }))
      .mockResolvedValueOnce(jsonResponse(200, [{ id: 'p', display_name: 'Cobalt' }]));
    expect(await previewLeaderboardName('u')).toBe('Public name · Cobalt');
    expect(mockedFetch.mock.calls.map((call) => call[1].method)).toEqual(['GET', 'GET']);
  });

  test('labels a new account default as provisional', async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse(200, { id: 'u' })).mockResolvedValueOnce(jsonResponse(200, []));
    mockedGetSessionIdentity.mockResolvedValueOnce({ userId: 'u', fullName: 'Jamie Doe' });
    expect(await previewLeaderboardName('u')).toBe('Expected public name · Jamie D');
    expect(mockedFetch).toHaveBeenCalledTimes(2);
  });

  test('never previews or sets a name across a change of account', async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse(200, { id: 'u' })).mockResolvedValueOnce(jsonResponse(200, []));
    mockedGetSessionIdentity.mockResolvedValueOnce({ userId: 'other', fullName: 'Other Person' });
    expect(await previewLeaderboardName('u')).toBeNull();
    mockedFetch.mockResolvedValueOnce(jsonResponse(200, { id: 'other' }));
    expect(await ensureDefaultLeaderboardName('u')).toEqual({ applied: false, reason: 'error' });
    mockedFetch.mockResolvedValueOnce(jsonResponse(200, { id: 'other' }));
    expect(await setMyLeaderboardName('Alice', 'u')).toMatchObject({ ok: false, error: { code: 'account_changed' } });
    expect(mockedFetch.mock.calls.every((call) => call[1].method === 'GET')).toBe(true);
  });
});

describe('setMyLeaderboardName', () => {
  function queueHappyPathUntilPlayersPatch() {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse(200, { id: 'user-1' })) // /auth/v1/user
      .mockResolvedValueOnce(jsonResponse(200, [{ id: 'player-1', display_name: 'Player-397A' }])); // players select
  }

  test('rejects an invalid name before any network call', async () => {
    const res = await setMyLeaderboardName(' x ');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('too_short');
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  test('renames and reports retroApplied=true when the snapshot update is accepted', async () => {
    queueHappyPathUntilPlayersPatch();
    mockedFetch
      .mockResolvedValueOnce(jsonResponse(200, [{ display_name: 'Neil' }])) // players PATCH
      .mockResolvedValueOnce(jsonResponse(204, null)); // daily_runs PATCH
    const res = await setMyLeaderboardName('  Neil ');
    expect(res).toEqual({ ok: true, name: 'Neil', retroApplied: true });

    const patchCall = mockedFetch.mock.calls[2]!;
    expect(String(patchCall[0])).toContain('/rest/v1/players');
    expect(patchCall[1].method).toBe('PATCH');
    expect(JSON.parse(patchCall[1].body as string)).toEqual({ display_name: 'Neil' });

    const retroCall = mockedFetch.mock.calls[3]!;
    expect(String(retroCall[0])).toContain('/rest/v1/daily_runs');
    expect(String(retroCall[0])).toContain('player_id=eq.player-1');
  });

  test('rename still succeeds when the snapshot update is refused (migration 0006 not applied)', async () => {
    queueHappyPathUntilPlayersPatch();
    mockedFetch
      .mockResolvedValueOnce(jsonResponse(200, [{ display_name: 'Neil' }])) // players PATCH
      .mockResolvedValueOnce(jsonResponse(403, { message: 'permission denied' })); // daily_runs PATCH refused
    const res = await setMyLeaderboardName('Neil');
    expect(res).toEqual({ ok: true, name: 'Neil', retroApplied: false });
  });

  test('refuses when there is no players row yet', async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse(200, { id: 'user-1' }))
      .mockResolvedValueOnce(jsonResponse(200, []));
    const res = await setMyLeaderboardName('Neil');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('no_player_row');
    // Never attempts the PATCHes without a row to rename.
    expect(mockedFetch).toHaveBeenCalledTimes(2);
  });

  test('a failed players PATCH is an error, not a silent success', async () => {
    queueHappyPathUntilPlayersPatch();
    mockedFetch.mockResolvedValueOnce(jsonResponse(500, { message: 'boom' }));
    const res = await setMyLeaderboardName('Neil');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('http_500');
  });
});

describe('ensureDefaultLeaderboardName', () => {
  test('replaces a server pseudonym with the derived name', async () => {
    mockedGetSessionIdentity.mockResolvedValue({ email: 'xluorg@gmail.com', fullName: null });
    mockedFetch
      .mockResolvedValueOnce(jsonResponse(200, { id: 'user-1' })) // get: /auth/v1/user
      .mockResolvedValueOnce(jsonResponse(200, [{ id: 'player-1', display_name: 'Player-397A' }])) // get: players
      .mockResolvedValueOnce(jsonResponse(200, { id: 'user-1' })) // set: /auth/v1/user
      .mockResolvedValueOnce(jsonResponse(200, [{ id: 'player-1', display_name: 'Player-397A' }])) // set: players re-read
      .mockResolvedValueOnce(jsonResponse(200, [{ display_name: 'Xluorg' }])) // players PATCH
      .mockResolvedValueOnce(jsonResponse(204, null)); // daily_runs PATCH
    const res = await ensureDefaultLeaderboardName();
    expect(res).toEqual({ applied: true, name: 'Xluorg' });
  });

  test('never overwrites a name the player chose', async () => {
    mockedGetSessionIdentity.mockResolvedValue({ email: 'xluorg@gmail.com', fullName: 'Neil Groulx' });
    mockedFetch
      .mockResolvedValueOnce(jsonResponse(200, { id: 'user-1' }))
      .mockResolvedValueOnce(jsonResponse(200, [{ id: 'player-1', display_name: 'SudokuShark' }]));
    const res = await ensureDefaultLeaderboardName();
    expect(res).toEqual({ applied: false, reason: 'kept_custom', name: 'SudokuShark' });
    expect(mockedFetch).toHaveBeenCalledTimes(2); // no PATCH attempted
  });

  test('keeps the pseudonym when nothing is derivable', async () => {
    mockedGetSessionIdentity.mockResolvedValue(null);
    mockedFetch
      .mockResolvedValueOnce(jsonResponse(200, { id: 'user-1' }))
      .mockResolvedValueOnce(jsonResponse(200, [{ id: 'player-1', display_name: 'Player-397A' }]));
    const res = await ensureDefaultLeaderboardName();
    expect(res).toEqual({ applied: false, reason: 'nothing_derivable', name: 'Player-397A' });
  });

  test('no players row -> reported, nothing written', async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse(200, { id: 'user-1' }))
      .mockResolvedValueOnce(jsonResponse(200, []));
    const res = await ensureDefaultLeaderboardName();
    expect(res).toEqual({ applied: false, reason: 'no_player_row' });
  });
});
