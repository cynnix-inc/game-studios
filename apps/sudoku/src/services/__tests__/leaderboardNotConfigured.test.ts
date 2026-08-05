import { getDailyAroundYou, getDailyTop100, isSupabaseConfigured } from '../leaderboard';

describe('leaderboard service without Supabase env', () => {
  const savedEnv = {
    url: process.env.EXPO_PUBLIC_SUPABASE_URL,
    anonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    e2eToken: process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN,
  };

  beforeEach(() => {
    delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    delete process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN;
  });

  afterAll(() => {
    if (savedEnv.url != null) process.env.EXPO_PUBLIC_SUPABASE_URL = savedEnv.url;
    if (savedEnv.anonKey != null) process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = savedEnv.anonKey;
    if (savedEnv.e2eToken != null) process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN = savedEnv.e2eToken;
  });

  test('isSupabaseConfigured is false when env vars are absent', () => {
    expect(isSupabaseConfigured()).toBe(false);
  });

  test('getDailyTop100 resolves ok:false not_configured instead of throwing', async () => {
    const res = await getDailyTop100({ utcDate: '2026-08-04', tab: 'score' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('not_configured');
  });

  test('getDailyAroundYou resolves ok:false not_configured instead of throwing', async () => {
    const res = await getDailyAroundYou({ utcDate: '2026-08-04', tab: 'score', window: 2 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('not_configured');
  });
});
