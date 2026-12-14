import { createSaveService } from '@cynnix-studios/game-foundation';
import { accountSlot, accountWritten, activeAccountId } from './accountScope';

const GAME_KEY = 'sudoku';
const SLOT = 'daily:completion_index_v1';

const saveService = createSaveService({ strictReads: true });

export type DailyCompletionIndexV1 = {
  v: 1;
  byDateKey: Record<
    string,
    {
      completedAtMs: number;
      unknownCompletionTime?: boolean;
      // Optional metadata (added for the redesigned Daily Challenges screen / Make parity).
      rawTimeMs?: number;
      scoreMs?: number;
      mistakesCount?: number;
      hintsUsedCount?: number;
    }
  >;
};

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function parseIndex(raw: unknown): DailyCompletionIndexV1 | null {
  if (!isObject(raw)) return null;
  const by = raw.byDateKey;
  if (!isObject(by) || Array.isArray(by) || !Object.entries(by).every(([date, value]) =>
    /^\d{4}-\d\d-\d\d$/.test(date) && isObject(value) && Number.isFinite(value.completedAtMs))) return null;

  // Back-compat: older builds stored `{ byDateKey: ... }` without a version.
  // If we see a plausible shape, treat it as v1.
  if (raw.v == null) {
    if (!isObject(by)) return null;
    return { v: 1, byDateKey: by as DailyCompletionIndexV1['byDateKey'] };
  }

  if (raw.v !== 1) return null;
  if (!isObject(by)) return null;
  return raw as DailyCompletionIndexV1;
}

export async function readDailyCompletionIndex(owner = activeAccountId()): Promise<DailyCompletionIndexV1> {
  const saved = await saveService.local.read<Record<string, unknown>>(GAME_KEY, accountSlot(SLOT, owner));
  const parsed = parseIndex(saved?.data);
  if (saved && !parsed) throw new Error('Cannot read Daily history.');
  return parsed ?? { v: 1, byDateKey: {} };
}

let pending = Promise.resolve();
function update<T>(operation: () => Promise<T>) {
  const result = pending.then(operation);
  pending = result.then(() => undefined, () => undefined);
  return result;
}

export function markDailyCompleted(args: {
  dateKey: string;
  completedAtMs?: number;
  rawTimeMs?: number;
  scoreMs?: number;
  mistakesCount?: number;
  hintsUsedCount?: number;
}, owner = activeAccountId()): Promise<void> {
  return update(async () => {
    const existing = await readDailyCompletionIndex(owner);
    if (existing.byDateKey[args.dateKey]) return;
    const completedAtMs = args.completedAtMs ?? Date.now();
    const next: DailyCompletionIndexV1 = {
      v: 1,
      byDateKey: {
        ...existing.byDateKey,
        [args.dateKey]: {
          completedAtMs,
          ...(typeof args.rawTimeMs === 'number' ? { rawTimeMs: args.rawTimeMs } : null),
          ...(typeof args.scoreMs === 'number' ? { scoreMs: args.scoreMs } : null),
          ...(typeof args.mistakesCount === 'number' ? { mistakesCount: args.mistakesCount } : null),
          ...(typeof args.hintsUsedCount === 'number' ? { hintsUsedCount: args.hintsUsedCount } : null),
        },
      },
    };
    const saved = await saveService.local.write({ gameKey: GAME_KEY, slot: accountSlot(SLOT, owner), data: next });
    if (!saved.ok) throw new Error('Could not save the Daily result');
    accountWritten(owner);
  });
}

export type RankedDaily = {
  utc_date: string;
  created_at: string;
  raw_time_ms: number;
  score_ms: number;
  hints_used_count: number;
  mistakes_count: number;
};

export function mergeDailyResults(owner: string, remote: unknown, ranked: RankedDaily[]) {
  return update(async () => {
    const local = await readDailyCompletionIndex(owner);
    const index = parseIndex(remote);
    if (remote != null && !index) throw new Error('Unrecognised Daily history.');
    const byDateKey = { ...index?.byDateKey };
    for (const [date, entry] of Object.entries(byDateKey)) {
      if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(entry?.completedAtMs)) {
        throw new Error('Invalid Daily result.');
      }
    }
    for (const [date, entry] of Object.entries(local.byDateKey)) {
      const other = byDateKey[date];
      if (!other || (!entry.unknownCompletionTime && (other.unknownCompletionTime || entry.completedAtMs < other.completedAtMs))) {
        byDateKey[date] = entry;
      }
    }
    for (const row of ranked) {
      // Upload time cannot establish a same-day streak. Never manufacture one
      // from old leaderboard rows. Keep a matching real completion if known.
      const existing = [byDateKey[row.utc_date], index?.byDateKey[row.utc_date], local.byDateKey[row.utc_date]]
        .find((entry) => entry && !entry.unknownCompletionTime && entry.rawTimeMs === row.raw_time_ms && entry.scoreMs === row.score_ms);
      if (existing) {
        byDateKey[row.utc_date] = existing;
        continue;
      }
      byDateKey[row.utc_date] = {
        completedAtMs: 0, unknownCompletionTime: true, rawTimeMs: row.raw_time_ms,
        scoreMs: row.score_ms, hintsUsedCount: row.hints_used_count, mistakesCount: row.mistakes_count,
      };
    }
    const data: DailyCompletionIndexV1 = { v: 1, byDateKey };
    if (JSON.stringify(data) !== JSON.stringify(local)) {
      const saved = await saveService.local.write({ gameKey: GAME_KEY, slot: accountSlot(SLOT, owner), data });
      if (!saved.ok) throw new Error('Could not save the Daily result');
    }
    return data;
  });
}

