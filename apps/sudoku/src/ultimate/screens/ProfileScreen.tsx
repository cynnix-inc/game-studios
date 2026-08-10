import React from 'react';
import { TextInput, View } from 'react-native';
import { ArrowLeft, Clock, LogOut, Mail, Target, TrendingUp, Trophy, User } from 'lucide-react-native';

import { theme } from '@cynnix-studios/ui';
import type { PlayerProfile } from '@cynnix-studios/game-foundation';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeCard } from '../../components/make/MakeCard';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { AchievementsSection } from '../components/achievements/AchievementsSection';
import { refreshAchievements } from '../../services/achievements';
import type { AchievementsStateV1 } from '../../services/achievementsModel';
import { signOutAll } from '../../services/auth';
import { isSupabaseConfigured } from '../../services/backendConfig';
import { clearLocalAccountScopedData } from '../../services/cloudSaveSync';
import { clearStoredProfile } from '../../services/profileStorage';
import { DISPLAY_NAME_MAX_LENGTH, ensureDefaultLeaderboardName, setMyLeaderboardName } from '../../services/leaderboardName';
import { loadLocalStats } from '../../services/stats';
import { summarizeStats, winRatePct, type StatsSummary } from '../../services/statsSummary';
import { getSettingsToggles } from '../../services/settingsModel';
import { useSettingsStore } from '../../state/useSettingsStore';
import { usePlayerStore } from '../../state/usePlayerStore';

function displayName(profile: PlayerProfile | null): string {
  if (!profile) return 'Guest';
  if (profile.mode === 'guest') return profile.displayName;
  return profile.displayName ?? profile.email ?? 'Account';
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '??';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]!.slice(0, 1)}${parts[parts.length - 1]!.slice(0, 1)}`.toUpperCase();
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours <= 0) return `${minutes}m`;
  return `${hours}h ${minutes.toString().padStart(2, '0')}m`;
}

export function UltimateProfileScreen({ profile, onBack }: { profile: PlayerProfile | null; onBack: () => void }) {
  const { theme: makeTheme } = useMakeTheme();
  const setProfile = usePlayerStore((s) => s.setProfile);
  const name = displayName(profile);
  const settings = useSettingsStore((s) => s.settings);
  const toggles = settings ? getSettingsToggles(settings) : null;
  const zenModeEnabled = !!toggles?.zenMode;

  const signedIn = profile?.mode === 'supabase';

  const [loading, setLoading] = React.useState(true);
  const [summary, setSummary] = React.useState<StatsSummary | null>(null);
  const [achievements, setAchievements] = React.useState<AchievementsStateV1 | null>(null);

  // Public leaderboard name (players.display_name). Distinct from the account greeting above:
  // this is the string strangers see next to scores. 'none' = no ranked daily submitted yet, so
  // the server has not created a leaderboard profile to rename. 'unavailable' = could not load
  // (offline etc.); the section hides rather than guessing.
  const [lbName, setLbName] = React.useState<
    { status: 'loading' } | { status: 'none' } | { status: 'ready'; name: string | null } | { status: 'unavailable' }
  >({ status: 'loading' });
  const [nameEditing, setNameEditing] = React.useState(false);
  const [nameDraft, setNameDraft] = React.useState('');
  const [nameSaving, setNameSaving] = React.useState(false);
  const [nameNotice, setNameNotice] = React.useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  // Bumping this re-runs the load effect — the Retry button for the 'unavailable' state.
  const [nameLoadNonce, setNameLoadNonce] = React.useState(0);

  React.useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    setLbName({ status: 'loading' });
    void (async () => {
      // Also swaps a server-invented "Player-AB12" for a name derived from the account
      // ("First L" from Google, else the email). A name the player typed is never touched.
      // Hard-bounded: this screen must never sit on "…" forever, whatever the network does.
      const res = await Promise.race([
        ensureDefaultLeaderboardName(),
        new Promise<{ applied: false; reason: 'error' }>((resolve) =>
          setTimeout(() => resolve({ applied: false, reason: 'error' }), 12_000),
        ),
      ]);
      if (!alive) return;
      if (res.applied) {
        setLbName({ status: 'ready', name: res.name });
        setNameNotice({ tone: 'ok', text: 'We picked this name from your account — change it any time.' });
        return;
      }
      if (res.reason === 'no_player_row') {
        setLbName({ status: 'none' });
        return;
      }
      if (res.reason === 'error') {
        setLbName({ status: 'unavailable' });
        return;
      }
      // kept_custom / nothing_derivable: show whatever the server currently has.
      setLbName({ status: 'ready', name: res.name ?? null });
    })();
    return () => {
      alive = false;
    };
  }, [signedIn, nameLoadNonce]);

  const saveLeaderboardName = React.useCallback(async () => {
    if (nameSaving) return;
    setNameSaving(true);
    setNameNotice(null);
    const res = await setMyLeaderboardName(nameDraft);
    setNameSaving(false);
    if (!res.ok) {
      setNameNotice({ tone: 'error', text: res.error.message });
      return;
    }
    setLbName({ status: 'ready', name: res.name });
    setNameEditing(false);
    setNameNotice({
      tone: 'ok',
      text: res.retroApplied ? 'Saved — the leaderboard shows your new name.' : 'Saved — new scores will use this name.',
    });
  }, [nameDraft, nameSaving]);

  // Lazy achievements evaluation on Profile open: computes any newly-provable unlocks
  // from stats + daily history and persists them (fail-soft inside the service).
  // Achievements are device-local, so this runs for guests and signed-in players alike.
  React.useEffect(() => {
    let alive = true;
    void (async () => {
      const res = await refreshAchievements();
      if (!alive) return;
      setAchievements(res.state);
    })();
    return () => {
      alive = false;
    };
  }, []);

  React.useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    (async () => {
      setLoading(true);
      const stats = await loadLocalStats();
      if (!alive) return;
      setSummary(summarizeStats(stats, { includeZen: true }));
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [signedIn]);

  // Zen Mode hides time-pressure numbers (parity with the in-game HUD and Stats screen).
  const statTiles = [
    { label: 'Puzzles Solved', value: loading || !summary ? '—' : summary.completedCount.toLocaleString(), icon: Target },
    { label: 'Win Rate', value: loading || !summary ? '—' : `${winRatePct(summary)}%`, icon: TrendingUp },
    ...(zenModeEnabled
      ? []
      : [{ label: 'Play Time', value: loading || !summary ? '—' : formatDuration(summary.playTimeMs), icon: Clock }]),
  ] as const;

  return (
    <MakeScreen style={{ paddingHorizontal: 16, paddingVertical: 12 }}>
      <View style={{ width: '100%', maxWidth: 896, alignSelf: 'center' }}>
        <MakeButton
          accessibilityLabel="Back"
          title="Back"
          variant="secondary"
          onPress={onBack}
          leftIcon={<ArrowLeft width={18} height={18} color={makeTheme.text.primary} />}
          contentStyle={{ paddingVertical: 10, paddingHorizontal: 14 }}
        />

        <MakeText weight="bold" style={{ fontSize: 32, marginTop: 12, marginBottom: 16 }}>
          Profile
        </MakeText>

        {signedIn ? (
          <>
            {/* Account card: real fields only (auth profile). */}
            <MakeCard style={{ marginBottom: 16, borderRadius: 18 }}>
              <View style={{ padding: 16 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View
                    style={{
                      width: 72,
                      height: 72,
                      borderRadius: 36,
                      borderWidth: 1,
                      borderColor: makeTheme.card.border,
                      backgroundColor: makeTheme.input.background,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <MakeText weight="bold" style={{ fontSize: 22 }}>
                      {initials(name)}
                    </MakeText>
                  </View>

                  <View style={{ flex: 1 }}>
                    <MakeText weight="bold" style={{ fontSize: 22 }} numberOfLines={1}>
                      {name}
                    </MakeText>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Mail width={14} height={14} color={makeTheme.text.muted} />
                      <MakeText tone="secondary" numberOfLines={1}>
                        {profile?.mode === 'supabase' ? profile.email ?? '—' : '—'}
                      </MakeText>
                    </View>
                  </View>
                </View>

                {/* Leaderboard name: what strangers see next to your scores. Every state is
                    visible — a load failure shows Retry rather than silently hiding the one
                    place a player can change their public name. */}
                {(
                  <View
                    style={{
                      marginTop: 14,
                      paddingTop: 14,
                      borderTopWidth: 1,
                      borderTopColor: makeTheme.card.border,
                      gap: 8,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Trophy width={14} height={14} color={makeTheme.text.muted} />
                      <MakeText tone="muted" style={{ fontSize: 10, letterSpacing: 1, textTransform: 'uppercase' }}>
                        Leaderboard name
                      </MakeText>
                    </View>

                    {lbName.status === 'loading' ? (
                      <MakeText tone="secondary">Loading…</MakeText>
                    ) : lbName.status === 'unavailable' ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <MakeText tone="secondary" style={{ fontSize: 13, flex: 1 }}>
                          Couldn’t load your leaderboard name.
                        </MakeText>
                        <MakeButton
                          title="Retry"
                          variant="secondary"
                          onPress={() => setNameLoadNonce((n) => n + 1)}
                          contentStyle={{ paddingVertical: 8, paddingHorizontal: 14 }}
                        />
                      </View>
                    ) : lbName.status === 'none' ? (
                      <MakeText tone="secondary" style={{ fontSize: 13 }}>
                        Shown after your first ranked daily. You can pick your own name here then.
                      </MakeText>
                    ) : nameEditing ? (
                      <View style={{ gap: 8 }}>
                        <TextInput
                          accessibilityLabel="Leaderboard name"
                          editable={!nameSaving}
                          value={nameDraft}
                          onChangeText={(t) => {
                            setNameDraft(t);
                            setNameNotice(null);
                          }}
                          onSubmitEditing={() => void saveLeaderboardName()}
                          placeholder="e.g. Neil"
                          placeholderTextColor={makeTheme.input.placeholder}
                          maxLength={DISPLAY_NAME_MAX_LENGTH}
                          autoCapitalize="words"
                          autoCorrect={false}
                          style={{
                            height: 44,
                            borderWidth: 1,
                            borderColor: makeTheme.input.border,
                            borderRadius: 10,
                            paddingHorizontal: 12,
                            color: makeTheme.text.primary,
                            backgroundColor: makeTheme.input.background,
                          }}
                        />
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <MakeButton
                            title={nameSaving ? 'Saving…' : 'Save'}
                            onPress={() => void saveLeaderboardName()}
                            contentStyle={{ paddingVertical: 10, paddingHorizontal: 16 }}
                          />
                          <MakeButton
                            title="Cancel"
                            variant="secondary"
                            onPress={() => {
                              setNameEditing(false);
                              setNameNotice(null);
                            }}
                            contentStyle={{ paddingVertical: 10, paddingHorizontal: 16 }}
                          />
                        </View>
                      </View>
                    ) : (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <MakeText weight="semibold" style={{ fontSize: 16, flex: 1 }} numberOfLines={1}>
                          {lbName.name ?? 'Not set'}
                        </MakeText>
                        <MakeButton
                          title={lbName.name ? 'Change' : 'Set name'}
                          variant="secondary"
                          onPress={() => {
                            setNameDraft(lbName.status === 'ready' ? (lbName.name ?? '') : '');
                            setNameNotice(null);
                            setNameEditing(true);
                          }}
                          contentStyle={{ paddingVertical: 8, paddingHorizontal: 14 }}
                        />
                      </View>
                    )}

                    {nameNotice ? (
                      <MakeText
                        accessibilityLiveRegion="polite"
                        style={{
                          fontSize: 12,
                          color: nameNotice.tone === 'error' ? makeTheme.board.errorDigit : makeTheme.text.secondary,
                        }}
                      >
                        {nameNotice.text}
                      </MakeText>
                    ) : null}
                  </View>
                )}
              </View>
            </MakeCard>

            {/* Aggregate stats (same local-first stats service as the Stats screen). */}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
              {statTiles.map(({ label, value, icon: Icon }) => (
                <MakeCard key={label} style={{ borderRadius: 18, flexGrow: 1, flexBasis: '30%' as unknown as number }}>
                  <View style={{ padding: 14, gap: 8, alignItems: 'center' }}>
                    <Icon width={20} height={20} color={makeTheme.text.muted} />
                    <MakeText weight="bold" style={{ fontSize: 20, fontVariant: ['tabular-nums'] }}>
                      {value}
                    </MakeText>
                    <MakeText tone="muted" style={{ fontSize: 12, textAlign: 'center' }}>
                      {label}
                    </MakeText>
                  </View>
                </MakeCard>
              ))}
            </View>

            {/* Real achievements: earned badges with how + when; locked ones with an honest how-to. */}
            <AchievementsSection state={achievements} style={{ marginBottom: 16 }} />

            <MakeButton
              title="Sign Out"
              variant="secondary"
              onPress={async () => {
                try {
                  await signOutAll();
                } catch {
                  // Offline/server failure: the local session is cleared regardless, so the user
                  // is genuinely signed out on this device.
                } finally {
                  // Account-scoped data must not survive into whoever signs in next on this
                  // device (in-progress puzzle, queued daily scores, stats).
                  try {
                    await clearLocalAccountScopedData();
                    await clearStoredProfile();
                  } catch {
                    // Best-effort cleanup; never block sign-out.
                  }
                  setProfile(null);
                }
              }}
              leftIcon={<LogOut width={18} height={18} color={makeTheme.text.primary} />}
            />
          </>
        ) : (
          <>
            {/* Signed out: friendly sign-in prompt, no invented data. */}
            <MakeCard style={{ borderRadius: 18 }}>
              <View style={{ padding: 24, gap: 10, alignItems: 'center' }}>
                <View
                  style={{
                    width: 72,
                    height: 72,
                    borderRadius: 36,
                    borderWidth: 1,
                    borderColor: makeTheme.card.border,
                    backgroundColor: makeTheme.input.background,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <User width={32} height={32} color={makeTheme.text.muted} />
                </View>
                <MakeText weight="bold" style={{ fontSize: 20 }}>
                  {profile?.mode === 'guest' ? `Playing as ${name}` : 'You’re not signed in'}
                </MakeText>
                <MakeText tone="secondary" style={{ fontSize: 13, textAlign: 'center', maxWidth: 420 }}>
                  {isSupabaseConfigured()
                    ? 'Sign in from the main menu to keep your progress and stats in sync across devices.'
                    : 'Your progress and stats are saved on this device.'}
                </MakeText>
              </View>
            </MakeCard>

            {/* Achievements are earned on this device, signed in or not. */}
            <AchievementsSection state={achievements} style={{ marginTop: 16 }} />
          </>
        )}

        <View style={{ height: theme.spacing.lg }} />
      </View>
    </MakeScreen>
  );
}
