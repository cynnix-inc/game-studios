import {
  SIGN_IN_GENERIC_ERROR_MESSAGE,
  SIGN_IN_UNAVAILABLE_MESSAGE,
  toPlayerFacingAuthError,
} from '../authErrorMessage';

describe('toPlayerFacingAuthError', () => {
  test('maps missing-env configuration errors to the guest-friendly message', () => {
    const e = new Error('Missing EXPO_PUBLIC_SUPABASE_URL (set it in .env from .env.example)');
    expect(toPlayerFacingAuthError(e)).toBe(SIGN_IN_UNAVAILABLE_MESSAGE);
  });

  test('maps "not configured" errors to the guest-friendly message', () => {
    expect(toPlayerFacingAuthError(new Error('Supabase is not configured'))).toBe(SIGN_IN_UNAVAILABLE_MESSAGE);
  });

  test('never surfaces env var names to the player', () => {
    const raw = 'Missing EXPO_PUBLIC_SUPABASE_ANON_KEY (set it in .env from .env.example)';
    const msg = toPlayerFacingAuthError(new Error(raw));
    expect(msg).not.toContain('EXPO_PUBLIC_');
    expect(msg).not.toContain('.env');
  });

  test('explains email delivery limits without exposing provider details', () => {
    const error = Object.assign(new Error('Provider blocked the request'), { code: 'over_email_send_rate_limit' });
    expect(toPlayerFacingAuthError(error)).toBe('Too many sign-in emails. Try Google or request a link later.');
    expect(toPlayerFacingAuthError(new Error('Email address not authorized'))).toBe(
      'We can’t send a link to this address. Check it or try Google.',
    );
  });

  test('keeps genuine auth failures informative', () => {
    expect(toPlayerFacingAuthError(new Error('Invalid login credentials'))).toBe('Invalid login credentials');
    expect(toPlayerFacingAuthError(new Error('Network request failed'))).toBe('Network request failed');
  });

  test('falls back to a generic message for blank or non-Error throws', () => {
    expect(toPlayerFacingAuthError(new Error(''))).toBe(SIGN_IN_GENERIC_ERROR_MESSAGE);
    expect(toPlayerFacingAuthError(null)).toBe(SIGN_IN_GENERIC_ERROR_MESSAGE);
    expect(toPlayerFacingAuthError(undefined)).toBe(SIGN_IN_GENERIC_ERROR_MESSAGE);
  });

  test('stringifies non-Error throws that carry a real message', () => {
    expect(toPlayerFacingAuthError('popup_closed_by_user')).toBe('popup_closed_by_user');
  });
});
