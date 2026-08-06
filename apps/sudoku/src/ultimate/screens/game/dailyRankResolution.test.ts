import { resolveDailyRankAfterCompletion, type DailyRankFetchResult } from './dailyRankResolution';

function deps(fetchResult: DailyRankFetchResult | (() => Promise<DailyRankFetchResult>)) {
  const track = jest.fn();
  const fetchOwnRow = jest.fn(typeof fetchResult === 'function' ? fetchResult : async () => fetchResult);
  return { track, fetchOwnRow };
}

const args = { dateKey: '2026-08-06', clientSubmissionId: 'cid_123' } as const;

describe('resolveDailyRankAfterCompletion: emits only when the rank actually resolved', () => {
  it('emits daily_rank_resolved with the rank, joined to the completion by correlation_id', async () => {
    const d = deps({ ok: true, rows: [{ rank: 17, player_id: 'p1' }], mePlayerId: 'p1' });

    const res = await resolveDailyRankAfterCompletion(d, { ...args, status: 'submitted' });

    expect(res).toEqual({ emitted: true, rank: 17 });
    expect(d.track).toHaveBeenCalledTimes(1);
    expect(d.track).toHaveBeenCalledWith({
      name: 'daily_rank_resolved',
      props: { utc_date: '2026-08-06', rank: 17, correlation_id: 'cid_123' },
    });
  });

  it.each(['replay', 'queued', 'error'] as const)('status %s never fetches and never emits', async (status) => {
    const d = deps({ ok: true, rows: [{ rank: 1, player_id: 'p1' }], mePlayerId: 'p1' });

    const res = await resolveDailyRankAfterCompletion(d, { ...args, status });

    expect(res).toEqual({ emitted: false, rank: null });
    expect(d.fetchOwnRow).not.toHaveBeenCalled();
    expect(d.track).not.toHaveBeenCalled();
  });

  it('a failed fetch emits nothing (fail-soft)', async () => {
    const d = deps({ ok: false, error: { code: 'network_error' } });
    const res = await resolveDailyRankAfterCompletion(d, { ...args, status: 'submitted' });
    expect(res).toEqual({ emitted: false, rank: null });
    expect(d.track).not.toHaveBeenCalled();
  });

  it('no own row / no player id emits nothing', async () => {
    for (const fetched of [
      { ok: true, rows: [], mePlayerId: 'p1' },
      { ok: true, rows: [{ rank: 3, player_id: 'someone_else' }], mePlayerId: 'p1' },
      { ok: true, rows: [{ rank: 3, player_id: 'p1' }], mePlayerId: null },
    ] satisfies DailyRankFetchResult[]) {
      const d = deps(fetched);
      const res = await resolveDailyRankAfterCompletion(d, { ...args, status: 'submitted' });
      expect(res).toEqual({ emitted: false, rank: null });
      expect(d.track).not.toHaveBeenCalled();
    }
  });

  it('a nonsense rank emits nothing', async () => {
    const d = deps({ ok: true, rows: [{ rank: Number.NaN, player_id: 'p1' }], mePlayerId: 'p1' });
    const res = await resolveDailyRankAfterCompletion(d, { ...args, status: 'submitted' });
    expect(res).toEqual({ emitted: false, rank: null });
    expect(d.track).not.toHaveBeenCalled();
  });

  it('a throwing fetch resolves quietly instead of breaking the win flow', async () => {
    const d = deps(async () => {
      throw new Error('boom');
    });
    await expect(resolveDailyRankAfterCompletion(d, { ...args, status: 'submitted' })).resolves.toEqual({
      emitted: false,
      rank: null,
    });
  });

  it('a throwing tracker resolves quietly too', async () => {
    const track = jest.fn(() => {
      throw new Error('telemetry down');
    });
    const fetchOwnRow = jest.fn(async (): Promise<DailyRankFetchResult> => ({ ok: true, rows: [{ rank: 2, player_id: 'p1' }], mePlayerId: 'p1' }));
    await expect(resolveDailyRankAfterCompletion({ track, fetchOwnRow }, { ...args, status: 'submitted' })).resolves.toEqual({
      emitted: false,
      rank: null,
    });
  });
});
