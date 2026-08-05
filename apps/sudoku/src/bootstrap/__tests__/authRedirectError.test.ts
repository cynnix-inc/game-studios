import { authRedirectErrorMessage, parseAuthRedirectError } from '../authRedirectError';

describe('magic-link redirect errors', () => {
  // F26: Supabase reports an expired / already-used link in the URL fragment. Nothing read it,
  // so the user landed on a normal signed-out screen with no explanation.
  test('reads an expired-link failure out of the URL fragment', () => {
    const err = parseAuthRedirectError({
      hash: '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
    });

    expect(err).not.toBeNull();
    expect(err?.code).toBe('otp_expired');
    expect(authRedirectErrorMessage(err!)).toBe(
      'That sign-in link has expired or was already used. Request a new one to sign in.',
    );
  });

  test('reads a failure out of the query string too', () => {
    const err = parseAuthRedirectError({ search: '?error=access_denied&error_description=Denied' });

    expect(err?.code).toBe('access_denied');
    expect(authRedirectErrorMessage(err!)).toBe('That sign-in link is no longer valid. Request a new one to sign in.');
  });

  test('a successful sign-in redirect is not reported as an error', () => {
    expect(
      parseAuthRedirectError({ hash: '#access_token=abc&expires_in=3600&token_type=bearer', search: '' }),
    ).toBeNull();
    expect(parseAuthRedirectError({ hash: '', search: '' })).toBeNull();
    expect(parseAuthRedirectError({})).toBeNull();
  });

  test('an unknown failure still gets an honest message', () => {
    const err = parseAuthRedirectError({ hash: '#error=server_error' });
    expect(authRedirectErrorMessage(err!)).toBe('Sign-in could not be completed. Request a new sign-in link and try again.');
  });
});
