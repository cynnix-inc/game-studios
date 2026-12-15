// Player-facing copy for sign-in failures. Raw errors can carry developer
// details (env var names, .env setup hints) that must never reach the player.

export const SIGN_IN_UNAVAILABLE_MESSAGE =
  'Sign-in isn’t available right now. You can play as a guest — your progress is saved on this device.';

export const SIGN_IN_GENERIC_ERROR_MESSAGE = 'Something went wrong during sign-in. Please try again.';

// Configuration-type failures (unconfigured/offline builds) — not genuine auth errors.
const CONFIGURATION_ERROR_PATTERNS: readonly RegExp[] = [
  // e.g. "Missing EXPO_PUBLIC_SUPABASE_URL (set it in .env from .env.example)"
  /EXPO_PUBLIC_/,
  /\.env\b/,
  /not configured/i,
];

export function toPlayerFacingAuthError(e: unknown): string {
  const raw = e instanceof Error ? e.message : e == null ? '' : String(e);
  if (CONFIGURATION_ERROR_PATTERNS.some((p) => p.test(raw))) return SIGN_IN_UNAVAILABLE_MESSAGE;
  const code = e && typeof e === 'object' && 'code' in e ? e.code : undefined;
  if (code === 'over_email_send_rate_limit' || /email rate limit exceeded/i.test(raw)) {
    return 'Too many sign-in emails. Try Google or request a link later.';
  }
  if (code === 'email_address_not_authorized' || /email address not authorized/i.test(raw)) {
    return 'We can’t send a link to this address. Check it or try Google.';
  }
  // Genuine auth failures (wrong account, network) stay informative; guard against blank text.
  if (!raw.trim()) return SIGN_IN_GENERIC_ERROR_MESSAGE;
  return raw;
}
