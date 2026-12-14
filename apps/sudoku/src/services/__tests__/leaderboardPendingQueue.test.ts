import { getLastNUtcDateKeys } from '@cynnix-studios/sudoku-core';

const mockStore = new Map<string, unknown>();
let mockFailWrite = false;

jest.mock('@cynnix-studios/game-foundation', () => ({
  createSaveService: () => ({
    local: {
      read: async (gameKey: string, slot: string) => {
        const v = mockStore.get(`${gameKey}:${slot}`);
        return v === undefined ? null : { data: v };
      },
      write: async (args: { gameKey: string; slot: string; data: unknown }) => {
        if (mockFailWrite) return { ok: false, updatedAtMs: Date.now() };
        mockStore.set(`${args.gameKey}:${args.slot}`, args.data);
        return { ok: true, updatedAtMs: Date.now() };
      },
      clear: async (gameKey: string, slot: string) => {
        mockStore.delete(`${gameKey}:${slot}`);
      },
    },
  }),
  fetchWithTimeout: jest.fn(),
}));

jest.mock('../auth', () => ({
  getAccessSession: jest.fn(),
}));

import { fetchWithTimeout } from '@cynnix-studios/game-foundation';
import { getAccessSession } from '../auth';

import {
  OWNED_PENDING_SLOT,
  enqueuePendingDailySubmission,
  flushPendingDailySubmissions,
  isRankableUtcDate,
  pendingScoreCount,
  hasPendingDailyScore,
  submitDailyRun,
} from '../leaderboard';

const PENDING_KEY = 'sudoku:pending_daily_submissions';

type PendingMap = { byUtcDate: Record<string, { utc_date: string; client_submission_id: string }> };

function readPending(key = PENDING_KEY): PendingMap['byUtcDate'] {
  const raw = mockStore.get(key) as PendingMap | undefined;
  return raw?.byUtcDate ?? {};
}

function ownedSubmissionIds(): string[] {
  return Object.values(readPending(`sudoku:${OWNED_PENDING_SLOT}`)).map((entry) => entry.client_submission_id).sort();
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
const mockSession = jest.mocked(getAccessSession);
const sessionA = { token: 'token-A', userId: 'account-A' };
const sessionB = { token: 'token-B', userId: 'account-B' };
const rankedResponse = { ok: true, status: 200, json: async () => ({ ok: true, data: { ranked_submission: true } }) };

const [TODAY, YESTERDAY] = getLastNUtcDateKeys(Date.now(), 2) as [string, string];
const ARCHIVE_DAY = getLastNUtcDateKeys(Date.now(), 6)[5] as string;

describe('pending daily submissions queue', () => {
  const savedFunctionsUrl = process.env.EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL;

  beforeEach(() => {
    mockStore.clear();
    mockFailWrite = false;
    mockedFetch.mockReset();
    mockSession.mockReset().mockResolvedValue({ token: 'test-token', userId: null });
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

  test('the Daily status only shows an unposted score for its exact account and eligible UTC date', async () => {
    await enqueuePendingDailySubmission(submission(TODAY, 'guest'));
    await enqueuePendingDailySubmission(submission(YESTERDAY, 'score-A'), sessionA.userId);
    expect(await hasPendingDailyScore(sessionA.userId, TODAY)).toBe(false);
    expect(await hasPendingDailyScore(sessionA.userId, YESTERDAY)).toBe(true);
    expect(await hasPendingDailyScore(sessionB.userId, YESTERDAY)).toBe(false);
    expect(await hasPendingDailyScore(sessionA.userId, ARCHIVE_DAY)).toBe(false);
    expect(await hasPendingDailyScore('', TODAY)).toBe(false);
    mockSession.mockResolvedValue(sessionA);
    mockedFetch.mockResolvedValue(rankedResponse);
    await flushPendingDailySubmissions();
    expect(await hasPendingDailyScore(sessionA.userId, YESTERDAY)).toBe(false);
  });

  test('two accounts and a guest can queue the same date, while only the matching account is sent', async () => {
    const a = submission(TODAY, 'score-A');
    const b = submission(TODAY, 'score-B');
    const guest = submission(TODAY, 'guest');
    await enqueuePendingDailySubmission(a, sessionA.userId);
    await enqueuePendingDailySubmission(b, sessionB.userId);
    await enqueuePendingDailySubmission(guest);
    expect(ownedSubmissionIds()).toEqual(['score-A', 'score-B']);
    expect(Object.keys(readPending())).toEqual([TODAY]);
    mockSession.mockResolvedValue(sessionB);
    mockedFetch.mockResolvedValue(rankedResponse);

    const report = await flushPendingDailySubmissions();
    expect(report.deliveries).toEqual(new Map([['score-B', 'ranked']]));
    expect(mockedFetch).toHaveBeenCalledTimes(1);
    expect(mockedFetch.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([b]);
    for (const [, init] of mockedFetch.mock.calls) expect(init.headers.authorization).toBe('Bearer token-B');
    expect(ownedSubmissionIds()).toEqual(['score-A']);
    expect(readPending()[TODAY]?.client_submission_id).toBe('guest');
    expect(await pendingScoreCount(sessionA.userId)).toBe(1);
    expect(await pendingScoreCount(sessionB.userId)).toBe(0);

    mockSession.mockResolvedValue(sessionA);
    const retry = await flushPendingDailySubmissions();
    expect(retry.deliveries).toEqual(new Map([['score-A', 'ranked']]));
    expect(mockedFetch).toHaveBeenCalledTimes(2);
    const sent = mockedFetch.mock.calls[1]![1];
    expect(sent.headers.authorization).toBe('Bearer token-A');
    expect(JSON.parse(sent.body)).toEqual(a);
    expect(ownedSubmissionIds()).toEqual([]);
  });

  test('a signed-out session or token without a verified user cannot post an account score', async () => {
    await enqueuePendingDailySubmission(submission(TODAY, 'score-A'), sessionA.userId);
    mockSession.mockResolvedValueOnce(null);
    expect((await flushPendingDailySubmissions()).ok).toBe(false);
    expect((await flushPendingDailySubmissions()).flushed).toBe(0);
    expect(mockedFetch).not.toHaveBeenCalled();
    expect(ownedSubmissionIds()).toEqual(['score-A']);
  });

  test('an account change while a score is in flight never changes its bearer or deletes a replacement', async () => {
    await enqueuePendingDailySubmission(submission(TODAY, 'original'), sessionA.userId);
    mockSession.mockResolvedValue(sessionA);
    mockedFetch.mockImplementationOnce(async () => {
      mockSession.mockResolvedValue(sessionB);
      await enqueuePendingDailySubmission(submission(TODAY, 'replacement'), sessionA.userId);
      await enqueuePendingDailySubmission(submission(TODAY, 'other-account'), sessionB.userId);
      return rankedResponse;
    });
    const report = await flushPendingDailySubmissions();
    expect(report.deliveries).toEqual(new Map([['original', 'ranked']]));
    expect(mockedFetch.mock.calls[0]![1].headers.authorization).toBe('Bearer token-A');
    expect(ownedSubmissionIds()).toEqual(['other-account', 'replacement']);
  });

  test('a transient direct POST queues under the original session even if the account has changed', async () => {
    mockSession.mockResolvedValue(sessionA);
    mockedFetch.mockImplementationOnce(async () => {
      mockSession.mockResolvedValue(sessionB);
      throw new Error('offline');
    });
    expect(await submitDailyRun(submission(TODAY, 'direct-A'))).toEqual({ ok: false, queued: true });
    expect(ownedSubmissionIds()).toEqual(['direct-A']);
    expect((await flushPendingDailySubmissions()).flushed).toBe(0);
    expect(mockedFetch).toHaveBeenCalledTimes(1);
  });

  test('failed writes throw on enqueue and never report a direct submission as queued', async () => {
    mockFailWrite = true;
    mockSession.mockResolvedValue(sessionA);
    mockedFetch.mockRejectedValue(new Error('offline'));
    const score = submission(TODAY, 'unsaved');
    await expect(enqueuePendingDailySubmission(score, sessionA.userId)).rejects.toThrow(/could not be saved/);
    await expect(enqueuePendingDailySubmission(score)).rejects.toThrow(/could not be saved/);
    expect(await submitDailyRun(score)).toMatchObject({ ok: false, queued: false, error: { code: 'queue_write_failed' } });
    expect(ownedSubmissionIds()).toEqual([]);
    expect(readPending()).toEqual({});
  });

  test('a cleanup write failure reports the confirmed delivery but leaves the idempotent retry intact', async () => {
    await enqueuePendingDailySubmission(submission(TODAY, 'accepted'), sessionA.userId);
    mockSession.mockResolvedValue(sessionA);
    mockFailWrite = true;
    mockedFetch.mockResolvedValue(rankedResponse);
    const result = await flushPendingDailySubmissions();
    expect(result.ok).toBe(false);
    expect(result.deliveries.get('accepted')).toBe('ranked');
    expect(ownedSubmissionIds()).toEqual(['accepted']);
  });

  test('reports a ranked run and a replay against their own submission IDs in one flush', async () => {
    await enqueuePendingDailySubmission(submission(TODAY, 'current-run'));
    await enqueuePendingDailySubmission(submission(YESTERDAY, 'older-run'));
    mockedFetch.mockImplementation(async (_url, init: { body: string }) => {
      const sent = JSON.parse(init.body) as { client_submission_id: string };
      return {
        ok: true, status: 200,
        json: async () => ({ ok: true, data: { ranked_submission: sent.client_submission_id === 'older-run' } }),
      };
    });

    const report = await flushPendingDailySubmissions();

    expect(report.flushed).toBe(2);
    expect(report.deliveries).toEqual(new Map([['current-run', 'replay'], ['older-run', 'ranked']]));
    expect(readPending()).toEqual({});
    expect((await flushPendingDailySubmissions()).deliveries.size).toBe(0);
  });

  test('an acknowledged score with an unreadable response is unconfirmed and leaves the queue', async () => {
    await enqueuePendingDailySubmission(submission(TODAY, 'unreadable-run'));
    mockedFetch.mockResolvedValue({ ok: true, status: 200, json: async () => { throw new SyntaxError(); } });

    const report = await flushPendingDailySubmissions();

    expect(report.flushed).toBe(1);
    expect(report.deliveries).toEqual(new Map([['unreadable-run', 'unconfirmed']]));
    expect(readPending()).toEqual({});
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
    expect(res.deliveries).toEqual(new Map([['sub-yesterday', 'unconfirmed']]));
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
    expect(res.deliveries).toEqual(new Map([['sub-today', 'rejected']]));
    expect(readPending()).toEqual({});
  });

  test('a transient failure keeps the submission queued for the next flush', async () => {
    await enqueuePendingDailySubmission(submission(TODAY, 'sub-today'));
    mockedFetch.mockResolvedValue({ ok: false, status: 503, json: async () => ({ ok: false }) });

    const res = await flushPendingDailySubmissions();

    expect(res.flushed).toBe(0);
    expect(res.deliveries.size).toBe(0);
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
    expect(res.deliveries).toEqual(new Map([['sub-old', 'rejected']]));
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
