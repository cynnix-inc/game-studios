import { getLastNUtcDateKeys } from '@cynnix-studios/sudoku-core';

const mockStore = new Map<string, unknown>();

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
  fetchWithTimeout: jest.fn(),
}));

jest.mock('../auth', () => ({
  getAccessToken: jest.fn(async () => 'test-token'),
}));

import { fetchWithTimeout } from '@cynnix-studios/game-foundation';

import {
  enqueuePendingDailySubmission,
  flushPendingDailySubmissions,
  isRankableUtcDate,
  submitDailyRun,
} from '../leaderboard';

const PENDING_KEY = 'sudoku:pending_daily_submissions';

type PendingMap = { byUtcDate: Record<string, { utc_date: string; client_submission_id: string }> };

function readPending(): PendingMap['byUtcDate'] {
  const raw = mockStore.get(PENDING_KEY) as PendingMap | undefined;
  return raw?.byUtcDate ?? {};
}

function submission(utcDate: string, clientSubmissionId: string) {
  return {
    utc_date: utcDate,
    raw_time_ms: 123_000,
    mistakes_count: 1,
    hint_breakdown: {},
    client_submission_id: clientSubmissionId,
  };
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

const mockedFetch = fetchWithTimeout as unknown as jest.Mock;

const [TODAY, YESTERDAY] = getLastNUtcDateKeys(Date.now(), 2) as [string, string];
const ARCHIVE_DAY = getLastNUtcDateKeys(Date.now(), 6)[5] as string;

describe('pending daily submissions queue', () => {
  const savedFunctionsUrl = process.env.EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL;

  beforeEach(() => {
    mockStore.clear();
    mockedFetch.mockReset();
    process.env.EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL = 'https://functions.test';
  });

  afterAll(() => {
    if (savedFunctionsUrl == null) delete process.env.EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL;
    else process.env.EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL = savedFunctionsUrl;
  });

  test('the rankable window matches the server: today and yesterday only', () => {
    expect(isRankableUtcDate(TODAY)).toBe(true);
    expect(isRankableUtcDate(YESTERDAY)).toBe(true);
    expect(isRankableUtcDate(ARCHIVE_DAY)).toBe(false);
  });

  // F28: the flush used to write back its pre-flush snapshot, deleting anything queued while it
  // was waiting on the network. A daily is only submitted on its first completion, so that score
  // was lost for good.
  test('a submission enqueued during an in-flight flush survives the flush write-back', async () => {
    await enqueuePendingDailySubmission(submission(YESTERDAY, 'sub-yesterday'));

    let releasePost: (() => void) | null = null;
    mockedFetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          releasePost = () => resolve({ ok: true, status: 200, json: async () => ({ ok: true, data: {} }) });
        }),
    );

    const flushing = flushPendingDailySubmissions();
    await tick();
    expect(releasePost).not.toBeNull();

    // Player finishes today's daily while yesterday's POST is still in flight.
    await enqueuePendingDailySubmission(submission(TODAY, 'sub-today'));

    releasePost!();
    const res = await flushing;

    expect(res.flushed).toBe(1);
    const pending = readPending();
    expect(Object.keys(pending)).toEqual([TODAY]);
    expect(pending[TODAY]?.client_submission_id).toBe('sub-today');
  });

  // F28: three triggers fire the flush at boot (bootstrap init, auth event, `online`).
  test('concurrent flush calls share one run', async () => {
    await enqueuePendingDailySubmission(submission(TODAY, 'sub-today'));

    let releasePost: (() => void) | null = null;
    mockedFetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          releasePost = () => resolve({ ok: true, status: 200, json: async () => ({ ok: true, data: {} }) });
        }),
    );

    const first = flushPendingDailySubmissions();
    const second = flushPendingDailySubmissions();
    await tick();
    releasePost!();
    await Promise.all([first, second]);

    expect(mockedFetch).toHaveBeenCalledTimes(1);
    expect(readPending()).toEqual({});
  });

  // F31/F56: a 400 means the server will answer the same way forever.
  test('a permanently rejected submission leaves the queue', async () => {
    await enqueuePendingDailySubmission(submission(TODAY, 'sub-today'));
    mockedFetch.mockResolvedValue({ ok: false, status: 400, json: async () => ({ ok: false }) });

    const res = await flushPendingDailySubmissions();

    expect(res.flushed).toBe(0);
    expect(readPending()).toEqual({});
  });

  test('a transient failure keeps the submission queued for the next flush', async () => {
    await enqueuePendingDailySubmission(submission(TODAY, 'sub-today'));
    mockedFetch.mockResolvedValue({ ok: false, status: 503, json: async () => ({ ok: false }) });

    const res = await flushPendingDailySubmissions();

    expect(res.flushed).toBe(0);
    expect(Object.keys(readPending())).toEqual([TODAY]);
  });

  // F56: entries that aged out used to be pruned in memory only, and the write was gated on a
  // successful flush, so they were re-scanned forever.
  test('entries the server can no longer accept are pruned and persisted even when nothing flushes', async () => {
    mockStore.set(PENDING_KEY, {
      byUtcDate: {
        [ARCHIVE_DAY]: { ...submission(ARCHIVE_DAY, 'sub-old'), createdAtMs: Date.now() },
      },
    });

    const res = await flushPendingDailySubmissions();

    expect(res.flushed).toBe(0);
    expect(mockedFetch).not.toHaveBeenCalled();
    expect(readPending()).toEqual({});
  });

  // F31: archive days are playable but never ranked; queueing them only poisoned the queue.
  test('archive-day submissions are neither sent nor queued', async () => {
    const queued = await enqueuePendingDailySubmission(submission(ARCHIVE_DAY, 'sub-archive'));
    expect(queued).toBe(false);
    expect(readPending()).toEqual({});

    const res = await submitDailyRun(submission(ARCHIVE_DAY, 'sub-archive'));
    expect(res.ok).toBe(false);
    if (!res.ok && !res.queued) expect(res.error.code).toBe('utc_date_out_of_range');
    expect(res.queued).toBe(false);
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  test('submitDailyRun does not queue a submission the server permanently rejected', async () => {
    mockedFetch.mockResolvedValue({ ok: false, status: 422, json: async () => ({ ok: false }) });

    const res = await submitDailyRun(submission(TODAY, 'sub-today'));

    expect(res.ok).toBe(false);
    expect(res.queued).toBe(false);
    expect(readPending()).toEqual({});
  });

  test('submitDailyRun queues a submission that failed for a transient reason', async () => {
    mockedFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({ ok: false }) });

    const res = await submitDailyRun(submission(TODAY, 'sub-today'));

    expect(res.ok).toBe(false);
    expect(res.queued).toBe(true);
    expect(Object.keys(readPending())).toEqual([TODAY]);
  });
});
