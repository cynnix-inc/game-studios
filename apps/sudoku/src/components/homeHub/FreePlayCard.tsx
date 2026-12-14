import React from 'react';
import { View, useWindowDimensions } from 'react-native';
import { Play } from 'lucide-react-native';

import { MakeButton } from '../make/MakeButton';
import { MakeCard } from '../make/MakeCard';
import { MakeText } from '../make/MakeText';
import { useMakeTheme } from '../make/MakeThemeProvider';
import type { freePlayPreview } from '../../ultimate/screens/menuModel';

type Preview = ReturnType<typeof freePlayPreview>;

// A partial version of the app mark for first launch. Never substitute it for a saved board.
const example = ([5, 3, 0, 0, 6, 4, 1, 0, 8] as const).map((digit, i) => ({ digit, given: i !== 1 && i !== 4 }));

function MiniBoard({ cells, size }: { cells: NonNullable<Preview>['cells']; size: number }) {
  const { theme } = useMakeTheme();
  return (
    <MakeCard
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: 12, borderColor: theme.board.minorLine }}
    >
      {[0, 1, 2].map((row) => (
        <View
          key={row}
          style={{
            flex: 1,
            flexDirection: 'row',
            borderBottomWidth: row === 2 ? 0 : 1,
            borderColor: theme.card.border,
          }}
        >
          {cells.slice(row * 3, row * 3 + 3).map(({ digit, given }, column) => (
            <View
              key={column}
              style={{
                flex: 1,
                alignItems: 'center',
                justifyContent: 'center',
                borderRightWidth: column === 2 ? 0 : 1,
                borderColor: theme.card.border,
              }}
            >
              <MakeText
                allowFontScaling={false}
                weight="medium"
                style={{ color: given ? theme.board.digitGiven : theme.board.digitUser, fontSize: size * 0.18 }}
              >
                {digit || ''}
              </MakeText>
            </View>
          ))}
        </View>
      ))}
    </MakeCard>
  );
}

export function FreePlayCard({
  mode,
  variant,
  difficulty,
  preview,
  onPrimary,
}: {
  mode: 'first' | 'quick' | 'resume';
  variant: string;
  difficulty: string;
  preview: Preview;
  onPrimary: () => void;
}) {
  const { width } = useWindowDimensions();
  const { theme } = useMakeTheme();
  const compact = width < 370;
  const resume = mode === 'resume';
  const title = mode === 'first' ? 'Free Play' : variant;
  const progress = preview ? ` · ${preview.filled} of ${preview.blankCount} filled` : '';
  const detail = mode === 'first' ? 'Choose a puzzle and difficulty' : difficulty + progress;
  const cells = resume ? preview?.cells : example;

  return (
    <View style={{ gap: 24 }}>
      <View testID="free-play-summary" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 9 }}>
          {mode !== 'first' ? (
            <MakeText
              tone="secondary"
              weight="semibold"
              style={{ textTransform: 'uppercase', fontSize: 12, letterSpacing: 1.7 }}
            >
              {resume ? 'Game in progress' : 'Free Play'}
            </MakeText>
          ) : null}
          <MakeText weight="bold" style={{ fontSize: compact ? 29 : 35, letterSpacing: -1.3 }}>
            {title}
          </MakeText>
          <MakeText tone="secondary" style={{ fontSize: compact ? 14 : 15, lineHeight: 21 }}>
            {detail}
          </MakeText>
        </View>
        {cells ? <MiniBoard cells={cells} size={compact ? 84 : 104} /> : null}
      </View>
      <MakeButton
        accessibilityLabel={resume ? 'Free Play resume' : 'Free Play play'}
        accessibilityHint={mode === 'first' ? detail : `${title}, ${detail}`}
        title={resume ? 'Continue' : mode === 'quick' ? 'Play again' : 'New game'}
        leftIcon={resume ? <Play size={18} color={theme.button.textOnPrimary} fill={theme.button.textOnPrimary} /> : undefined}
        onPress={onPrimary}
        radius={13}
        elevation="flat"
        contentStyle={{ minHeight: 56 }}
        titleStyle={{ fontSize: 17 }}
      />
    </View>
  );
}
