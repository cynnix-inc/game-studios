import { computeNextProfileFromSession } from '../authBootstrapLogic';

const user = { id: 'user-123', email: 'neil.g@example.com' };
const shownName = (extra: object) => {
  const profile = computeNextProfileFromSession({ user: { ...user, ...extra } });
  return profile?.displayName;
};

describe('computeNextProfileFromSession', () => {
  it('returns null when there is no session', () => {
    expect(computeNextProfileFromSession(null)).toEqual(null);
  });

  it('maps a session user to supabase profile', () => {
    expect(computeNextProfileFromSession({ user })).toEqual({
      mode: 'supabase',
      userId: 'user-123',
      email: 'neil.g@example.com',
      displayName: 'Neil G',
    });
  });

  it('shows the name from Rankings, then the Google name, then the email name', () => {
    expect(shownName({ publicName: 'SudokuShark', fullName: 'Neil Groulx' })).toBe('SudokuShark');
    expect(shownName({ publicName: null, fullName: 'Ana de la Cruz' })).toBe('Ana C');
    expect(shownName({ publicName: null, fullName: null })).toBe('Neil G');
  });

  it('has no name rather than showing the email when none can be made from it', () => {
    expect(shownName({ email: 'x@example.com' })).toBeNull();
    expect(shownName({ email: null })).toBeNull();
  });
});
