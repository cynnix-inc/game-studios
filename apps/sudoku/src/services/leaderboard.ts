import { createSaveService, fetchWithTimeout } from '@cynnix-studios/game-foundation';
import type { HintType } from '@cynnix-studios/sudoku-core';
import { getLastNUtcDateKeys } from '@cynnix-studios/sudoku-core';
import { getSupabasePublicEnv } from '@cynnix-studios/supabase';

import { isSupabaseConfigured } from './backendConfig';
import { buildSupabaseRestUrl } from './leaderboardRestUrl';

// Re-export so existing callers keep importing from the leaderboard service.
export { isSupabaseConfigured } from './backendConfig';

export type LeaderboardTab = 'score' | 'raw_time';

export type DailyLeaderboardRow = {
  utc_date: string;
  rank: number;
  player_id: string;
  display_name: string;
  score_ms: number;
  raw_time_ms: number;
  mistakes_count: number;
  hints_used_count: number;
  created_at: string;
};

type DailyLeaderboardViewName = 'daily_leaderboard_score_v1' | 'daily_leaderboard_raw_time_v1';

/** Exported so the tab -> server-view mapping can be covered by a pure test. */
export function viewNameForTab(tab: LeaderboardTab): DailyLeaderboardViewName {
  return tab === 'score' ? 'daily_leaderboard_score_v1' : 'daily_leaderboard_raw_time_v1';
}

const NOT_CONFIGURED_ERROR = { code: 'not_configured', message: 'Leaderboard unavailable' } as const;

function supabaseRestBaseUrl(): string {
  const { url } = getSupabasePublicEnv();
  return url.endsWith('/') ? url.slice(0, -1) : url;
}

function supabaseAnonKey(): string {
  return getSupabasePublicEnv().anonKey;
}

function buildRestUrl(path: string, params: Record<string, string | string[]>): string {
  return buildSupabaseRestUrl(supabaseRestBaseUrl(), path, params);
}

async function restGetJson<T>(args: {
  url: string;
  token?: string;
}): Promise<{ ok: true; data: T } | { ok: false; error: { code: string; message: string } }> {
  try {
    const headers: Record<string, string> = {
      apikey: supabaseAnonKey(),
      accept: 'application/json',
    };
    if (args.token) headers.authorization = `Bearer ${args.token}`;

    const res = await fetchWithTimeout(args.url, { method: 'GET', headers }, { timeoutMs: 10_000, maxAttempts: 3, idempotent: true });
    if (!res.ok) {
      return { ok: false, error: { code: `http_${res.status}`, message: `HTTP ${res.status}` } };
    }
    const json = (await res.json()) as T;
    return { ok: true, data: json };
  } catch (e) {
    return { ok: false, error: { code: 'network_error', message: e instanceof Error ? e.message : String(e) } };
  }
}

export function createClientSubmissionId(): string {
  const maybe = globalThis.crypto?.randomUUID?.();
  if (maybe) return maybe;
  // Fallback: pseudo UUIDv4-ish. Good enough for idempotency keys in MVP.
  const rnd = () => Math.floor(Math.random() * 0xffff)
    .toString(16)
    .padStart(4, '0');
  return `${rnd()}${rnd()}-${rnd()}-${rnd()}-${rnd()}-${rnd()}${rnd()}${rnd()}`;
}

export type SubmitDailyRunInput = {
  utc_date: string; // YYYY-MM-DD
  raw_time_ms: number;
  mistakes_count: number;
  hint_breakdown: Partial<Record<HintType, number>>;
  client_submission_id: string;
};

type PendingDailySubmission = SubmitDailyRunInput & {
  createdAtMs: number;
};

type PendingDailySubmissionsSave = {
  byUtcDate: Record<string, PendingDailySubmission>;
};

const GAME_KEY = 'sudoku';
const SLOT = 'pending_daily_submissions';
const pendingSaveService = createSaveService();

/**
 * Ranked-submission window.
 *
 * This MUST match the submit-score edge function, which accepts only today or yesterday (UTC)
 * and answers anything else with HTTP 400 (`supabase/functions/submit-score/index.ts`).
 * Accepting a wider window on the client only produced submissions the server rejects forever:
 * they were queued, retried on every app start / auth event / reconnect, and never ranked.
 * Archive days (older than yesterday) are playable, they are just not ranked.
 */
export function isRankableUtcDate(utcDate: string, nowMs: number = Date.now()): boolean {
  // getLastNUtcDateKeys(nowMs, 2) === [today, yesterday] in UTC.
  return getLastNUtcDateKeys(nowMs, 2).includes(utcDate);
}

/**
 * HTTP statuses the submit-score function will keep answering the same way no matter how often
 * we retry. Anything else (401 token about to refresh, 408/429 throttling, 5xx, network errors)
 * stays queued so a later flush can retry it.
 */
function isPermanentSubmitRejection(status: number): boolean {
  return status === 400 || status === 403 || status === 404 || status === 409 || status === 413 || status === 422;
}

/**
 * Every mutation of the pending-submissions slot runs through this chain.
 *
 * Without it, a flush that started before an enqueue would write back its own pre-enqueue
 * snapshot when the network finally answered, silently deleting the score the player had just
 * finished (and, because a daily is only submitted on its first completion, losing it for good).
 */
let pendingQueueChain: Promise<unknown> = Promise.resolve();

function withPendingQueueLock<T>(task: () => Promise<T>): Promise<T> {
  const run = pendingQueueChain.then(task, task);
  pendingQueueChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function readPendingDailySubmissions(): Promise<PendingDailySubmissionsSave> {
  const saved = await pendingSaveService.local.read<PendingDailySubmissionsSave>(GAME_KEY, SLOT);
  return saved?.data ?? { byUtcDate: {} };
}

async function writePendingDailySubmissions(next: PendingDailySubmissionsSave): Promise<void> {
  await pendingSaveService.local.write({
    gameKey: GAME_KEY,
    slot: SLOT,
    data: { ...next, clientUpdatedAtMs: Date.now() },
  });
}

/**
 * Queue a submission for a later flush. Returns false when the submission is not rankable
 * (archive day): the server would reject it forever, so queueing it would only poison the queue.
 */
export async function enqueuePendingDailySubmission(submission: SubmitDailyRunInput): Promise<boolean> {
  if (!isRankableUtcDate(submission.utc_date)) return false;
  return withPendingQueueLock(async () => {
    const existing = await readPendingDailySubmissions();
    await writePendingDailySubmissions({
      byUtcDate: {
        ...existing.byUtcDate,
        [submission.utc_date]: { ...submission, createdAtMs: Date.now() },
      },
    });
    return true;
  });
}

export type SubmitDailyRunResult =
  | { ok: true; queued: false; data: unknown; rankedSubmission: boolean | null }
  | { ok: true; queued: true }
  | { ok: false; queued: true }
  | { ok: false; queued: false; error: { code: string; message: string } };

function extractRankedSubmissionFromEdgeResponse(json: unknown): boolean | null {
  // Expected: { ok: true, data: { ranked_submission: boolean, ... }, requestId: string }
  if (typeof json !== 'object' || json == null) return null;
  const r = json as Record<string, unknown>;
  if (r.ok !== true) return null;
  const data = r.data;
  if (typeof data !== 'object' || data == null) return null;
  const d = data as Record<string, unknown>;
  const v = d.ranked_submission;
  return typeof v === 'boolean' ? v : null;
}

export async function submitDailyRun(input: Omit<SubmitDailyRunInput, 'client_submission_id'> & { client_submission_id?: string }): Promise<SubmitDailyRunResult> {
  const e2eToken = process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN;
  const base =
    process.env.EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL ??
    (e2eToken
      ? (globalThis as unknown as { __E2E_EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL?: string }).__E2E_EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL
      : undefined);
  if (!base) return { ok: false, queued: false, error: { code: 'missing_functions_url', message: 'Missing EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL' } };

  // Only today's and yesterday's dailies are ranked (same rule as the submit-score function).
  // Archive days still count towards local stats/streaks; they are simply never sent.
  if (!isRankableUtcDate(input.utc_date)) {
    return { ok: false, queued: false, error: { code: 'utc_date_out_of_range', message: 'Only today’s and yesterday’s dailies are ranked' } };
  }

  const { getAccessToken } = await import('./auth');
  const token = await getAccessToken();
  if (!token) return { ok: false, queued: false, error: { code: 'not_authenticated', message: 'Not signed in' } };

  const payload: SubmitDailyRunInput = {
    utc_date: input.utc_date,
    raw_time_ms: input.raw_time_ms,
    mistakes_count: input.mistakes_count,
    hint_breakdown: input.hint_breakdown,
    client_submission_id: input.client_submission_id ?? createClientSubmissionId(),
  };

  try {
    const res = await fetchWithTimeout(
      `${base}/submit-score`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      },
      // Idempotent via client_submission_id, but do not retry POST inline; we queue failures and flush later.
      { timeoutMs: 10_000, maxAttempts: 1, idempotent: true },
    );

    const json = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) {
      if (isPermanentSubmitRejection(res.status)) {
        // Retrying would fail identically forever; report it instead of queueing a doomed entry.
        return { ok: false, queued: false, error: { code: `http_${res.status}`, message: `Submission rejected (HTTP ${res.status})` } };
      }
      return await queueForLaterFlush(payload);
    }

    // Expect stable `{ ok: true, data }` shape from edge.
    if (typeof json === 'object' && json != null && 'ok' in json && (json as { ok: unknown }).ok === true) {
      return { ok: true, queued: false, data: json, rankedSubmission: extractRankedSubmissionFromEdgeResponse(json) };
    }

    // Unknown response shape; treat as failure and queue for retry.
    return await queueForLaterFlush(payload);
  } catch {
    return await queueForLaterFlush(payload);
  }
}

/** Queue a failed submission, and only report `queued: true` if it really was queued. */
async function queueForLaterFlush(payload: SubmitDailyRunInput): Promise<SubmitDailyRunResult> {
  const queued = await enqueuePendingDailySubmission(payload);
  if (queued) return { ok: false, queued: true };
  return { ok: false, queued: false, error: { code: 'utc_date_out_of_range', message: 'Only today’s and yesterday’s dailies are ranked' } };
}

let flushInFlight: Promise<{ ok: true; flushed: number } | { ok: false; flushed: number }> | null = null;

/**
 * Retry queued daily submissions. Called from several places at once at boot (bootstrap init,
 * the auth-event subscription, the browser `online` event), so it is single-flighted: a second
 * caller joins the run already in progress instead of starting a competing one.
 */
export function flushPendingDailySubmissions(): Promise<{ ok: true; flushed: number } | { ok: false; flushed: number }> {
  if (flushInFlight) return flushInFlight;
  const clear = () => {
    if (flushInFlight === run) flushInFlight = null;
  };
  const run = flushPendingDailySubmissionsOnce().then(
    (v) => {
      clear();
      return v;
    },
    (e: unknown) => {
      clear();
      throw e;
    },
  );
  flushInFlight = run;
  return run;
}

async function flushPendingDailySubmissionsOnce(): Promise<{ ok: true; flushed: number } | { ok: false; flushed: number }> {
  const e2eToken = process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN;
  const base =
    process.env.EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL ??
    (e2eToken
      ? (globalThis as unknown as { __E2E_EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL?: string }).__E2E_EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL
      : undefined);
  if (!base) return { ok: false, flushed: 0 };

  const { getAccessToken } = await import('./auth');
  const token = await getAccessToken();
  if (!token) return { ok: false, flushed: 0 };

  const existing = await readPendingDailySubmissions();
  const entries = Object.values(existing.byUtcDate);
  if (entries.length === 0) return { ok: true, flushed: 0 };

  let flushed = 0;
  // Entries we are finished with: sent, or rejected in a way that will never change.
  // Keyed by utc_date -> the client_submission_id we actually handled, so an entry that was
  // re-queued while we were on the network is not deleted by mistake.
  const resolved = new Map<string, string>();

  for (const sub of entries) {
    // Drop submissions the server will never accept (older than yesterday UTC).
    if (!isRankableUtcDate(sub.utc_date)) {
      resolved.set(sub.utc_date, sub.client_submission_id);
      continue;
    }
    try {
      const res = await fetchWithTimeout(
        `${base}/submit-score`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(sub),
        },
        // NOTE: Do not retry POST inline; flush itself is the retry mechanism.
        { timeoutMs: 10_000, maxAttempts: 1, idempotent: true },
      );
      if (!res.ok) {
        // Permanent rejection: stop retrying it on every app start / auth event / reconnect.
        if (isPermanentSubmitRejection(res.status)) resolved.set(sub.utc_date, sub.client_submission_id);
        continue;
      }
      resolved.set(sub.utc_date, sub.client_submission_id);
      flushed++;
    } catch {
      continue;
    }
  }

  if (resolved.size > 0) {
    // Re-read under the queue lock: entries enqueued while we were on the network must survive.
    await withPendingQueueLock(async () => {
      const current = await readPendingDailySubmissions();
      const next: PendingDailySubmissionsSave = { byUtcDate: { ...current.byUtcDate } };
      let changed = false;
      for (const [utcDate, clientSubmissionId] of resolved) {
        const entry = next.byUtcDate[utcDate];
        if (!entry) continue;
        // A different submission for the same date was queued after we read it; keep it.
        if (entry.client_submission_id !== clientSubmissionId) continue;
        delete next.byUtcDate[utcDate];
        changed = true;
      }
      if (changed) await writePendingDailySubmissions(next);
    });
  }

  return { ok: true, flushed };
}

export async function getDailyTop100(args: { utcDate: string; tab: LeaderboardTab }): Promise<{ ok: true; rows: DailyLeaderboardRow[] } | { ok: false; error: { code: string; message: string } }> {
  if (!isSupabaseConfigured()) return { ok: false, error: NOT_CONFIGURED_ERROR };
  const view = viewNameForTab(args.tab);
  const select = 'utc_date,rank,player_id,display_name,score_ms,raw_time_ms,mistakes_count,hints_used_count,created_at';
  const url = buildRestUrl(`/rest/v1/${view}`, {
    select,
    utc_date: `eq.${args.utcDate}`,
    order: 'rank.asc',
    limit: '100',
  });

  const res = await restGetJson<DailyLeaderboardRow[]>({ url });
  if (!res.ok) return res;
  return { ok: true, rows: res.data ?? [] };
}

export async function getDailyAroundYou(args: {
  utcDate: string;
  tab: LeaderboardTab;
  window: number;
}): Promise<
  | { ok: true; rows: DailyLeaderboardRow[]; mePlayerId: string }
  | { ok: true; rows: DailyLeaderboardRow[]; mePlayerId: null }
  | { ok: false; error: { code: string; message: string } }
> {
  if (!isSupabaseConfigured()) return { ok: false, error: NOT_CONFIGURED_ERROR };
  const { getAccessToken } = await import('./auth');
  const token = await getAccessToken();
  if (!token) return { ok: false, error: { code: 'not_authenticated', message: 'Not signed in' } };

  // Resolve auth user id without using supabase-js (avoid unbounded network calls without timeouts).
  const userRes = await restGetJson<{ id: string }>({
    url: buildRestUrl('/auth/v1/user', {}),
    token,
  });
  if (!userRes.ok) return userRes;

  const playerRes = await restGetJson<Array<{ id: string }>>({
    url: buildRestUrl('/rest/v1/players', { select: 'id', user_id: `eq.${userRes.data.id}`, limit: '1' }),
    token,
  });
  if (!playerRes.ok) return playerRes;
  const playerId = playerRes.data?.[0]?.id;
  if (!playerId) return { ok: true, rows: [], mePlayerId: null };

  const view = viewNameForTab(args.tab);
  const select = 'utc_date,rank,player_id,display_name,score_ms,raw_time_ms,mistakes_count,hints_used_count,created_at';

  const meRes = await restGetJson<DailyLeaderboardRow[]>({
    url: buildRestUrl(`/rest/v1/${view}`, {
      select,
      utc_date: `eq.${args.utcDate}`,
      player_id: `eq.${playerId}`,
      limit: '1',
    }),
    token,
  });
  if (!meRes.ok) return meRes;
  const me = meRes.data?.[0];
  if (!me) return { ok: true, rows: [], mePlayerId: playerId };

  const w = Math.max(0, Math.floor(args.window));
  const start = Math.max(1, me.rank - w);
  const end = me.rank + w;

  const rowsRes = await restGetJson<DailyLeaderboardRow[]>({
    url: buildRestUrl(`/rest/v1/${view}`, {
      select,
      utc_date: `eq.${args.utcDate}`,
      rank: [`gte.${start}`, `lte.${end}`],
      order: 'rank.asc',
    }),
    token,
  });
  if (!rowsRes.ok) return rowsRes;

  return { ok: true, rows: rowsRes.data ?? [], mePlayerId: playerId };
}
