import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import {
  Award,
  Brain,
  CalendarCheck,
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
  formatUnlockDate,
  type AchievementId,
  type AchievementsStateV1,
} from '../../../services/achievementsModel';

type IconComponent = React.ComponentType<{ width?: number; height?: number; color?: string }>;

/**
 * Text + existing lucide icons only (owner ruling: no artwork needed). Difficulty badges
 * reuse the same icon each difficulty already has on the Free Play setup screen.
 */
const BADGE_ICONS: Record<AchievementId, IconComponent> = {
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

/**
 * The Profile screen's achievements list: earned badges with how + when, locked badges
 * with an honest how-to. Purely static (no animation, so reduced-motion is trivially
 * respected); single-column rows so it reads cleanly down to 320px.
 */
export function AchievementsSection({
  state,
  style,
}: {
  /** null while loading. */
  state: AchievementsStateV1 | null;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useMakeTheme();
  const earnedCount = state ? ACHIEVEMENT_DEFS.filter((def) => state.unlocked[def.id]).length : 0;

  return (
    <View style={style}>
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

      <MakeCard style={{ borderRadius: 18 }}>
        {state == null ? (
          <View style={{ padding: 16 }} accessible accessibilityLabel="Achievements loading">
            <MakeText tone="muted" style={{ fontSize: 13 }}>
              Loading…
            </MakeText>
          </View>
        ) : (
          <View>
            {ACHIEVEMENT_DEFS.map((def, index) => {
              const unlock = state.unlocked[def.id] ?? null;
              const Icon = BADGE_ICONS[def.id];
              const earnedDate = unlock ? formatUnlockDate(unlock.unlockedAtMs) : null;
              const a11yLabel = unlock
                ? `${def.name}. Earned${earnedDate ? ` ${earnedDate}` : ''}. ${def.earnedText}`
                : `${def.name}. Locked. ${def.lockedText}`;
              return (
                <View
                  key={def.id}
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
                    <MakeText tone={unlock ? 'secondary' : 'muted'} style={{ fontSize: 12, lineHeight: 16 }}>
                      {unlock ? def.earnedText : def.lockedText}
                    </MakeText>
                    {unlock && earnedDate ? (
                      <MakeText tone="muted" style={{ fontSize: 11, marginTop: 2 }}>
                        Earned {earnedDate}
                      </MakeText>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </MakeCard>
    </View>
  );
}
