import React from 'react';
import { Platform, Pressable, View, useWindowDimensions, type TextStyle } from 'react-native';
import { ChevronDown, ChevronUp } from 'lucide-react-native';

import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import type { DailyLeaderboardRow, LeaderboardTab } from '../../../services/leaderboard';
import { radius, size, space, type as typeScale } from '../../../theme/tokens';
import { formatRunTime, penaltyLabel, runDetails } from '../../screens/daily/competitionModel';

type WebState = { pressed: boolean; hovered?: boolean };

const TABULAR: TextStyle['fontVariant'] = ['tabular-nums'];

/** Column widths shared by the label row and every result row, so figures line up down the list. */
export function useRankColumns() {
  const { width } = useWindowDimensions();
  const narrow = width < 360;
  return {
    place: narrow ? space[6] : space[8],
    time: narrow ? size.controlLg : space[16],
    gap: narrow ? space[1] : space[2],
  };
}

/** Rank · Player · Raw time · Score, written once above the list so rows carry only values. */
export function RankLabels() {
  const { theme } = useMakeTheme();
  const col = useRankColumns();
  const label = [typeScale.caption, { color: theme.text.secondary }];
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: col.gap,
        minHeight: space[8],
        paddingHorizontal: space[2],
        borderBottomWidth: 1,
        borderBottomColor: theme.card.border,
      }}
    >
      <MakeText style={[label, { width: col.place, textAlign: 'center' }]}>Rank</MakeText>
      <MakeText style={[label, { flex: 1, minWidth: 0 }]}>Player</MakeText>
      <MakeText style={[label, { width: col.time, textAlign: 'right' }]}>Raw time</MakeText>
      <MakeText style={[label, { width: col.time, textAlign: 'right' }]}>Score</MakeText>
      <View style={{ width: size.iconSm }} />
    </View>
  );
}

/**
 * One result (design system RankRow). The whole row is the tap target: it opens mistakes, hints and
 * penalties. The figure the list is sorted by is the bolder one. The player's own row is marked by
 * a ring and the word "you", and only ever by account id, never by matching names.
 */
export function RankRow({ row, isMe, tab }: { row: DailyLeaderboardRow; isMe: boolean; tab: LeaderboardTab }) {
  const { theme } = useMakeTheme();
  const col = useRankColumns();
  const [expanded, setExpanded] = React.useState(false);
  const byTime = tab === 'raw_time';
  const name = row.display_name?.trim() || 'Player';
  const raw = formatRunTime(row.raw_time_ms);
  const score = formatRunTime(row.score_ms);
  const Chevron = expanded ? ChevronUp : ChevronDown;
  const strong = [typeScale.headline, { color: theme.text.primary, fontVariant: TABULAR }];
  const quiet = [typeScale.callout, { color: theme.text.secondary, fontVariant: TABULAR }];
  return (
    <View
      style={{
        borderBottomWidth: 1,
        borderBottomColor: theme.card.border,
        ...(isMe ? { backgroundColor: theme.card.background, borderRadius: radius.md, borderWidth: 1, borderColor: theme.accent } : null),
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Rank ${row.rank}, ${name}${isMe ? ', you' : ''}, raw time ${raw}, score ${score}, ${expanded ? 'hide' : 'show'} breakdown`}
        accessibilityHint="Shows or hides mistakes, hints and time penalties"
        accessibilityState={{ expanded }}
        {...(Platform.OS === 'web' ? ({ 'aria-expanded': expanded } as unknown as object) : null)}
        onPress={() => setExpanded((value) => !value)}
        style={(state) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: col.gap,
          minHeight: size.row - 1,
          paddingHorizontal: space[2],
          paddingVertical: space[2],
          borderRadius: isMe ? radius.md : 0,
          backgroundColor:
            state.pressed || (Platform.OS === 'web' && Boolean((state as WebState).hovered))
              ? theme.card.hoverBackground
              : 'transparent',
        })}
      >
        <MakeText
          style={[
            typeScale.headline,
            {
              width: col.place,
              textAlign: 'center',
              fontVariant: TABULAR,
              color: row.rank === 1 ? theme.accentWarm : theme.text.secondary,
            },
          ]}
        >
          {row.rank}
        </MakeText>
        <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline', columnGap: space[1], flexWrap: expanded ? 'wrap' : 'nowrap' }}>
          <MakeText
            numberOfLines={expanded ? undefined : 1}
            style={[typeScale.body, { flexShrink: 1, fontWeight: '600', color: theme.text.primary }]}
          >
            {name}
          </MakeText>
          {isMe ? <MakeText style={[typeScale.callout, { color: theme.accent, fontWeight: '600' }]}>(you)</MakeText> : null}
        </View>
        <MakeText style={[byTime ? strong : quiet, { width: col.time, textAlign: 'right' }]}>{raw}</MakeText>
        <MakeText style={[byTime ? quiet : strong, { width: col.time, textAlign: 'right' }]}>{score}</MakeText>
        <Chevron size={size.iconSm} color={theme.text.secondary} />
      </Pressable>
      {expanded ? (
        <MakeText
          style={[typeScale.callout, { color: theme.text.secondary, paddingHorizontal: space[2], paddingBottom: space[3], paddingLeft: space[2] + col.place + col.gap }]}
        >
          {runDetails(row.mistakes_count, row.hints_used_count)} · Penalty {penaltyLabel(row.raw_time_ms, row.score_ms)}
        </MakeText>
      ) : null}
    </View>
  );
}
