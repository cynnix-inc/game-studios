import { isValidSignInEmail } from '../emailValidation';

describe('isValidSignInEmail', () => {
  test('accepts a plain address', () => {
    expect(isValidSignInEmail('neil@cynnix.com')).toBe(true);
    expect(isValidSignInEmail('a@b')).toBe(true);
  });

  test('trims surrounding whitespace before checking', () => {
    expect(isValidSignInEmail('  neil@cynnix.com  ')).toBe(true);
  });

  test('rejects empty and whitespace-only input', () => {
    expect(isValidSignInEmail('')).toBe(false);
    expect(isValidSignInEmail('   ')).toBe(false);
  });

  test('rejects input without an @', () => {
    expect(isValidSignInEmail('neil.cynnix.com')).toBe(false);
  });

  test('rejects @ with a missing side', () => {
    expect(isValidSignInEmail('@cynnix.com')).toBe(false);
    expect(isValidSignInEmail('neil@')).toBe(false);
    expect(isValidSignInEmail('@')).toBe(false);
  });
});
