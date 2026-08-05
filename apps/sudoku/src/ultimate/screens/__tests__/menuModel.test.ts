import type { PlayerProfile } from '@cynnix-studios/game-foundation';

jest.mock('../../../services/backendConfig', () => ({
  isSupabaseConfigured: jest.fn(),
}));

import { isSupabaseConfigured } from '../../../services/backendConfig';
import { shouldShowSignInButton } from '../menuModel';

const mockIsConfigured = isSupabaseConfigured as jest.MockedFunction<typeof isSupabaseConfigured>;

const guestProfile: PlayerProfile = { mode: 'guest', guestId: 'g-1', displayName: 'Guest' };
const supabaseProfile: PlayerProfile = { mode: 'supabase', userId: 'u-1', email: 'a@b.c', displayName: 'A' };

describe('shouldShowSignInButton (menu sign-in CTA)', () => {
  test('hidden when Supabase is not configured (guests just play)', () => {
    mockIsConfigured.mockReturnValue(false);
    expect(shouldShowSignInButton(null)).toBe(false);
    expect(shouldShowSignInButton(guestProfile)).toBe(false);
  });

  test('shown for signed-out players when Supabase is configured', () => {
    mockIsConfigured.mockReturnValue(true);
    expect(shouldShowSignInButton(null)).toBe(true);
    expect(shouldShowSignInButton(guestProfile)).toBe(true);
  });

  test('hidden for signed-in players regardless of configuration', () => {
    mockIsConfigured.mockReturnValue(true);
    expect(shouldShowSignInButton(supabaseProfile)).toBe(false);
  });
});
