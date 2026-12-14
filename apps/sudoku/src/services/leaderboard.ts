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
const ACCOUNT_CHANGED = { code: 'account_changed', message: 'The signed-in account has changed.' } as const;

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
// A queued submission belongs only to the account and device that earned it.
export const OWNED_PENDING_SLOT = 'pending_daily_submissions_owned_v1';
const pendingSaveService = createSaveService({ strictReads: true });

function ownedQueueKey(userId: string, date: string): string {
  return `${encodeURIComponent(userId)}:${date}`;
}

export function pendingScoreCount(userId: string): Promise<number> {
  return withPendingQueueLock(async () => {
    const pending = await readPendingDailySubmissions(OWNED_PENDING_SLOT);
    return Object.entries(pending.byUtcDate).filter(([key, entry]) =>
      key === ownedQueueKey(userId, entry.utc_date) && isRankableUtcDate(entry.utc_date),
    ).length;
  });
}

export async function hasPendingDailyScore(userId: string, day: string): Promise<boolean> {
  if (!userId || !isRankableUtcDate(day)) return false;
  return withPendingQueueLock(async () => {
    const pending = await readPendingDailySubmissions(OWNED_PENDING_SLOT);
    return pending.byUtcDate[ownedQueueKey(userId, day)]?.utc_date === day;
  });
}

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

async function readPendingDailySubmissions(slot: string): Promise<PendingDailySubmissionsSave> {
  const saved = await pendingSaveService.local.read<PendingDailySubmissionsSave>(GAME_KEY, slot);
  if (saved && (!saved.data?.byUtcDate || typeof saved.data.byUtcDate !== 'object' ||
    Array.isArray(saved.data.byUtcDate) || !Object.values(saved.data.byUtcDate).every((entry) =>
      typeof entry?.utc_date === 'string' && typeof entry.client_submission_id === 'string'))) {
    throw new Error('Cannot read waiting Daily scores.');
  }
  return saved?.data ?? { byUtcDate: {} };
}

async function writePendingDailySubmissions(slot: string, next: PendingDailySubmissionsSave): Promise<void> {
  const result = await pendingSaveService.local.write({
    gameKey: GAME_KEY,
    slot,
    data: { ...next, clientUpdatedAtMs: Date.now() },
  });
  if (!result.ok) throw new Error('The daily score could not be saved on this device.');
}

/**
 * Queue a submission for a later flush. Returns false when the submission is not rankable
 * (archive day): the server would reject it forever, so queueing it would only poison the queue.
 */
export async function enqueuePendingDailySubmission(submission: SubmitDailyRunInput, ownerUserId?: string): Promise<boolean> {
  if (!isRankableUtcDate(submission.utc_date)) return false;
  if (ownerUserId !== undefined && !ownerUserId.trim()) throw new Error('Missing daily score owner.');
  const slot = ownerUserId ? OWNED_PENDING_SLOT : SLOT;
  const key = ownerUserId ? ownedQueueKey(ownerUserId, submission.utc_date) : submission.utc_date;
  return withPendingQueueLock(async () => {
    const existing = await readPendingDailySubmissions(slot);
    await writePendingDailySubmissions(slot, {
      byUtcDate: {
        ...existing.byUtcDate,
        [key]: { ...submission, createdAtMs: Date.now() },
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

  const { getAccessSession } = await import('./auth');
  const session = await getAccessSession();
  if (!session) return { ok: false, queued: false, error: { code: 'not_authenticated', message: 'Not signed in' } };
  const { token, userId } = session;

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
      return await queueForLaterFlush(payload, userId);
    }

    // Expect stable `{ ok: true, data }` shape from edge.
    if (typeof json === 'object' && json != null && 'ok' in json && (json as { ok: unknown }).ok === true) {
      return { ok: true, queued: false, data: json, rankedSubmission: extractRankedSubmissionFromEdgeResponse(json) };
    }

    // Unknown response shape; treat as failure and queue for retry.
    return await queueForLaterFlush(payload, userId);
  } catch {
    return await queueForLaterFlush(payload, userId);
  }
}

/** Queue a failed submission, and only report `queued: true` if it really was queued. */
async function queueForLaterFlush(payload: SubmitDailyRunInput, userId: string | null): Promise<SubmitDailyRunResult> {
  try {
    const queued = await enqueuePendingDailySubmission(payload, userId ?? undefined);
    if (queued) return { ok: false, queued: true };
  } catch {
    return { ok: false, queued: false, error: { code: 'queue_write_failed', message: 'Could not save your score for retry.' } };
  }
  return { ok: false, queued: false, error: { code: 'utc_date_out_of_range', message: 'Only today’s and yesterday’s dailies are ranked' } };
}

export type SubmissionDelivery = 'ranked' | 'replay' | 'rejected' | 'unconfirmed';
export type FlushReport = {
  ok: boolean;
  flushed: number;
  deliveries: ReadonlyMap<string, SubmissionDelivery>;
};
let flushInFlight: Promise<FlushReport> | null = null;

/**
 * Retry queued daily submissions. Called from several places at once at boot (bootstrap init,
 * the auth-event subscription, the browser `online` event), so it is single-flighted: a second
 * caller joins the run already in progress instead of starting a competing one.
 */
export function flushPendingDailySubmissions(): Promise<FlushReport> {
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

async function flushPendingDailySubmissionsOnce(): Promise<FlushReport> {
  const deliveries = new Map<string, SubmissionDelivery>();
  const e2eToken = process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN;
  const base =
    process.env.EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL ??
    (e2eToken
      ? (globalThis as unknown as { __E2E_EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL?: string }).__E2E_EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL
      : undefined);
  if (!base) return { ok: false, flushed: 0, deliveries };

  const { getAccessSession } = await import('./auth');
  const session = await getAccessSession();
  if (!session) return { ok: false, flushed: 0, deliveries };
  const { token, userId } = session;
  // Never claim a guest or unidentified legacy score on sign-in. Use the
  // same session for the owner and token, including across an account switch.
  const slot = userId ? OWNED_PENDING_SLOT : SLOT;
  const snapshot = await readPendingDailySubmissions(slot);
  const report = await flushQueueSlot({ base, token, userId, slot, snapshot, deliveries });
  return { ...report, deliveries };
}

async function flushQueueSlot(args: {
  base: string;
  token: string;
  userId: string | null;
  slot: string;
  snapshot: PendingDailySubmissionsSave;
  deliveries: Map<string, SubmissionDelivery>;
}): Promise<{ ok: boolean; flushed: number }> {
  const { base, token, userId, slot, snapshot, deliveries } = args;
  let flushed = 0;
  // Remember the exact entry handled. A replacement for the same date must survive.
  const resolved = new Map<string, string>();

  for (const [key, sub] of Object.entries(snapshot.byUtcDate)) {
    if (slot === OWNED_PENDING_SLOT && (!userId || key !== ownedQueueKey(userId, sub.utc_date))) continue;
    // Drop submissions the server will never accept (older than yesterday UTC).
    if (!isRankableUtcDate(sub.utc_date)) {
      resolved.set(key, sub.client_submission_id);
      deliveries.set(sub.client_submission_id, 'rejected');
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
          // Send only the score contract. Local queue metadata stays on the device.
          body: JSON.stringify({
            utc_date: sub.utc_date,
            raw_time_ms: sub.raw_time_ms,
            mistakes_count: sub.mistakes_count,
            hint_breakdown: sub.hint_breakdown,
            client_submission_id: sub.client_submission_id,
          } satisfies SubmitDailyRunInput),
        },
        // NOTE: Do not retry POST inline; flush itself is the retry mechanism.
        { timeoutMs: 10_000, maxAttempts: 1, idempotent: true },
      );
      if (!res.ok) {
        // Permanent rejection: stop retrying it on every app start / auth event / reconnect.
        if (isPermanentSubmitRejection(res.status)) {
          resolved.set(key, sub.client_submission_id);
          deliveries.set(sub.client_submission_id, 'rejected');
        }
        continue;
      }
      // A successful POST can be a replay. Never attach another submission's rank to this run.
      let ranked: boolean | null = null;
      try {
        ranked = extractRankedSubmissionFromEdgeResponse(await res.json());
      } catch {
        // Acknowledged with no readable ranking information.
      }
      deliveries.set(sub.client_submission_id, ranked === true ? 'ranked' : ranked === false ? 'replay' : 'unconfirmed');
      resolved.set(key, sub.client_submission_id);
      flushed++;
    } catch {
      continue;
    }
  }

  if (resolved.size > 0) {
    // Re-read under the queue lock: entries enqueued while we were on the network must survive.
    const saved = await withPendingQueueLock(async () => {
      const current = await readPendingDailySubmissions(slot);
      const next: PendingDailySubmissionsSave = { byUtcDate: { ...current.byUtcDate } };
      let changed = false;
      for (const [key, clientSubmissionId] of resolved) {
        const entry = next.byUtcDate[key];
        if (!entry) continue;
        // A different submission for the same date was queued after we read it; keep it.
        if (entry.client_submission_id !== clientSubmissionId) continue;
        delete next.byUtcDate[key];
        changed = true;
      }
      if (changed) await writePendingDailySubmissions(slot, next);
    }).then(() => true, () => false);
    // The server did receive these scores. Report its answers even if local cleanup failed.
    if (!saved) return { ok: false, flushed };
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
  expectedUserId?: string;
}): Promise<
  | { ok: true; rows: DailyLeaderboardRow[]; mePlayerId: string }
  | { ok: true; rows: DailyLeaderboardRow[]; mePlayerId: null }
  | { ok: false; error: { code: string; message: string } }
> {
  if (!isSupabaseConfigured()) return { ok: false, error: NOT_CONFIGURED_ERROR };
  const { getAccessSession, getAccessToken } = await import('./auth');
  let token: string | null;
  if (args.expectedUserId !== undefined) {
    const session = await getAccessSession();
    if (session?.userId !== args.expectedUserId) return { ok: false, error: ACCOUNT_CHANGED };
    token = session.token;
  } else {
    token = await getAccessToken();
  }
  if (!token) return { ok: false, error: { code: 'not_authenticated', message: 'Not signed in' } };

  // Resolve auth user id without using supabase-js (avoid unbounded network calls without timeouts).
  const userRes = await restGetJson<{ id: string }>({
    url: buildRestUrl('/auth/v1/user', {}),
    token,
  });
  if (!userRes.ok) return userRes;
  if (args.expectedUserId !== undefined && userRes.data.id !== args.expectedUserId) {
    return { ok: false, error: ACCOUNT_CHANGED };
  }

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
