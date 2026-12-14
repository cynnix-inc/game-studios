import { fetchWithTimeout } from '@cynnix-studios/game-foundation';
import { getSupabasePublicEnv } from '@cynnix-studios/supabase';

import { activeAccountId } from './accountScope';
import type { RankedDaily } from './dailyCompletion';
import { getStoredAccessSession } from './auth';

export type StoredValue = { revision: number; value: unknown };
export type AccountSnapshot = {
  owner: string;
  today: string;
  legacy: { main?: unknown; stats?: unknown };
  daily: RankedDaily[];
  slots: Record<string, StoredValue>;
};

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// Postgres jsonb can reorder keys. Compare the complete serialised payload,
// including all arrays in order, rather than a timestamp or just a row ID.
export function sameValue(left: unknown, right: unknown) {
  function canonical(value: unknown) {
    return JSON.stringify(value, (_key, item: unknown) => record(item)
      ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]]))
      : item);
  }
  return canonical(left) === canonical(right);
}

export class StaleRevision extends Error {}

export async function accountTransport(owner: string) {
  const session = await getStoredAccessSession();
  if (!session || session.userId !== owner) throw new Error('No verified session for this player.');
  const token = session.token;
  const { url, anonKey } = getSupabasePublicEnv();
  async function rpc(name: string, args: object) {
    if (activeAccountId() !== owner) throw new Error('Account changed.');
    const response = await fetchWithTimeout(
      url.replace(/\/$/, '') + '/rest/v1/rpc/sudoku_v2_' + name,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', apikey: anonKey, authorization: 'Bearer ' + token },
        body: JSON.stringify(args),
      },
      { timeoutMs: 10_000, maxAttempts: 1, idempotent: false },
    );
    if (!response.ok) throw new Error('Account saves unavailable.');
    const result: unknown = await response.json();
    if (!record(result) || result.owner !== owner || activeAccountId() !== owner) {
      throw new Error('Account changed.');
    }
    return result;
  }

  return {
    async snapshot(): Promise<AccountSnapshot> {
      const result = await rpc('snapshot', {});
      if (typeof result.today !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(result.today) ||
        !record(result.legacy) || !Array.isArray(result.daily) || !record(result.slots)) {
        throw new Error('Invalid account data.');
      }
      for (const row of Object.values(result.slots)) {
        if (!record(row) || !record(row.value) || !Number.isSafeInteger(row.revision) || Number(row.revision) < 1) {
          throw new Error('Invalid account save.');
        }
      }
      for (const row of result.daily) {
        if (!record(row) || typeof row.utc_date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(row.utc_date) ||
          typeof row.created_at !== 'string' || !Number.isFinite(Date.parse(row.created_at)) ||
          ![row.raw_time_ms, row.score_ms, row.mistakes_count, row.hints_used_count]
            .every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) {
          throw new Error('Invalid ranked result.');
        }
      }
      return result as AccountSnapshot;
    },

    async compareAndSwap(slot: string, revision: number, value: object) {
      const result = await rpc('cas', { p_slot: slot, p_revision: revision, p_value: value });
      if (result.slot === slot && result.applied === false) throw new StaleRevision();
      if (result.slot !== slot || result.applied !== true || result.revision !== revision + 1 ||
        !sameValue(result.value, value)) throw new Error('The new version could not be verified.');
      return revision + 1;
    },
  };
}

export type AccountTransport = Awaited<ReturnType<typeof accountTransport>>;
