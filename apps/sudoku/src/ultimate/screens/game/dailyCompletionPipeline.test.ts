import { runDailyCompletion, type DailyCompletionDeps } from './dailyCompletionPipeline';

const args = {
  dateKey: '2026-08-05',
  completedAtMs: 1_700_000_000_000,
  rawTimeMs: 300_000,
  scoreMs: 330_000,
  mistakesCount: 1,
  hintsUsedCount: 2,
  clientSubmissionId: 'cid_1',
  hintBreakdown: { reveal_cell_value: 1 } as const,
};

function makeDeps(overrides: Partial<DailyCompletionDeps> = {}) {
  const calls: string[] = [];
  const deps: DailyCompletionDeps = {
    readDailyCompletionIndex: jest.fn(async () => {
      calls.push('read');
      return { byDateKey: {} as Record<string, unknown> };
    }),
    markDailyCompleted: jest.fn(async () => {
      calls.push('mark');
    }),
    enqueuePendingDailySubmission: jest.fn(async () => {
      calls.push('enqueue');
    }),
    flushPendingDailySubmissions: jest.fn(async () => {
      calls.push('flush');
      return { ok: true, flushed: 1, deliveries: new Map([[args.clientSubmissionId, 'ranked' as const]]) };
    }),
    canSubmitNow: jest.fn(() => true),
    ...overrides,
  };
  return { deps, calls };
}

describe('runDailyCompletion (F32): the ranked score is queued before anything can go wrong', () => {
  it('queues the submission before marking the date complete and before the network call', async () => {
    const { deps, calls } = makeDeps();

    const res = await runDailyCompletion(deps, args);

    expect(res).toEqual({ status: 'submitted' });
    expect(calls).toEqual(['read', 'enqueue', 'mark', 'flush']);
    expect(deps.enqueuePendingDailySubmission).toHaveBeenCalledWith({
      utc_date: '2026-08-05',
      raw_time_ms: 300_000,
      mistakes_count: 1,
      hint_breakdown: { reveal_cell_value: 1 },
      client_submission_id: 'cid_1',
    });
  });

  it('leaves the submission queued when the run cannot be submitted yet (guest/offline)', async () => {
    const { deps, calls } = makeDeps({ canSubmitNow: jest.fn(() => false) });

    const res = await runDailyCompletion(deps, args);

    expect(res).toEqual({ status: 'queued' });
    expect(calls).toEqual(['read', 'enqueue', 'mark']);
    expect(deps.flushPendingDailySubmissions).not.toHaveBeenCalled();
  });

  it('keeps the submission queued when delivery fails', async () => {
    const { deps } = makeDeps({ flushPendingDailySubmissions: jest.fn(async () => ({ ok: false, flushed: 0, deliveries: new Map() })) });

    const res = await runDailyCompletion(deps, args);

    expect(res).toEqual({ status: 'queued' });
    expect(deps.enqueuePendingDailySubmission).toHaveBeenCalledTimes(1);
  });
});

describe('runDailyCompletion (F11): replays never overwrite the first run', () => {
  it('does not mark, queue or submit when the date is already completed', async () => {
    const { deps, calls } = makeDeps({
      readDailyCompletionIndex: jest.fn(async () => ({ byDateKey: { '2026-08-05': { completedAtMs: 1 } } })),
    });

    const res = await runDailyCompletion(deps, args);

    expect(res).toEqual({ status: 'replay' });
    expect(calls).toEqual([]);
    expect(deps.markDailyCompleted).not.toHaveBeenCalled();
    expect(deps.enqueuePendingDailySubmission).not.toHaveBeenCalled();
    expect(deps.flushPendingDailySubmissions).not.toHaveBeenCalled();
  });
});

describe('runDailyCompletion (F34): failures are reported, never thrown', () => {
  it('returns an error outcome when storage is unreadable', async () => {
    const boom = new Error('corrupted save');
    const { deps } = makeDeps({
      readDailyCompletionIndex: jest.fn(async () => {
        throw boom;
      }),
    });

    await expect(runDailyCompletion(deps, args)).resolves.toEqual({ status: 'error', error: boom });
  });

  it('reports a failed write before claiming a score was queued', async () => {
    const boom = new Error('storage full');
    const { deps } = makeDeps({ enqueuePendingDailySubmission: async () => { throw boom; } });
    await expect(runDailyCompletion(deps, args)).resolves.toEqual({ status: 'error', error: boom });
    expect(deps.markDailyCompleted).not.toHaveBeenCalled();
  });

  it('keeps the durable score queued when the network call throws', async () => {
    const boom = new Error('auth exploded');
    const { deps } = makeDeps({
      flushPendingDailySubmissions: jest.fn(async () => {
        throw boom;
      }),
    });

    await expect(runDailyCompletion(deps, args)).resolves.toEqual({ status: 'queued' });
    expect(deps.markDailyCompleted).toHaveBeenCalledTimes(1);
  });

  it('does not attribute another score in the queue to this puzzle', async () => {
    const { deps } = makeDeps({
      flushPendingDailySubmissions: async () => ({ ok: true, flushed: 1, deliveries: new Map([['different', 'ranked']]) }),
    });
    await expect(runDailyCompletion(deps, args)).resolves.toEqual({ status: 'queued' });
  });

  it.each(['replay', 'unconfirmed', 'rejected'] as const)('shows the server outcome for this submission (%s)', async (status) => {
    const { deps } = makeDeps({
      flushPendingDailySubmissions: async () => ({ ok: true, flushed: 1, deliveries: new Map([[args.clientSubmissionId, status]]) }),
    });
    await expect(runDailyCompletion(deps, args)).resolves.toEqual({ status });
  });

  it('records an archive completion without attempting to submit it', async () => {
    const { deps } = makeDeps({ enqueuePendingDailySubmission: async () => false });
    await expect(runDailyCompletion(deps, args)).resolves.toEqual({ status: 'practice' });
    expect(deps.markDailyCompleted).toHaveBeenCalledTimes(1);
    expect(deps.flushPendingDailySubmissions).not.toHaveBeenCalled();
  });
});
