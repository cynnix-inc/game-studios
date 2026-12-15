import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { ChevronLeft, ChevronsDown, Lightbulb, X } from 'lucide-react-native';

import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { announceForScreenReaders } from './overlayAccessibility';
import type { LogicHintStep } from './logicHint';

export type PlayMessage = { title: string; body: string; prompt?: string; step?: LogicHintStep };

// Split the real explanation at sentence boundaries. Many deductions have
// just one sentence, in which case Next gives an action without a placement.
function pagesFor(message: PlayMessage): string[] {
  if (!message.step) return message.body ? [message.title, message.body] : [message.title];
  const { title, prompt, body, placesDigit, eliminations } = message.step;
  const explanation = body.startsWith(title + ' — ') ? body.slice(title.length + 3) : body;
  const sentences = (explanation.charAt(0).toUpperCase() + explanation.slice(1)).split(/\.\s+/);
  const pages = [prompt.replace(title + ' · ', ''), ...sentences.map((s, i) => i < sentences.length - 1 ? s + '.' : s)];
  if (!placesDigit && eliminations && Object.keys(eliminations).length) {
    const targets = Object.entries(eliminations).map(([cell, digits]) =>
      'r' + (Math.floor(Number(cell) / 9) + 1) + 'c' + (Number(cell) % 9 + 1) + ' → ' + digits.join(', '));
    pages.push('Cross off these notes. ' + targets.join(' · '));
  } else if (pages.length === 2) {
    pages.push(placesDigit ? 'Try the missing digit in the outlined square.' : 'Check the marked squares and remove the ruled-out notes.');
  }
  return pages;
}

export function PlayPrompt({ message, dismiss, dismissLabel, tight = false }: {
  message: PlayMessage;
  dismiss?: () => void;
  dismissLabel: string;
  tight?: boolean;
}) {
  const { theme, resolvedThemeType } = useMakeTheme();
  const [page, setPage] = React.useState(0);
  const [contentHeight, setContentHeight] = React.useState(0);
  const [visibleHeight, setVisibleHeight] = React.useState(0);
  const HintIcon = visibleHeight > 0 && contentHeight > visibleHeight + 1 ? ChevronsDown : Lightbulb;
  const pages = React.useMemo(() => pagesFor(message), [message]);
  const guided = !!message.step;
  const tone = guided ? (resolvedThemeType === 'light' ? '#854000' : theme.accentWarm) : theme.accent;
  const text = pages[page] ?? pages[0]!;
  const target = message.step?.focusCell;
  const caption = guided ? 'Logic hint · ' + message.title : '';
  const last = page >= pages.length - 1;
  const action = page === 0 ? (guided ? 'Why?' : 'Details') : last ? (guided ? 'Done' : 'Less') : 'Next';
  React.useEffect(() => {
    const where = target == null ? '' : 'Row ' + (Math.floor(target / 9) + 1) + ', column ' + (target % 9 + 1) + '. ';
    announceForScreenReaders((caption ? caption + '. ' : '') + where + text);
  }, [caption, target, text]);
  return (
    <View style={{
      flexDirection: 'row', alignItems: 'center', width: '100%', maxHeight: '100%', paddingLeft: 9,
      borderWidth: guided ? 1 : 0, borderColor: tone, borderRadius: 12,
      backgroundColor: guided ? (resolvedThemeType === 'light' ? '#fff5de' : 'rgba(255,181,67,0.08)') : undefined,
    }}>
      <View testID="play-message" style={{ flex: 1, maxHeight: '100%', paddingVertical: tight ? 2 : 4 }}>
        {/* Keep the title in the scroll region so a long technique name can never crowd out the explanation. */}
        <ScrollView
          key={page}
          testID="play-message-scroll"
          style={{ flexGrow: 0, flexShrink: 1 }}
          contentContainerStyle={guided ? { paddingBottom: 1 } : undefined}
          onLayout={guided ? (event) => setVisibleHeight(event.nativeEvent.layout.height) : undefined}
          onContentSizeChange={guided ? (_, height) => setContentHeight(height) : undefined}
          nestedScrollEnabled
        >
          {guided ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <HintIcon aria-hidden size={14} color={tone} />
              <MakeText weight="semibold" style={{ flex: 1, color: tone, fontSize: 12, lineHeight: 16 }}>
                {page === 0 ? caption : message.title}
              </MakeText>
            </View>
          ) : null}
          <MakeText style={{ fontSize: 14, lineHeight: 16 }}>{text}</MakeText>
        </ScrollView>
      </View>
      {page > 0 && guided ? (
        <Pressable accessibilityRole="button" accessibilityLabel={page === 1 ? 'Less' : 'Previous'}
          onPress={() => setPage((i) => i - 1)}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <ChevronLeft aria-hidden size={19} color={tone} />
        </Pressable>
      ) : null}
      {pages.length > 1 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action}
          onPress={() => {
            if (!last) setPage(page + 1);
            else if (guided) dismiss?.();
            else setPage(0);
          }}
          style={({ pressed }) => ({
            minWidth: 48, height: 44, borderRadius: 10, justifyContent: 'center', alignItems: 'center',
            backgroundColor: pressed ? theme.button.secondaryBackground : undefined,
          })}
        >
          <MakeText weight="semibold" style={{ color: tone, fontSize: 14 }}>{action}</MakeText>
        </Pressable>
      ) : null}
      {dismiss ? (
        <Pressable accessibilityRole="button" accessibilityLabel={dismissLabel} onPress={dismiss}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <X aria-hidden size={18} color={theme.text.secondary} />
        </Pressable>
      ) : null}
    </View>
  );
}
