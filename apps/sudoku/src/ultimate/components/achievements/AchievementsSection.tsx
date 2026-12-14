import React from 'react';
import { Platform, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import {
  Award,
  Brain,
  CalendarCheck,
  ChevronDown,
  ChevronRight,
  Crown,
  Flame,
  LightbulbOff,
  ShieldCheck,
  Star,
  Sunrise,
  Target,
  Trophy,
  X,
  Zap,
} from 'lucide-react-native';

import { MakeCard } from '../../../components/make/MakeCard';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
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

type IconComponent = React.ComponentType<{ width?: number; height?: number; color?: string }>;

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
const filters = ['All', 'Earned', 'Locked'] as const;

/**
 * Shared by Profile and Progress. Earned badges with how + when, locked badges
 * with an honest how-to. Purely static (no animation, so reduced-motion is trivially
 * respected); single-column rows so it reads cleanly down to 320px.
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
  const [filter, setFilter] = React.useState<typeof filters[number]>('All');
  const [expanded, setExpanded] = React.useState<string | null>('Solving skills');
  const honours = HONOUR_DEFS.filter(h => state?.unlocked[h.id]).length;
  const visible = ALL_AWARDS.filter(def => filter === 'All' || !!state?.unlocked[def.id] === (filter === 'Earned'));

  return (
    <View style={style}>
      {showHeading ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 6,
            marginBottom: 10,
          }}
        >
          <MakeText weight="bold" style={{ fontSize: 20 }}>
            Achievements
          </MakeText>
          <MakeText tone="muted" style={{ fontSize: 13 }} accessibilityLabel={state ? `${earnedCount} of ${ACHIEVEMENT_DEFS.length} achievements earned` : undefined}>
            {state ? `${earnedCount} of ${ACHIEVEMENT_DEFS.length} earned` : ''}
          </MakeText>
        </View>
      ) : null}

      {state ? <MakeText tone="secondary" style={{ fontSize: 14, lineHeight: 20 }}>
        {Math.floor(100 * earnedCount / ACHIEVEMENT_DEFS.length)}% of badges · {honours} of 2 Lifetime Honours
      </MakeText> : null}
      <View style={{ flexDirection: 'row', marginTop: 10, marginBottom: 14 }}>
        {filters.map(f => (
          <Pressable key={f} accessibilityRole="button" accessibilityState={{ selected: filter === f }}
            {...(Platform.OS === 'web' ? { 'aria-pressed': f === filter } : null)}
            onPress={() => {
              setFilter(f);
              const first = ALL_AWARDS.find(def => f === 'All' || !!state?.unlocked[def.id] === (f === 'Earned'));
              setExpanded(first ? achievementCategory(first.id) : null);
            }}
            style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center',
              borderBottomWidth: f === filter ? 2 : 1, borderColor: f === filter ? theme.accent : theme.card.border }}>
            <MakeText weight={f === filter ? 'semibold' : 'regular'} tone={f === filter ? 'primary' : 'secondary'}>{f}</MakeText>
          </Pressable>
        ))}
      </View>
      <MakeCard style={{ borderRadius: 18 }}>
        {state == null ? (
          <View style={{ padding: 16 }} accessible accessibilityLabel="Achievements loading">
            <MakeText tone="muted" style={{ fontSize: 13 }}>
              Loading…
            </MakeText>
          </View>
        ) : (
          <View>
            {!visible.length ? <MakeText tone="secondary" style={{ padding: 14 }}>
              {filter === 'Earned' ? 'Finish any puzzle to earn First Victory.' : 'Every award is yours.'}
            </MakeText> : null}
            {categories.map(category => {
              const defs = visible.filter(def => achievementCategory(def.id) === category);
              if (!defs.length) return null;
              const open = expanded === category;
              const Arrow = open ? ChevronDown : ChevronRight;
              const all = ALL_AWARDS.filter(def => achievementCategory(def.id) === category);
              const earned = all.filter(d => !!state.unlocked[d.id]).length;
              return (
                <View key={category}>
                  <Pressable accessibilityRole="button" accessibilityLabel={category} accessibilityState={{ expanded: open }}
                    accessibilityHint={earned + ' of ' + all.length + ' earned'}
                    {...(Platform.OS === 'web' ? { 'aria-expanded': open } : null)}
                    onPress={() => setExpanded(open ? null : category)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 14, minHeight: 50 }}>
                    <MakeText weight="semibold" style={{ flex: 1, fontSize: 15 }}>{category}</MakeText>
                    <MakeText tone="secondary" style={{ fontSize: 14 }}>{earned}/{all.length}</MakeText>
                    <Arrow size={18} color={theme.text.secondary} />
                  </Pressable>
                  {open && defs.map((def, index) => (
                    <BadgeRow key={def.id} def={def} index={index} state={state} counter={counters?.[def.id]} />
                  ))}
                </View>
              );
            })}
          </View>
        )}
      </MakeCard>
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
    : `${def.name}. Locked. ${def.lockedText} ${counter ?? ''}`;
  return (
    <View
      accessible
      accessibilityLabel={a11yLabel}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 14,
        paddingVertical: 11,
        borderTopWidth: index === 0 ? 0 : 1,
        borderTopColor: theme.card.border,
      }}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 18,
          borderWidth: 1,
          borderColor: theme.card.border,
          backgroundColor: theme.input.background,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: unlock ? 1 : 0.6,
        }}
      >
        <Icon width={18} height={18} color={unlock ? theme.accentWarm : theme.text.muted} />
      </View>

      <View style={{ flex: 1, minWidth: 0 }}>
        <MakeText
          weight="semibold"
          tone={unlock ? 'primary' : 'secondary'}
          style={{ fontSize: 14 }}
        >
          {def.name}
        </MakeText>
        <MakeText tone="secondary" style={{ fontSize: 14, lineHeight: 19 }}>
          {unlock ? def.earnedText : def.lockedText}
        </MakeText>
        {!unlock && counter ? (
          <MakeText tone="secondary" style={{ fontSize: 13, marginTop: 3 }}>{counter}</MakeText>
        ) : null}
        {unlock && earnedDate ? (
          <MakeText tone="muted" style={{ fontSize: 11, marginTop: 2 }}>
            Earned {earnedDate}
          </MakeText>
        ) : null}
      </View>
    </View>
  );
}
