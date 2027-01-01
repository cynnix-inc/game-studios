import React from 'react';
import { Platform, TextInput, View, useWindowDimensions } from 'react-native';
import { User } from 'lucide-react-native';

import type { PlayerProfile } from '@cynnix-studios/game-foundation';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeCard } from '../../components/make/MakeCard';
import { MakeNotice } from '../../components/make/MakeIndicators';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeScreenHeader } from '../../components/make/MakeScreenHeader';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { radius, size, space, type as typeScale } from '../../theme/tokens';
import { AchievementsSection } from '../components/achievements/AchievementsSection';
import { refreshAchievements } from '../../services/achievements';
import type { AchievementsStateV1 } from '../../services/achievementsModel';
import { activeAccountId } from '../../services/accountScope';
import { progressVersion, subscribeProgress } from '../../services/progression';
import { AccountSavePanel } from '../components/AccountSavePanel';
import { useUnsavedRecords } from '../components/RecordSaveWarning';
import { isSupabaseConfigured } from '../../services/backendConfig';

import { DISPLAY_NAME_MAX_LENGTH, ensureDefaultLeaderboardName, isAutoAssignedName, setMyLeaderboardName } from '../../services/leaderboardName';
import { playerInitials } from '../../services/playerInitials';
import { rememberPublicName } from '../../bootstrap/publicName';
import { loadLocalStats, observeStats, statsVersion } from '../../services/stats';
import { summarizeStats, winRatePct, type StatsSummary } from '../../services/statsSummary';
import { getSettingsToggles } from '../../services/settingsModel';
import { useSettingsStore } from '../../state/useSettingsStore';


function displayName(profile: PlayerProfile | null): string {
  if (!profile) return 'Guest';
  if (profile.mode === 'guest') return profile.displayName;
  return profile.displayName ?? profile.email ?? 'Account';
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours <= 0) return `${minutes}m`;
  return `${hours}h ${minutes.toString().padStart(2, '0')}m`;
}

export function UltimateProfileScreen({ profile, onBack, backLabel = 'Back to Home' }: {
  profile: PlayerProfile | null;
  onBack: () => void;
  /** Spoken name of the back arrow: where it returns (Home, or Settings when opened from there). */
  backLabel?: string;
}) {
  const { theme: makeTheme } = useMakeTheme();
  const name = displayName(profile);
  const settings = useSettingsStore((s) => s.settings);
  const toggles = settings ? getSettingsToggles(settings) : null;
  const zenModeEnabled = !!toggles?.zenMode;

  const signedIn = profile?.mode === 'supabase';
  const owner = signedIn ? profile.userId : null;

  const [loading, setLoading] = React.useState(true);
  const [summary, setSummary] = React.useState<StatsSummary | null>(null);
  const statsRevision = React.useSyncExternalStore(observeStats, statsVersion, statsVersion);
  const unsaved = useUnsavedRecords();
  const progressRevision = React.useSyncExternalStore(subscribeProgress, progressVersion, progressVersion);
  const [collection, setCollection] = React.useState<{ owner: string | null; state: AchievementsStateV1 }>();
  const achievements = owner === activeAccountId() && collection?.owner === owner ? collection.state : null;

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
        ensureDefaultLeaderboardName(owner ?? undefined),
        new Promise<{ applied: false; reason: 'error' }>((resolve) =>
          setTimeout(() => resolve({ applied: false, reason: 'error' }), 12_000),
        ),
      ]);
      if (!alive) return;
      if (res.applied) {
        setLbName({ status: 'ready', name: res.name });
        if (owner) void rememberPublicName(owner, res.name);
        setNameNotice({ tone: 'ok', text: 'We picked this name from your account. You can change it any time.' });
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
      if (owner && res.name && !isAutoAssignedName(res.name)) void rememberPublicName(owner, res.name);
    })();
    return () => {
      alive = false;
    };
  }, [signedIn, owner, nameLoadNonce]);

  const saveLeaderboardName = React.useCallback(async () => {
    if (nameSaving) return;
    setNameSaving(true);
    setNameNotice(null);
    const res = await setMyLeaderboardName(nameDraft, owner ?? undefined);
    setNameSaving(false);
    if (!res.ok) {
      setNameNotice({ tone: 'error', text: res.error.message });
      return;
    }
    setLbName({ status: 'ready', name: res.name });
    if (owner) void rememberPublicName(owner, res.name);
    setNameEditing(false);
    setNameNotice({
      tone: 'ok',
      text: res.retroApplied ? 'Saved. Rankings now show your new name.' : 'Saved. New scores will use this name.',
    });
  }, [nameDraft, nameSaving, owner]);

  // The account may change while its verified history is being downloaded.
  React.useEffect(() => {
    if (owner !== activeAccountId()) return;
    let alive = true;
    void (async () => {
      const res = await refreshAchievements();
      if (!alive) return;
      setCollection({ owner, state: res.state });
    })();
    return () => {
      alive = false;
    };
  }, [owner, progressRevision]);

  React.useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    (async () => {
      setLoading(true);
      const stats = await loadLocalStats(owner);
      if (!alive) return;
      setSummary(summarizeStats(stats, { includeZen: true }));
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [signedIn, owner, progressRevision, statsRevision]);

  // Zen Mode hides time-pressure numbers (parity with the in-game HUD and Stats screen).
  // The label leads and names the number; no decorative icons (they crowded the labels on phones).
  const statTiles = [
    { label: 'Solved', value: loading || !summary ? '—' : summary.completedCount.toLocaleString() },
    { label: 'Win rate', value: loading || !summary ? '—' : `${winRatePct(summary)}%` },
    ...(zenModeEnabled
      ? []
      : [{ label: 'Play time', value: loading || !summary ? '—' : formatDuration(summary.playTimeMs) }]),
  ] as const;

  const { width } = useWindowDimensions();
  // From 1000 wide the account stays beside the awards (a sticky-feeling left column).
  const wide = width >= 1000;
  const email = profile?.mode === 'supabase' ? profile.email ?? null : null;

  const identity = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
      <View
        style={{
          width: size.controlLg,
          height: size.controlLg,
          borderRadius: radius.full,
          backgroundColor: makeTheme.card.background,
          borderWidth: 1,
          borderColor: makeTheme.card.border,
          alignItems: 'center',
          justifyContent: 'center',
        }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <MakeText style={[typeScale.title3, { color: makeTheme.text.primary }]}>{playerInitials(name)}</MakeText>
      </View>
      {/* The account address shows once, labelled, and apart from the public name below. */}
      <View style={{ flex: 1, minWidth: 0 }} accessible accessibilityLabel={`Signed in as ${email ?? name}`}>
        <MakeText style={[typeScale.callout, { color: makeTheme.text.secondary }]}>Signed in as</MakeText>
        <MakeText
          style={[
            typeScale.title3,
            { color: makeTheme.text.primary },
            Platform.OS === 'web' ? ({ overflowWrap: 'anywhere' } as unknown as object) : null,
          ]}
        >
          {email ?? name}
        </MakeText>
      </View>
    </View>
  );

  // Public name: what strangers see next to scores. Kept apart from the account details (rule X8).
  // Every state is visible: a load failure shows the error with Retry beside it, rather than
  // silently hiding the one place a player can change their public name.
  const publicName = (
    <View style={{ gap: space[2] }}>
      {lbName.status === 'unavailable' ? (
        <MakeNotice
          tone="error"
          title="Public name"
          detail="Couldn’t load the name shown in Rankings."
          action={
            <MakeButton
              title="Retry"
              variant="secondary"
              accessibilityLabel="Retry loading public name"
              onPress={() => setNameLoadNonce((n) => n + 1)}
              contentStyle={{ paddingHorizontal: space[3] }}
            />
          }
        />
      ) : (
        <MakeCard>
          <View style={{ padding: space[4], gap: space[3] }}>
            {lbName.status === 'loading' ? (
              <View style={{ gap: space[1] }}>
                <MakeText style={[typeScale.callout, { color: makeTheme.text.secondary }]}>Public name</MakeText>
                <MakeText style={[typeScale.body, { color: makeTheme.text.secondary }]}>Loading…</MakeText>
              </View>
            ) : lbName.status === 'none' ? (
              <View style={{ gap: space[1] }}>
                <MakeText style={[typeScale.headline, { color: makeTheme.text.primary }]}>Public name</MakeText>
                <MakeText style={[typeScale.callout, { color: makeTheme.text.secondary }]}>
                  Shown in Rankings after your first ranked Daily. You can pick your own name here then.
                </MakeText>
              </View>
            ) : nameEditing ? (
              <View style={{ gap: space[3] }}>
                <View style={{ gap: space[2] }}>
                  <MakeText style={[typeScale.callout, { color: makeTheme.text.secondary }]}>Public name</MakeText>
                  <TextInput
                    accessibilityLabel="Public name"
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
                    style={[
                      typeScale.body,
                      {
                        height: size.control,
                        borderWidth: 1,
                        borderColor: makeTheme.input.border,
                        borderRadius: radius.md,
                        paddingHorizontal: space[4],
                        paddingVertical: 0,
                        color: makeTheme.input.text,
                        backgroundColor: makeTheme.input.background,
                      },
                    ]}
                  />
                </View>
                <View style={{ flexDirection: 'row', gap: space[2] }}>
                  <MakeButton
                    title={nameSaving ? 'Saving…' : 'Save name'}
                    disabled={nameSaving}
                    onPress={() => void saveLeaderboardName()}
                    style={{ flex: 1 }}
                  />
                  <MakeButton
                    title="Cancel"
                    variant="secondary"
                    onPress={() => {
                      setNameEditing(false);
                      setNameNotice(null);
                    }}
                    style={{ flex: 1 }}
                  />
                </View>
              </View>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <MakeText style={[typeScale.callout, { color: makeTheme.text.secondary }]}>Public name</MakeText>
                  <MakeText style={[typeScale.headline, { color: makeTheme.text.primary }]} numberOfLines={1}>
                    {lbName.status === 'ready' ? (lbName.name ?? 'Not set') : 'Not set'}
                  </MakeText>
                </View>
                <MakeButton
                  title={lbName.status === 'ready' && lbName.name ? 'Change' : 'Set name'}
                  variant="text"
                  accessibilityLabel={lbName.status === 'ready' && lbName.name ? 'Change public name' : 'Set public name'}
                  onPress={() => {
                    setNameDraft(lbName.status === 'ready' ? (lbName.name ?? '') : '');
                    setNameNotice(null);
                    setNameEditing(true);
                  }}
                />
              </View>
            )}
          </View>
        </MakeCard>
      )}

      {nameNotice?.tone === 'error' ? (
        <MakeNotice tone="error" title="Couldn’t save the name" detail={nameNotice.text} />
      ) : nameNotice ? (
        <MakeText accessibilityLiveRegion="polite" style={[typeScale.footnote, { color: makeTheme.text.secondary }]}>
          {nameNotice.text}
        </MakeText>
      ) : null}
    </View>
  );

  // Aggregate stats (same local-first stats service as the Stats screen): label above, bigger value below.
  const stats = (
    <View style={{ flexDirection: 'row', gap: space[2] }}>
      {statTiles.map(({ label, value }) => (
        <MakeCard key={label} style={{ flex: 1, minWidth: 0 }}>
          <View
            accessible
            accessibilityLabel={`${label}: ${value}`}
            style={{ paddingVertical: space[3], paddingHorizontal: space[1], alignItems: 'center', gap: space[1] }}
          >
            <MakeText style={[typeScale.callout, { color: makeTheme.text.secondary }]}>{label}</MakeText>
            <MakeText
              numberOfLines={1}
              style={[typeScale.title1, { color: makeTheme.text.primary, fontVariant: ['tabular-nums'] }]}
            >
              {value}
            </MakeText>
          </View>
        </MakeCard>
      ))}
    </View>
  );

  return (
    <MakeScreen style={{ paddingBottom: space[8] }}>
      <View style={{ width: '100%', maxWidth: wide ? size.dialog + size.column + space[12] : size.column, alignSelf: 'center' }}>
        <MakeScreenHeader title="Profile" onBack={onBack} backLabel={backLabel} />

        {signedIn ? (
          <View
            style={{
              marginTop: space[4],
              flexDirection: wide ? 'row' : 'column',
              alignItems: wide ? 'flex-start' : 'stretch',
              columnGap: space[12],
              rowGap: space[8],
            }}
          >
            {/* Account: who you are, the public name, the numbers, what is saved where, Sign out. */}
            <View style={{ gap: space[5], ...(wide ? { width: size.dialog } : null) }}>
              {identity}
              {publicName}
              {stats}
              <AccountSavePanel key={profile.userId} owner={profile.userId} />
            </View>

            {/* Awards: beside the account on desktop, below it on a phone. */}
            <View
              style={
                wide
                  ? {
                      width: size.column,
                      borderLeftWidth: 1,
                      borderLeftColor: makeTheme.card.border,
                      paddingLeft: space[8],
                    }
                  : null
              }
            >
              <AchievementsSection state={achievements} />
            </View>
          </View>
        ) : (
          <View style={{ marginTop: space[4], gap: space[5] }}>
            {/* Signed out: friendly sign-in prompt, no invented data. */}
            <MakeCard>
              <View style={{ padding: space[6], gap: space[3], alignItems: 'center' }}>
                <View
                  style={{
                    width: size.controlLg + space[4],
                    height: size.controlLg + space[4],
                    borderRadius: radius.full,
                    borderWidth: 1,
                    borderColor: makeTheme.card.border,
                    backgroundColor: makeTheme.input.background,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <User size={size.iconLg + space[2]} color={makeTheme.text.secondary} />
                </View>
                <MakeText accessibilityRole="header" style={[typeScale.title3, { color: makeTheme.text.primary, textAlign: 'center' }]}>
                  {profile?.mode === 'guest' ? `Playing as ${name}` : 'You’re not signed in'}
                </MakeText>
                <MakeText style={[typeScale.callout, { color: makeTheme.text.secondary, textAlign: 'center', maxWidth: size.dialog }]}>
                  {isSupabaseConfigured()
                    ? 'Sign in from Home to keep your progress and stats in sync across devices.'
                    : unsaved ? 'Some records are waiting to save on this device.' : 'Your progress and stats are saved on this device.'}
                </MakeText>
              </View>
            </MakeCard>

            {/* Unattributed device records stay in the guest collection. */}
            <AchievementsSection state={achievements} />
          </View>
        )}
      </View>
    </MakeScreen>
  );
}
