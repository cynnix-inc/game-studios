import { fetchWithTimeout } from '@cynnix-studios/game-foundation';
import { getSupabasePublicEnv } from '@cynnix-studios/supabase';

/** What can go wrong, as far as the player needs to know. */
export type Trouble = 'noAccess' | 'changed' | 'tooMany' | 'offline' | 'failed';

export class FeedbackError extends Error {
  constructor(readonly trouble: Trouble) {
    super(trouble);
  }
}

export const troubleOf = (error: unknown): Trouble => (error instanceof FeedbackError ? error.trouble : 'failed');

// The database's own refusals (supabase/migrations/0008_sudoku_feedback.sql). Going by these instead of the HTTP status
// keeps a firewall's 403 from looking like a link that was taken away.
const REFUSALS: Record<string, Trouble> = { PT403: 'noAccess', PT404: 'changed', PT409: 'changed', PT429: 'tooMany' };

/**
 * The personal key in `args` says who asks, signed in or not. Without one it's whoever `token` belongs to.
 */
export async function feedbackCall<T>(
  name: string, args: { p_key: string | null; [arg: string]: unknown }, timeoutMs = 15_000, token?: string,
): Promise<T> {
  const { url, anonKey } = getSupabasePublicEnv();
  let response: Response;
  try {
    response = await fetchWithTimeout(
      url.replace(/\/$/, '') + '/rest/v1/rpc/sudoku_feedback_' + name,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', apikey: anonKey, ...(token ? { authorization: 'Bearer ' + token } : null) },
        body: JSON.stringify(args),
      },
      { timeoutMs, maxAttempts: 1, idempotent: false },
    );
  } catch {
    throw new FeedbackError('offline');
  }
  const answer: unknown = await response.json().catch(() => undefined);
  // Signed in, and not on the owner's list.
  if (response.ok && answer === null) throw new FeedbackError('noAccess');
  if (response.ok && answer !== undefined) return answer as T;
  throw new FeedbackError(REFUSALS[(answer as { code?: string } | null)?.code ?? ''] ?? 'failed');
}
