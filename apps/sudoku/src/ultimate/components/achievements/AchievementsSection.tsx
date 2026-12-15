import React from 'react';
import { Platform, View, type StyleProp, type ViewStyle } from 'react-native';
import {
  Award,
  Brain,
  CalendarCheck,
  Crown,
  Flame,
  LightbulbOff,
  Lock,
  ShieldCheck,
  Star,
  Sunrise,
  Target,
  Trophy,
  X,
  Zap,
} from 'lucide-react-native';

import { MakeListGroup, MakeListRow } from '../../../components/make/MakeList';
import { MakeSegmentedControl } from '../../../components/make/MakeSegmentedControl';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { size, space, type as typeScale } from '../../../theme/tokens';
import {
  ACHIEVEMENT_DEFS,
  ALL_AWARDS,
  HONOUR_DEFS,
  achievementCategory,
  formatUnlockDate,
  type AchievementDef,
  type AchievementId,
  type AchievementsStateV1,
} from '../../../services/achievementsModel';

type IconComponent = React.ComponentType<{ width?: number; height?: number; size?: number; color?: string }>;

/**
 * Text + existing lucide icons only (owner ruling: no artwork needed). Difficulty badges
 * reuse the same icon each difficulty already has on the Free Play setup screen.
 */
const BADGE_ICONS: Partial<Record<AchievementId, IconComponent>> = {
  first_win: Star,
  first_daily: CalendarCheck,
  no_hint_solve: LightbulbOff,
  zero_mistake_solve: ShieldCheck,
  streak_7: Flame,
  streak_30: Award,
  difficulty_novice: Sunrise,
  difficulty_skilled: Target,
  difficulty_advanced: Brain,
  difficulty_expert: Trophy,
  difficulty_fiendish: Zap,
  difficulty_ultimate: Crown,
  sudoku_x_win: X,
};
const categories = [...new Set(ALL_AWARDS.map(def => achievementCategory(def.id)))];

const filters = [
  { value: 'All', label: 'All' },
  { value: 'Earned', label: 'Earned' },
  { value: 'Locked', label: 'Locked' },
] as const;
type Filter = (typeof filters)[number]['value'];

/**
 * Shared by Profile and Progress. Earned badges with how + when, locked badges
 * with an honest how-to. Purely static (no animation, so reduced-motion is trivially
 * respected); single-column rows so it reads cleanly down to 320px.
 *
 * Look (approved Profile design): the overall total above underlined All / Earned / Locked tabs,
 * then one boxed list of groups. Group counts are written in words ("0 of 5"); the open group has
 * its own ground; a locked goal shows a lock beside its readable requirement.
 */
export function AchievementsSection({
  state,
  style,
  showHeading = true,
  counters,
}: {
  /** null while loading. */
  state: AchievementsStateV1 | null;
  style?: StyleProp<ViewStyle>;
  showHeading?: boolean;
  counters?: Partial<Record<AchievementId, string>>;
}) {
  const { theme } = useMakeTheme();
  const earnedCount = state ? ACHIEVEMENT_DEFS.filter((def) => state.unlocked[def.id]).length : 0;
  const [filter, setFilter] = React.useState<Filter>('All');
  const [expanded, setExpanded] = React.useState<string | null>('Solving skills');
  const honours = HONOUR_DEFS.filter(h => state?.unlocked[h.id]).length;
  const visible = ALL_AWARDS.filter(def => filter === 'All' || !!state?.unlocked[def.id] === (filter === 'Earned'));

  return (
    <View style={style}>
      {/* Overall total first, so the player sees what the filter below covers. */}
      <View style={{ gap: space[1], marginBottom: space[4] }}>
        {showHeading ? (
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: space[2] }}>
            <MakeText accessibilityRole="header" style={[typeScale.title2, { color: theme.text.primary }]}>
              Achievements
            </MakeText>
            <MakeText
              style={[typeScale.callout, { color: theme.text.secondary }]}
              accessibilityLabel={state ? `${earnedCount} of ${ACHIEVEMENT_DEFS.length} achievements earned` : undefined}
            >
              {state ? `${earnedCount} of ${ACHIEVEMENT_DEFS.length} earned` : ''}
            </MakeText>
          </View>
        ) : null}
        {state ? (
          <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>
            {Math.floor(100 * earnedCount / ACHIEVEMENT_DEFS.length)}% of badges · {honours} of 2 Lifetime Honours
          </MakeText>
        ) : null}
      </View>

      <View style={{ marginBottom: space[4] }}>
        <MakeSegmentedControl
          accessibilityLabel="Show achievements"
          options={filters}
          value={filter}
          onChange={(f) => {
            setFilter(f);
            const first = ALL_AWARDS.find(def => f === 'All' || !!state?.unlocked[def.id] === (f === 'Earned'));
            setExpanded(first ? achievementCategory(first.id) : null);
          }}
        />
      </View>

      {state == null ? (
        <View accessible accessibilityLabel="Achievements loading" style={{ paddingVertical: space[4] }}>
          <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>Loading…</MakeText>
        </View>
      ) : !visible.length ? (
        <MakeText style={[typeScale.body, { color: theme.text.secondary, paddingVertical: space[4] }]}>
          {filter === 'Earned' ? 'Finish any puzzle to earn First Victory.' : 'Every award is yours.'}
        </MakeText>
      ) : (
        <MakeListGroup>
          {categories.map(category => {
            const defs = visible.filter(def => achievementCategory(def.id) === category);
            if (!defs.length) return null;
            const open = expanded === category;
            const all = ALL_AWARDS.filter(def => achievementCategory(def.id) === category);
            const earned = all.filter(d => !!state.unlocked[d.id]).length;
            return (
              <View key={category}>
                {/* The open group gets its own ground so it reads as one unit. */}
                <View style={{ backgroundColor: open ? theme.card.hoverBackground : 'transparent' }}>
                  <MakeListRow
                    title={category}
                    value={`${earned} of ${all.length}`}
                    chevron={open ? 'down' : 'right'}
                    accessibilityLabel={category}
                    accessibilityHint={`${earned} of ${all.length} earned`}
                    accessibilityState={{ expanded: open }}
                    {...(Platform.OS === 'web' ? ({ 'aria-expanded': open } as unknown as object) : null)}
                    onPress={() => setExpanded(open ? null : category)}
                  />
                </View>
                {open ? (
                  <View style={{ backgroundColor: theme.input.background, paddingHorizontal: space[4] }}>
                    {defs.map((def, index) => (
                      <BadgeRow key={def.id} def={def} index={index} state={state} counter={counters?.[def.id]} />
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </MakeListGroup>
      )}
    </View>
  );
}

function BadgeRow({ def, index, state, counter }: {
  def: AchievementDef; index: number; state: AchievementsStateV1; counter?: string;
}) {
  const { theme } = useMakeTheme();
  const category = achievementCategory(def.id);
  const unlock = state.unlocked[def.id] ?? null;
  const Icon = BADGE_ICONS[def.id] ?? (category === 'Lifetime Honours' ? Crown : category === 'Journey' ? Brain : Award);
  const earnedDate = unlock ? formatUnlockDate(unlock.unlockedAtMs) : null;
  const a11yLabel = unlock
    ? `${def.name}. Earned${earnedDate ? ` ${earnedDate}` : ''}. ${def.earnedText}`
    : `${def.name}. Locked. ${def.lockedText} ${counter ?? ''}`.trim();
  return (
    <View
      accessible
      accessibilityLabel={a11yLabel}
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: space[3],
        paddingVertical: space[3],
        borderTopWidth: index === 0 ? 0 : 1,
        borderTopColor: theme.card.border,
      }}
    >
      {/* Locked: a lock (not just a fainter colour). Earned: the badge's own icon in the warm colour. */}
      <View style={{ width: size.icon, height: size.icon, alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>
        {unlock ? (
          <Icon width={size.icon} height={size.icon} size={size.icon} color={theme.warmText} />
        ) : (
          <Lock size={size.iconSm} color={theme.text.secondary} />
        )}
      </View>

      <View style={{ flex: 1, minWidth: 0 }}>
        <MakeText style={[typeScale.headline, { color: theme.text.primary }]}>{def.name}</MakeText>
        <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>
          {unlock ? def.earnedText : def.lockedText}
        </MakeText>
        {!unlock && counter ? (
          <MakeText style={[typeScale.callout, { color: theme.text.secondary, marginTop: space[1] }]}>{counter}</MakeText>
        ) : null}
        {unlock && earnedDate ? (
          <MakeText style={[typeScale.footnote, { color: theme.text.muted, marginTop: space[1] }]}>
            Earned {earnedDate}
          </MakeText>
        ) : null}
      </View>
    </View>
  );
}
