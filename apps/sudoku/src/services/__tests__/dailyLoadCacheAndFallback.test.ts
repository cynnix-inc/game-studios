const mockStore = new Map<string, unknown>();
// Declared out here so they survive `jest.resetModules()` (the factories below re-run, but they
// keep handing back these same mocks, which is what the assertions look at).
const mockedManifest = jest.fn();
const mockedFetch = jest.fn();

jest.mock('@cynnix-studios/game-foundation/http', () => ({
  fetchJsonWithEtagCache: mockedManifest,
}));

jest.mock('@cynnix-studios/game-foundation', () => ({
  createSaveService: () => ({
    local: {
      read: async (gameKey: string, slot: string) => {
        const v = mockStore.get(`${gameKey}:${slot}`);
        return v === undefined ? null : { data: v };
      },
      write: async (args: { gameKey: string; slot: string; data: unknown }) => {
        mockStore.set(`${args.gameKey}:${args.slot}`, args.data);
      },
      clear: async (gameKey: string, slot: string) => {
        mockStore.delete(`${gameKey}:${slot}`);
      },
    },
  }),
  fetchWithTimeout: mockedFetch,
}));

const VALID_PUZZLE = [
  5, 3, 0, 0, 7, 0, 0, 0, 0,
  6, 0, 0, 1, 9, 5, 0, 0, 0,
  0, 9, 8, 0, 0, 0, 0, 6, 0,
  8, 0, 0, 0, 6, 0, 0, 0, 3,
  4, 0, 0, 8, 0, 3, 0, 0, 1,
  7, 0, 0, 0, 2, 0, 0, 0, 6,
  0, 6, 0, 0, 0, 0, 2, 8, 0,
  0, 0, 0, 4, 1, 9, 0, 0, 5,
  0, 0, 0, 0, 8, 0, 0, 7, 9,
];

const VALID_SOLUTION = [
  5, 3, 4, 6, 7, 8, 9, 1, 2,
  6, 7, 2, 1, 9, 5, 3, 4, 8,
  1, 9, 8, 3, 4, 2, 5, 6, 7,
  8, 5, 9, 7, 6, 1, 4, 2, 3,
  4, 2, 6, 8, 5, 3, 7, 9, 1,
  7, 1, 3, 9, 2, 4, 8, 5, 6,
  9, 6, 1, 5, 3, 7, 2, 8, 4,
  2, 8, 7, 4, 1, 9, 6, 3, 5,
  3, 4, 5, 2, 8, 6, 1, 7, 9,
];

const DATE_KEY = '2025-12-23';

function payloadFor(dateKey: string) {
  return {
    schema_version: 1,
    date_key: dateKey,
    difficulty: 'novice',
    puzzle: VALID_PUZZLE,
    solution: VALID_SOLUTION,
  };
}

function setGlobal(key: string, value: unknown): () => void {
  const prev = (globalThis as unknown as Record<string, unknown>)[key];
  (globalThis as unknown as Record<string, unknown>)[key] = value;
  return () => {
    (globalThis as unknown as Record<string, unknown>)[key] = prev;
  };
}

/** Fresh module instance so the in-flight/warm bookkeeping does not leak between tests. */
async function loadDailyModule(): Promise<typeof import('../daily')> {
  jest.resetModules();
  return (await import('../daily')) as typeof import('../daily');
}

describe('loadDailyByDateKey', () => {
  const restores: Array<() => void> = [];

  beforeEach(() => {
    mockStore.clear();
    mockedManifest.mockReset();
    mockedFetch.mockReset();
    mockedFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => payloadFor(DATE_KEY),
    });
  });

  afterEach(() => {
    while (restores.length > 0) restores.pop()?.();
    delete process.env.EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL;
  });

  test('one index provides the level of every released puzzle without downloading boards', async () => {
    process.env.EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL = 'https://cdn.test/daily';
    mockedManifest.mockResolvedValue({
      ok: true,
      json: { schema_version: 1, entries: [
        { date_key: '2025-10-01', url: 'archive.json', difficulty: 'fiendish' },
        { date_key: DATE_KEY, url: 'today.json', difficulty: 'skilled' },
        { date_key: '2025-12-24', url: 'future.json', difficulty: 'ultimate' },
      ] },
    });
    const daily = await loadDailyModule();
    expect(await daily.loadDailyDifficulties(DATE_KEY)).toEqual({ '2025-10-01': 'fiendish', [DATE_KEY]: 'skilled' });
    expect(mockedManifest).toHaveBeenCalledTimes(1);
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  test('cached levels survive offline, and an unrecognized label never becomes an indicator', async () => {
    process.env.EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL = 'https://cdn.test/daily';
    mockStore.set('sudoku:daily:manifest', {
      etag: 'saved',
      json: { schema_version: 1, entries: [
        { date_key: '2025-12-20', url: 'unknown.json', difficulty: 'oops' },
        { date_key: '2025-12-21', url: 'legacy.json' },
        { date_key: '2025-12-22', url: 'yesterday.json', difficulty: 'ultimate' },
        { date_key: DATE_KEY, url: 'today.json', difficulty: 'advanced' },
      ] },
    });
    const daily = await loadDailyModule();
    expect(await daily.loadDailyDifficulties(DATE_KEY)).toEqual({ '2025-12-22': 'ultimate', [DATE_KEY]: 'advanced' });
    expect(mockedManifest).not.toHaveBeenCalled();
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  test('an unavailable index can still show today’s locally cached level', async () => {
    process.env.EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL = 'https://cdn.test/daily';
    mockedManifest.mockResolvedValue({ ok: false, error: { code: 'NETWORK_ERROR' } });
    mockStore.set(`sudoku:daily:${DATE_KEY}`, payloadFor(DATE_KEY));
    const daily = await loadDailyModule();
    expect(await daily.loadDailyDifficulties(DATE_KEY)).toEqual({ [DATE_KEY]: 'novice' });
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  // F22: a cached day must not go back to the network.
  test('a cached day is served from cache without touching the network', async () => {
    mockStore.set(`sudoku:daily:${DATE_KEY}`, payloadFor(DATE_KEY));
    const daily = await loadDailyModule();

    const res = await daily.loadDailyByDateKey(DATE_KEY);

    expect(res.ok).toBe(true);
    if (res.ok) expect(res.source).toBe('cache');
    expect(mockedManifest).not.toHaveBeenCalled();
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  // F22: three prefetch workers asking for the same day fired three identical downloads.
  test('concurrent requests for the same day share one download', async () => {
    process.env.EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL = 'https://cdn.test/daily';
    mockedManifest.mockResolvedValue({
      ok: true,
      json: { schema_version: 1, entries: [{ date_key: DATE_KEY, url: `daily/${DATE_KEY}.json` }] },
    });
    const daily = await loadDailyModule();

    const [a, b] = await Promise.all([daily.loadDailyByDateKey(DATE_KEY), daily.loadDailyByDateKey(DATE_KEY)]);

    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(mockedManifest).toHaveBeenCalledTimes(1);
  });

  // F55: a CDN manifest that has not picked up today yet must not block the same-origin fallback.
  test('a manifest without the requested day falls through to the next base', async () => {
    process.env.EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL = 'https://cdn.test/daily';
    restores.push(setGlobal('window', { location: { origin: 'https://sudoku.test' } }));
    restores.push(setGlobal('document', {}));

    // Primary base: manifest fetched fine, but it is stale and has no entry for the day.
    mockedManifest.mockResolvedValueOnce({
      ok: true,
      json: { schema_version: 1, entries: [{ date_key: '2025-12-22', url: 'daily/2025-12-22.json' }] },
    });
    // Same-origin fallback already has it.
    mockedManifest.mockResolvedValueOnce({
      ok: true,
      json: { schema_version: 1, entries: [{ date_key: DATE_KEY, url: `daily/${DATE_KEY}.json` }] },
    });

    const daily = await loadDailyModule();
    const res = await daily.loadDailyByDateKey(DATE_KEY);

    expect(res.ok).toBe(true);
    if (res.ok) expect(res.payload.date_key).toBe(DATE_KEY);
    expect(mockedManifest).toHaveBeenCalledTimes(2);
  });

  test('a day missing from every manifest still reports invalid_remote_payload', async () => {
    process.env.EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL = 'https://cdn.test/daily';
    mockedManifest.mockResolvedValue({
      ok: true,
      json: { schema_version: 1, entries: [{ date_key: '2025-12-22', url: 'daily/2025-12-22.json' }] },
    });

    const daily = await loadDailyModule();
    const res = await daily.loadDailyByDateKey(DATE_KEY);

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('invalid_remote_payload');
  });

  test('a web app with the old July 13 index can play July 6 directly and cache the correct board', async () => {
    restores.push(setGlobal('window', { location: { origin: 'https://sudoku.test' } }));
    restores.push(setGlobal('document', {}));
    jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 12));
    mockedManifest.mockResolvedValue({
      ok: true,
      json: { schema_version: 1, entries: [{ date_key: '2026-07-13', url: 'daily/2026-07-13.json' }] },
    });
    const key = '2026-07-06';
    const board = payloadFor(key);
    mockedFetch.mockResolvedValue({ ok: true, json: async () => board });
    const daily = await loadDailyModule();

    await expect(daily.loadDailyByDateKey(key)).resolves.toEqual({ ok: true, payload: board, source: 'remote' });
    expect(mockedFetch.mock.calls[0]?.[0]).toBe('https://sudoku.test/puzzles/daily/daily/2026-07-06.json');
    expect(mockStore.get(`sudoku:daily:${key}`)).toEqual(board);
  });

  test.each(['2026-07-05', '2026-12-13', '2026-08-01/other'])(
    'the stale-index fallback never invents an archive path for %s',
    async (key) => {
      restores.push(setGlobal('window', { location: { origin: 'https://sudoku.test' } }));
      restores.push(setGlobal('document', {}));
      jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 12));
      mockedManifest.mockResolvedValue({ ok: true, json: { schema_version: 1, entries: [] } });
      const daily = await loadDailyModule();
      await expect(daily.loadDailyByDateKey(key)).resolves.toEqual({ ok: false, reason: 'invalid_remote_payload' });
      expect(mockedFetch).not.toHaveBeenCalled();
    },
  );

  test('a structurally valid puzzle for the wrong date is never installed or cached', async () => {
    process.env.EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL = 'https://cdn.test/daily';
    const key = '2026-07-06';
    mockStore.set(`sudoku:daily:${key}`, payloadFor('2026-07-07'));
    mockedManifest.mockResolvedValue({
      ok: true,
      json: { schema_version: 1, entries: [{ date_key: key, url: 'daily/2026-07-06.json' }] },
    });
    const daily = await loadDailyModule();
    await expect(daily.loadDailyByDateKey(key)).resolves.toEqual({ ok: false, reason: 'invalid_remote_payload' });
    expect(mockedFetch).toHaveBeenCalledTimes(1);
    expect(mockStore.has(`sudoku:daily:${DATE_KEY}`)).toBe(false);
  });

  test.each([
    [{ ok: false, status: 404 }, 'invalid_remote_payload'],
    [{ ok: true, status: 200, json: async () => { throw new SyntaxError('HTML response'); } }, 'invalid_remote_payload'],
    [{ ok: false, status: 503 }, 'offline'],
  ] as const)('distinguishes missing or invalid puzzle data from a network failure (%j)', async (response, reason) => {
    process.env.EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL = 'https://cdn.test/daily';
    mockedManifest.mockResolvedValue({
      ok: true,
      json: { schema_version: 1, entries: [{ date_key: DATE_KEY, url: `daily/${DATE_KEY}.json` }] },
    });
    mockedFetch.mockResolvedValue(response);
    const daily = await loadDailyModule();
    await expect(daily.loadDailyByDateKey(DATE_KEY)).resolves.toEqual({ ok: false, reason });
    expect(mockStore.has(`sudoku:daily:${DATE_KEY}`)).toBe(false);
  });
});
