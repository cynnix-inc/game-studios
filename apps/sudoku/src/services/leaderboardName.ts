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

/**
 * True for names the server invented, not the player: the "Player-AB12" pseudonym stamped on
 * first submission, and the bare "Player" fallback. These are safe to replace with a derived
 * default; a name the player typed never matches and is never touched.
 */
export function isAutoAssignedName(name: string | null | undefined): boolean {
  if (!name) return true;
  return /^Player(-[A-Z0-9]{4})?$/.test(name);
}

/**
 * Friendly default: "First L" from the account's full name (Google sign-in provides it), else
 * a cleaned-up capitalization of the email's local part ("xluorg@gmail.com" -> "Xluorg").
 * Returns null when nothing derivable fits the validation rules — callers then keep whatever
 * name already exists.
 */
export function deriveDefaultLeaderboardName(identity: { fullName?: string | null; email?: string | null }): string | null {
  const fullName = identity.fullName?.replace(/\s+/g, ' ').trim();
  if (fullName) {
    const parts = fullName.split(' ');
    const candidate = parts.length >= 2 ? `${parts[0]} ${parts[parts.length - 1]!.slice(0, 1).toUpperCase()}` : parts[0]!;
    const normalized = normalizeDisplayName(candidate);
    if (normalized.ok) return normalized.value;
  }
  const localPart = identity.email?.split('@')[0];
  if (localPart) {
    // Strip a "+tag" suffix and turn separators into spaces: "neil.g+test" -> "Neil G".
    const cleaned = localPart.split('+')[0]!.replace(/[._-]+/g, ' ').trim();
    if (cleaned) {
      const candidate = cleaned
        .split(' ')
        .map((w) => w.slice(0, 1).toUpperCase() + w.slice(1))
        .join(' ');
      const normalized = normalizeDisplayName(candidate);
      if (normalized.ok) return normalized.value;
    }
  }
  return null;
}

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

export async function getMyLeaderboardName(expectedUserId?: string): Promise<MyLeaderboardName> {
  const ctx = await getAuthedContext();
  if (!ctx.ok) return ctx;
  if (expectedUserId && ctx.userId !== expectedUserId) return { ok: false, error: { code: 'account_changed', message: 'Account changed' } };
  return await fetchPlayerRow(ctx);
}

/** A read-only projection. Only the server can confirm a new player's first name. */
export async function previewLeaderboardName(userId: string): Promise<string | null> {
  const current = await getMyLeaderboardName(userId);
  if (!current.ok) return null;
  if (current.name && !isAutoAssignedName(current.name)) return 'Public name · ' + current.name;
  const { getSessionIdentity } = await import('./auth');
  const identity = await getSessionIdentity();
  if (identity?.userId !== userId) return null;
  const name = deriveDefaultLeaderboardName(identity);
  return name ? 'Expected public name · ' + name : 'A player name will be assigned for rankings.';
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

export async function setMyLeaderboardName(rawName: string, expectedUserId?: string): Promise<SetLeaderboardNameResult> {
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

  if (expectedUserId && ctx.userId !== expectedUserId) return { ok: false, error: { code: 'account_changed', message: 'Account changed' } };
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

/**
 * If the player's leaderboard name is still the server-invented pseudonym, replace it with the
 * derived default ("First L" / email-based). A name the player chose is never overwritten.
 *
 * Runs after a ranked submission (the moment the players row first exists) and when the Profile
 * screen loads. Fail-soft everywhere: any error just means the pseudonym survives until the
 * next opportunity.
 */
export async function ensureDefaultLeaderboardName(expectedUserId?: string): Promise<
  | { applied: true; name: string }
  | { applied: false; reason: 'kept_custom' | 'no_player_row' | 'nothing_derivable' | 'error'; name?: string | null }
> {
  try {
    const current = await getMyLeaderboardName(expectedUserId);
    if (!current.ok) return { applied: false, reason: 'error' };
    if (!current.playerId) return { applied: false, reason: 'no_player_row' };
    if (!isAutoAssignedName(current.name)) return { applied: false, reason: 'kept_custom', name: current.name };

    const { getSessionIdentity } = await import('./auth');
    const identity = await getSessionIdentity();
    if (expectedUserId && identity?.userId !== expectedUserId) return { applied: false, reason: 'error' };
    const derived = deriveDefaultLeaderboardName(identity ?? {});
    if (!derived) return { applied: false, reason: 'nothing_derivable', name: current.name };

    const res = await setMyLeaderboardName(derived, expectedUserId);
    if (!res.ok) return { applied: false, reason: 'error', name: current.name };
    return { applied: true, name: res.name };
  } catch {
    return { applied: false, reason: 'error' };
  }
}
