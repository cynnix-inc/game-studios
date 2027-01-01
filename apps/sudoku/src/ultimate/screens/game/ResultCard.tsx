import React from 'react';
import { Animated, Easing, Image, Platform, View, type ImageSourcePropType } from 'react-native';
import { AlertTriangle, Award, Flame, Trophy, type LucideIcon } from 'lucide-react-native';

import { MakeButton } from '../../../components/make/MakeButton';
import { MakeCard } from '../../../components/make/MakeCard';
import { MakeListGroup, MakeListRow } from '../../../components/make/MakeList';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { radius, size, space, type as typeScale } from '../../../theme/tokens';
import type { CelebrationTimings } from '../../motion/celebration';
import type { DailyStatusNote } from './dailyResultModel';

export type UnlockedAchievement = { id: string; name: string; earnedText: string };

export type ResultAction = {
  id: string;
  title: string;
  /** Spoken name when it differs from the word. */
  spoken?: string;
  hint?: string;
  icon: LucideIcon;
  onPress: () => void;
  disabled?: boolean;
};

const MEDALLION = 64;

/**
 * The win medallion: a trophy on a `warm-surface` disc. With reduced motion it renders in its final
 * state; the celebration is decoration only, every number on the card is text.
 *
 * Module scope on purpose: the game screen re-renders every second while the timer runs, and a
 * component declared inside it would be a new type on every tick, restarting the animation forever.
 */
function Medallion({ failed, timings }: { failed: boolean; timings: CelebrationTimings }) {
  const { theme } = useMakeTheme();
  const animate = timings.animate && !failed;
  const pop = React.useRef(new Animated.Value(animate ? 0 : 1)).current;
  const pulse = React.useRef(new Animated.Value(0)).current;
  const ink = failed ? theme.danger.text : theme.warmText;

  React.useEffect(() => {
    if (!animate) {
      pop.setValue(1);
      pulse.setValue(0);
      return;
    }
    const animation = Animated.parallel([
      Animated.timing(pop, {
        toValue: 1,
        duration: timings.iconPopMs,
        easing: Easing.out(Easing.back(1.6)),
        useNativeDriver: Platform.OS !== 'web',
      }),
      Animated.loop(
        Animated.timing(pulse, {
          toValue: 1,
          duration: timings.ringPulseMs,
          easing: Easing.out(Easing.quad),
          useNativeDriver: Platform.OS !== 'web',
        }),
        { iterations: timings.ringPulses },
      ),
    ]);
    animation.start();
    return () => animation.stop();
  }, [animate, pop, pulse, timings]);

  return (
    <View style={{ width: MEDALLION, height: MEDALLION, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' }}>
      {animate ? Array.from({ length: 10 }, (_, index) => {
        const angle = index * Math.PI / 5;
        const distance = MEDALLION * (index % 2 ? 0.78 : 0.94);
        const travel = (axis: number) => pulse.interpolate({ inputRange: [0, 1], outputRange: [axis * MEDALLION * 0.42, axis * distance] });
        return (
          <Animated.View key={index} pointerEvents="none" style={{
            position: 'absolute', width: 4, height: index % 2 ? 4 : 9, borderRadius: 3, backgroundColor: ink,
            opacity: pulse.interpolate({ inputRange: [0, 0.18, 1], outputRange: [0, 1, 0] }),
            transform: [{ translateX: travel(Math.sin(angle)) }, { translateY: travel(-Math.cos(angle)) }, { rotate: angle + 'rad' }],
          }} />
        );
      }) : null}
      <View pointerEvents="none" style={{
        position: 'absolute', width: MEDALLION, height: MEDALLION, borderRadius: radius.full,
        backgroundColor: failed ? theme.danger.surface : theme.warmSurface,
      }} />
      {animate ? (
        <Animated.View pointerEvents="none" style={{
          position: 'absolute', width: MEDALLION, height: MEDALLION, borderRadius: radius.full, borderWidth: 2, borderColor: ink,
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
          transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.45] }) }],
        }} />
      ) : null}
      <Animated.View style={{ transform: [{ scale: pop }] }}>
        {failed ? <AlertTriangle aria-hidden size={32} color={ink} /> : <Trophy aria-hidden size={32} color={ink} />}
      </Animated.View>
    </View>
  );
}

/** All unlocks in one outlined row that opens in place, instead of one celebration each. */
function ResultAchievements({ items }: { items: readonly UnlockedAchievement[] }) {
  const { theme } = useMakeTheme();
  const [expanded, setExpanded] = React.useState(false);
  const label = items.length === 1 ? '1 achievement unlocked' : `${items.length} achievements unlocked`;
  return (
    <MakeListGroup>
      <View>
        <MakeListRow
          icon={Award}
          title={label}
          chevron={expanded ? 'up' : 'down'}
          accessibilityLabel={label}
          accessibilityState={{ expanded }}
          {...(Platform.OS === 'web' ? ({ 'aria-expanded': expanded } as object) : null)}
          onPress={() => setExpanded((open) => !open)}
        />
        {expanded ? (
          <View style={{ gap: space[3], paddingLeft: space[4] + size.icon + space[3], paddingRight: space[4], paddingBottom: space[4] }}>
            {items.map((item) => (
              <View key={item.id} accessible accessibilityLabel={`Achievement unlocked: ${item.name}. ${item.earnedText}`} style={{ gap: 2 }}>
                <MakeText style={[typeScale.headline, { color: theme.text.primary }]}>{item.name}</MakeText>
                {item.earnedText ? (
                  <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{item.earnedText}</MakeText>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </MakeListGroup>
  );
}

/**
 * The compact result screen (design system ResultSummary): one celebration with one date, the
 * score beside the streak and penalty summary, the unlocks in one row, a guest's sign-in offer for
 * the NEXT Daily, then one primary action and a row of labelled follow-ups.
 */
export function ResultCard({
  failed,
  kicker,
  headline,
  why,
  compact,
  timings,
  art,
  stat,
  side,
  warning,
  achievements,
  rewardSummary,
  note,
  onSignIn,
  saveError,
  primary,
  actions,
  shareText,
}: {
  failed: boolean;
  /** "Daily Challenge · Mon, Dec 14 · Novice". */
  kicker: string;
  headline: string;
  /** "No mistakes. No hints." as spoken pieces. */
  why: React.ReactNode;
  /** Under 740 tall the result word steps down from `display` to `title1`. */
  compact: boolean;
  timings: CelebrationTimings;
  /** Free Play's scene art replaces the medallion (one celebration). */
  art: ImageSourcePropType | null;
  /** The number on the left: Daily score or Time. */
  stat: { label: string; value: string; spoken: string } | null;
  /** Right of the number: the streak, the penalty summary, and a personal best when there is one. */
  side: { streak: number | null; line: string | null; spokenLine?: string; extra: string | null } | null;
  warning: React.ReactNode;
  achievements: readonly UnlockedAchievement[];
  rewardSummary: string | null;
  note: DailyStatusNote | null;
  onSignIn?: () => void;
  saveError: string | null;
  primary: { title: string; icon: LucideIcon; onPress: () => void; disabled?: boolean };
  actions: readonly ResultAction[];
  shareText: string | null;
}) {
  const { theme } = useMakeTheme();
  const PrimaryIcon = primary.icon;
  const hasSide = !!side && (side.streak != null || !!side.line || !!side.extra);
  return (
    <View style={{ width: '100%', maxWidth: size.sheet, gap: compact ? space[4] : space[6] }}>
      <View style={{ alignItems: 'center', gap: space[2] }}>
        {art ? (
          <Image aria-hidden source={art} resizeMode="cover" accessible={false}
            style={{ width: '100%', height: 140, borderRadius: radius.lg, marginBottom: space[2] }} />
        ) : (
          <Medallion failed={failed} timings={timings} />
        )}
        <MakeText style={[typeScale.callout, { color: theme.text.secondary, textAlign: 'center' }]}>{kicker}</MakeText>
        <MakeText accessibilityRole="header" style={[compact ? typeScale.title1 : typeScale.display, { color: theme.text.primary, textAlign: 'center' }]}>
          {headline}
        </MakeText>
        <MakeText style={[typeScale.body, { color: theme.text.secondary, textAlign: 'center' }]}>{why}</MakeText>
      </View>
      {warning}

      {stat ? (
        <MakeCard style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: compact ? space[4] : space[6], paddingHorizontal: space[4] }}>
          <View accessible accessibilityLabel={stat.spoken}
            style={{ flex: 1, alignItems: 'center', borderRightWidth: hasSide ? 1 : 0, borderRightColor: theme.control.border }}>
            <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{stat.label}</MakeText>
            <MakeText style={[typeScale.numeralXl, { color: theme.text.primary, fontVariant: ['tabular-nums'] }]}>{stat.value}</MakeText>
          </View>
          {hasSide ? (
            <View style={{ flex: 1, alignItems: 'center', gap: space[1], paddingHorizontal: space[2] }}>
              {side.streak != null ? (
                <View accessible accessibilityLabel={`Daily streak: ${side.streak} ${side.streak === 1 ? 'day' : 'days'}`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
                  <Flame aria-hidden size={size.icon} color={theme.warmText} />
                  <MakeText style={[typeScale.headline, { color: theme.warmText }]}>{side.streak}-day streak</MakeText>
                </View>
              ) : null}
              {side.line ? (
                <MakeText accessibilityLabel={side.spokenLine}
                  style={[typeScale.footnote, { color: theme.text.secondary, textAlign: 'center' }]}>
                  {side.line}
                </MakeText>
              ) : null}
              {side.extra ? (
                <MakeText accessibilityLiveRegion="polite"
                  style={[typeScale.callout, { color: theme.accent, fontWeight: '600', textAlign: 'center' }]}>
                  {side.extra}
                </MakeText>
              ) : null}
            </View>
          ) : null}
        </MakeCard>
      ) : null}

      {achievements.length > 0 ? <ResultAchievements items={achievements} /> : null}
      {rewardSummary ? (
        <MakeText accessibilityLiveRegion="polite" style={[typeScale.callout, { color: theme.text.secondary, textAlign: 'center' }]}>
          {rewardSummary}
        </MakeText>
      ) : null}

      {note ? (
        <View testID="result-status" style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }} accessibilityLiveRegion="polite">
            <MakeText accessibilityRole={note.alert ? 'alert' : undefined}
              style={[note.body ? typeScale.headline : typeScale.callout, { color: note.alert ? theme.danger.text : note.body ? theme.text.primary : theme.text.secondary }]}>
              {note.title}
            </MakeText>
            {note.body ? <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{note.body}</MakeText> : null}
          </View>
          {note.signIn && onSignIn ? (
            <MakeButton title="Sign in" variant="text" compact onPress={onSignIn}
              accessibilityHint="Sign in so your next Daily can be ranked" />
          ) : null}
        </View>
      ) : null}

      <View style={{ gap: space[2] }}>
        {saveError ? (
          <MakeText accessibilityRole="alert" style={[typeScale.callout, { color: theme.danger.text, textAlign: 'center' }]}>
            {saveError}
          </MakeText>
        ) : null}
        <MakeButton
          title={primary.title}
          accessibilityLabel={primary.title}
          size="lg"
          disabled={primary.disabled}
          onPress={primary.onPress}
          leftIcon={<PrimaryIcon size={size.icon} color={theme.button.textOnPrimary} />}
        />
        <View style={{ flexDirection: 'row', gap: space[1] }}>
          {actions.map(({ id, title, spoken, hint, icon: Icon, onPress, disabled }) => (
            <MakeButton
              key={id}
              title={title}
              accessibilityLabel={spoken ?? title}
              accessibilityHint={hint}
              variant="text"
              stack
              disabled={disabled}
              onPress={onPress}
              leftIcon={<Icon size={size.icon} color={theme.accent} />}
              titleStyle={typeScale.caption}
              contentStyle={{ minHeight: size.row, paddingHorizontal: 0 }}
              style={{ flex: 1 }}
            />
          ))}
        </View>
        {shareText ? (
          <MakeText selectable style={[typeScale.callout, { color: theme.text.secondary, textAlign: 'center' }]}>{shareText}</MakeText>
        ) : null}
      </View>
    </View>
  );
}
