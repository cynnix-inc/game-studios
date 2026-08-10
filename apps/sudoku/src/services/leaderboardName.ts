import { fetchWithTimeout } from '@cynnix-studios/game-foundation';
import { getSupabasePublicEnv } from '@cynnix-studios/supabase';

import { isSupabaseConfigured } from './backendConfig';
import { buildSupabaseRestUrl } from './leaderboardRestUrl';

/**
 * The player's public leaderboard name.
 *
 * The server invents a pseudonymous name ("Player-AB12") on first score submission so an email
 * can never leak onto a public board. This service is the player's way to replace it. Two data
 * homes matter:
 * - `players.display_name` — the source future submissions copy from (RLS lets a signed-in
 *   player update their own row).
 * - `daily_runs.display_name` — a per-row snapshot the leaderboard views actually display.
 *   Renaming updates these best-effort so rows already on the board pick up the new name; until
 *   migration 0006 is applied that update is refused by the server and quietly skipped, in which
 *   case only future submissions carry the new name.
 */

export const DISPLAY_NAME_MIN_LENGTH = 2;
export const DISPLAY_NAME_MAX_LENGTH = 20;

export type NormalizedDisplayName = { ok: true; value: string } | { ok: false; reason: 'too_short' | 'too_long' };

export function normalizeDisplayName(input: string): NormalizedDisplayName {
  // Collapse runs of whitespace (incl. newlines pasted in) and trim the ends; what remains is
  // what the leaderboard will show, so validate the cleaned value, not the raw input.
  const value = input.replace(/\s+/g, ' ').trim();
  if (value.length < DISPLAY_NAME_MIN_LENGTH) return { ok: false, reason: 'too_short' };
  if (value.length > DISPLAY_NAME_MAX_LENGTH) return { ok: false, reason: 'too_long' };
  return { ok: true, value };
}

type ServiceError = { code: string; message: string };

function restBaseUrl(): string {
  const { url } = getSupabasePublicEnv();
  return url.endsWith('/') ? url.slice(0, -1) : url;
}

function baseHeaders(token: string): Record<string, string> {
  return {
    apikey: getSupabasePublicEnv().anonKey,
    authorization: `Bearer ${token}`,
    accept: 'application/json',
  };
}

async function getAuthedContext(): Promise<
  { ok: true; token: string; userId: string } | { ok: false; error: ServiceError }
> {
  if (!isSupabaseConfigured()) return { ok: false, error: { code: 'not_configured', message: 'Backend unavailable' } };
  const { getAccessToken } = await import('./auth');
  const token = await getAccessToken();
  if (!token) return { ok: false, error: { code: 'not_authenticated', message: 'Not signed in' } };

  try {
    const res = await fetchWithTimeout(
      buildSupabaseRestUrl(restBaseUrl(), '/auth/v1/user', {}),
      { method: 'GET', headers: baseHeaders(token) },
      { timeoutMs: 10_000, maxAttempts: 2, idempotent: true },
    );
    if (!res.ok) return { ok: false, error: { code: `http_${res.status}`, message: `HTTP ${res.status}` } };
    const user = (await res.json()) as { id?: string };
    if (!user?.id) return { ok: false, error: { code: 'no_user', message: 'Could not resolve the signed-in user' } };
    return { ok: true, token, userId: user.id };
  } catch (e) {
    return { ok: false, error: { code: 'network_error', message: e instanceof Error ? e.message : String(e) } };
  }
}

export type MyLeaderboardName =
  /** `playerId: null` means no ranked score was ever submitted, so there is no name yet to show. */
  | { ok: true; playerId: string | null; name: string | null }
  | { ok: false; error: ServiceError };

export async function getMyLeaderboardName(): Promise<MyLeaderboardName> {
  const ctx = await getAuthedContext();
  if (!ctx.ok) return ctx;
  return await fetchPlayerRow(ctx);
}

async function fetchPlayerRow(ctx: { token: string; userId: string }): Promise<MyLeaderboardName> {
  try {
    const res = await fetchWithTimeout(
      buildSupabaseRestUrl(restBaseUrl(), '/rest/v1/players', {
        select: 'id,display_name',
        user_id: `eq.${ctx.userId}`,
        limit: '1',
      }),
      { method: 'GET', headers: baseHeaders(ctx.token) },
      { timeoutMs: 10_000, maxAttempts: 2, idempotent: true },
    );
    if (!res.ok) return { ok: false, error: { code: `http_${res.status}`, message: `HTTP ${res.status}` } };
    const rows = (await res.json()) as Array<{ id: string; display_name: string | null }>;
    const row = rows?.[0];
    if (!row) return { ok: true, playerId: null, name: null };
    return { ok: true, playerId: row.id, name: row.display_name ?? null };
  } catch (e) {
    return { ok: false, error: { code: 'network_error', message: e instanceof Error ? e.message : String(e) } };
  }
}

export type SetLeaderboardNameResult =
  | {
      ok: true;
      name: string;
      /** False while migration 0006 is not applied: rows already on the board keep the old name. */
      retroApplied: boolean;
    }
  | { ok: false; error: ServiceError };

export async function setMyLeaderboardName(rawName: string): Promise<SetLeaderboardNameResult> {
  const normalized = normalizeDisplayName(rawName);
  if (!normalized.ok) {
    return {
      ok: false,
      error: {
        code: normalized.reason,
        message:
          normalized.reason === 'too_short'
            ? `Name must be at least ${DISPLAY_NAME_MIN_LENGTH} characters`
            : `Name must be at most ${DISPLAY_NAME_MAX_LENGTH} characters`,
      },
    };
  }

  const ctx = await getAuthedContext();
  if (!ctx.ok) return ctx;

  // The players row is created server-side on first score submission; a client cannot (and
  // should not) create one. Without it there is nothing on any leaderboard to rename yet.
  const current = await fetchPlayerRow(ctx);
  if (!current.ok) return current;
  if (!current.playerId) {
    return { ok: false, error: { code: 'no_player_row', message: 'Complete a ranked daily first — then you can set your name' } };
  }

  try {
    const res = await fetchWithTimeout(
      buildSupabaseRestUrl(restBaseUrl(), '/rest/v1/players', { user_id: `eq.${ctx.userId}` }),
      {
        method: 'PATCH',
        headers: {
          ...baseHeaders(ctx.token),
          'content-type': 'application/json',
          prefer: 'return=representation',
        },
        body: JSON.stringify({ display_name: normalized.value }),
      },
      // Not idempotent in the HTTP sense, but retrying a rename converges to the same row state.
      { timeoutMs: 10_000, maxAttempts: 1, idempotent: false },
    );
    if (!res.ok) return { ok: false, error: { code: `http_${res.status}`, message: `HTTP ${res.status}` } };
    const rows = (await res.json().catch(() => [])) as Array<{ display_name?: string }>;
    if (!rows?.[0]) return { ok: false, error: { code: 'no_player_row', message: 'No leaderboard profile to rename yet' } };
  } catch (e) {
    return { ok: false, error: { code: 'network_error', message: e instanceof Error ? e.message : String(e) } };
  }

  // Best-effort: re-stamp rows already on the board. Refused (403/404) until migration 0006
  // grants column-level update; that must not fail the rename itself.
  let retroApplied = false;
  try {
    const res = await fetchWithTimeout(
      buildSupabaseRestUrl(restBaseUrl(), '/rest/v1/daily_runs', { player_id: `eq.${current.playerId}` }),
      {
        method: 'PATCH',
        headers: { ...baseHeaders(ctx.token), 'content-type': 'application/json' },
        body: JSON.stringify({ display_name: normalized.value }),
      },
      { timeoutMs: 10_000, maxAttempts: 1, idempotent: false },
    );
    retroApplied = res.ok;
  } catch {
    retroApplied = false;
  }

  return { ok: true, name: normalized.value, retroApplied };
}
