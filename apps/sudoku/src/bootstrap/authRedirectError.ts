/**
 * Magic-link sign-in can fail *before* the app ever sees a session: the link expired, it was
 * already used, or a corporate mail scanner opened it first and burned the one-time token.
 * Supabase sends the browser back to the app with the failure in the URL fragment, e.g.
 *
 *   https://sudoku.cynnix.com/#error=access_denied&error_code=otp_expired&error_description=...
 *
 * The Supabase client parses that internally and then drops it, so without this the user lands
 * on a normal signed-out home screen with no explanation at all.
 */

export type AuthRedirectError = {
  /** Supabase `error_code` when present, otherwise `error` (e.g. 'otp_expired', 'access_denied'). */
  code: string | null;
  /** Raw `error_description` from Supabase, decoded. Empty string when absent. */
  description: string;
};

function readErrorParams(raw: string | null | undefined): AuthRedirectError | null {
  if (!raw) return null;
  const trimmed = raw.replace(/^[#?]/, '');
  if (trimmed.length === 0) return null;

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(trimmed);
  } catch {
    return null;
  }

  const error = params.get('error');
  const errorCode = params.get('error_code');
  const description = params.get('error_description');
  if (!error && !errorCode && !description) return null;

  return {
    code: errorCode ?? error ?? null,
    description: description ?? '',
  };
}

/**
 * Parse an auth failure out of a redirect URL's fragment and/or query string.
 * Returns null when the URL carries no auth error (the normal case).
 */
export function parseAuthRedirectError(input: { hash?: string | null; search?: string | null }): AuthRedirectError | null {
  return readErrorParams(input.hash) ?? readErrorParams(input.search);
}

/** Plain-English text for the user. Never echoes raw server wording. */
export function authRedirectErrorMessage(error: AuthRedirectError): string {
  const code = (error.code ?? '').toLowerCase();
  const description = error.description.toLowerCase();

  if (code === 'otp_expired' || description.includes('expired')) {
    return 'That sign-in link has expired or was already used. Request a new one to sign in.';
  }
  if (code === 'access_denied') {
    return 'That sign-in link is no longer valid. Request a new one to sign in.';
  }
  return 'Sign-in could not be completed. Request a new sign-in link and try again.';
}

/**
 * Web only: read the auth error out of the current URL and strip it, so a reload does not
 * show the notice again. Returns null off the web or when there is nothing to report.
 */
export function consumeAuthRedirectErrorFromUrl(): AuthRedirectError | null {
  if (typeof window === 'undefined' || typeof window.location === 'undefined') return null;

  const hashError = readErrorParams(window.location.hash);
  const searchError = hashError ? null : readErrorParams(window.location.search);
  const found = hashError ?? searchError;
  if (!found) return null;

  try {
    const url = new URL(window.location.href);
    if (hashError) {
      // The fragment only ever carries auth params; drop it wholesale.
      url.hash = '';
    } else {
      for (const key of ['error', 'error_code', 'error_description']) url.searchParams.delete(key);
    }
    window.history?.replaceState?.(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // Stripping is cosmetic; showing the notice matters more.
  }

  return found;
}
