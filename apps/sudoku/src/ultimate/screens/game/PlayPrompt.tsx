import React from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import { ChevronLeft, ChevronRight, ChevronsDown, Lightbulb, X } from 'lucide-react-native';

import { MakeIconButton } from '../../../components/make/MakeIconButton';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { opacity, radius, size, space, type as typeScale } from '../../../theme/tokens';
import { announceForScreenReaders } from './overlayAccessibility';
import type { LogicHintStep } from './logicHint';
import { squareName } from './playInfoModel';

export type PlayMessage = { title: string; body: string; prompt?: string; step?: LogicHintStep };

// Split the real explanation at sentence boundaries. Many deductions have
// just one sentence, in which case the last step says what to do without placing anything.
function pagesFor(message: PlayMessage): string[] {
  if (!message.step) return [message.body || message.title];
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

/**
 * The hint card in the PlayInfo slot (design system PlayInfo + CoachPrompt): a `warm-surface`
 * ground with the technique and its square on the first line beside a separate 44px Close, and the
 * question with **Show why** on the second. Show why walks through the reasoning one step at a
 * time and never makes the move. Tips and rule reminders use the same card with a plain message.
 *
 * The card sits on an opaque base so, laid over the selected-square readout, it hides it.
 */
export function PlayPrompt({ message, dismiss, dismissLabel, tight = false, cramped = false }: {
  message: PlayMessage;
  dismiss?: () => void;
  dismissLabel: string;
  /** A short slot (under 88): no inner padding and a 36px Close. */
  tight?: boolean;
  /**
   * A very short slot (under 76, short landscape): one row, the title scrolling with the text, so
   * the title and two lines still show without a swipe.
   */
  cramped?: boolean;
}) {
  const { theme } = useMakeTheme();
  const [page, setPage] = React.useState(0);
  const [contentHeight, setContentHeight] = React.useState(0);
  const [visibleHeight, setVisibleHeight] = React.useState(0);
  const overflowing = visibleHeight > 0 && contentHeight > visibleHeight + 1;
  const HintIcon = overflowing ? ChevronsDown : Lightbulb;
  const pages = React.useMemo(() => pagesFor(message), [message]);
  const guided = !!message.step;
  const ink = theme.warmText;
  const text = pages[page] ?? pages[0]!;
  const target = message.step?.focusCell;
  const where = target == null ? null : squareName(target);
  const last = page >= pages.length - 1;
  const action = !guided || last ? null : page === 0 ? 'Show why' : 'Next step';
  // A tip with no body is one sentence: it reads as plain text, not as a bold heading.
  const plainTip = !guided && !message.body;

  React.useEffect(() => {
    const caption = guided ? 'Logic hint · ' + message.title + '. ' : plainTip ? '' : message.title + '. ';
    const place = target == null ? '' : 'Row ' + (Math.floor(target / 9) + 1) + ', column ' + (target % 9 + 1) + '. ';
    announceForScreenReaders(caption + place + (plainTip ? message.title : text));
  }, [guided, message.title, plainTip, target, text]);

  const closeSize = tight || cramped ? 36 : size.touch;
  const textStyle = cramped ? typeScale.footnote : typeScale.callout;

  const heading = (
    <View style={{ flex: cramped ? undefined : 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: space[2] }}>
      <HintIcon aria-hidden size={size.iconSm} color={ink} />
      {plainTip ? (
        <MakeText style={[textStyle, { flex: 1, color: theme.text.primary }]}>{message.title}</MakeText>
      ) : (
        <>
          <MakeText style={[textStyle, { color: ink, fontWeight: '700' }]}>{message.title}</MakeText>
          {where ? <MakeText style={[textStyle, { color: ink }]}>{where}</MakeText> : null}
        </>
      )}
    </View>
  );
  const close = dismiss ? (
    <MakeIconButton
      accessibilityLabel={dismissLabel}
      onPress={dismiss}
      icon={<X size={size.iconLg} color={ink} />}
      style={{ width: closeSize, height: closeSize, alignSelf: 'center' }}
    />
  ) : null;
  const scroll = (children: React.ReactNode) => (
    // The explanation scrolls inside the fixed slot rather than pushing the keys.
    <ScrollView
      key={page}
      testID="play-message-scroll"
      style={{ flex: 1, flexGrow: 1, flexShrink: 1 }}
      contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}
      onLayout={(event) => setVisibleHeight(event.nativeEvent.layout.height)}
      onContentSizeChange={(_, height) => setContentHeight(height)}
      nestedScrollEnabled
    >
      {children}
    </ScrollView>
  );
  const steps = (
    <>
      {guided && page > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous step"
          onPress={() => setPage((i) => i - 1)}
          style={({ pressed }) => ({
            width: closeSize, minHeight: closeSize, alignItems: 'center', justifyContent: 'center',
            opacity: pressed ? opacity.pressed : 1,
          })}
        >
          <ChevronLeft aria-hidden size={size.iconSm + 2} color={ink} />
        </Pressable>
      ) : null}
      {action ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action}
          onPress={() => setPage((i) => i + 1)}
          style={({ pressed }) => ({
            minHeight: closeSize, flexDirection: 'row', alignItems: 'center', gap: space[1],
            paddingRight: space[2], opacity: pressed ? opacity.pressed : 1,
          })}
        >
          <MakeText
            style={[textStyle, {
              color: ink, fontWeight: '600', textDecorationLine: 'underline',
              ...(Platform.OS === 'web' ? ({ textUnderlineOffset: space[1] } as object) : null),
            }]}
          >
            {action}
          </MakeText>
          <ChevronRight aria-hidden size={size.iconSm} color={ink} />
        </Pressable>
      ) : null}
    </>
  );
  const body = plainTip ? null : <MakeText style={[textStyle, { color: theme.text.primary }]}>{text}</MakeText>;

  return (
    <View style={{ width: '100%', maxHeight: '100%', borderRadius: radius.md, backgroundColor: theme.bg }}>
      <View
        testID="play-message"
        style={{
          maxHeight: '100%',
          borderRadius: radius.md,
          backgroundColor: theme.warmSurface,
          paddingVertical: tight || cramped ? 0 : space[2],
          paddingLeft: space[3],
          paddingRight: dismiss ? 0 : space[3],
        }}
      >
        {cramped ? (
          <View style={{ flexDirection: 'row', alignItems: 'stretch', gap: space[1], flexShrink: 1, minHeight: 0 }}>
            {scroll(<>{heading}{body}</>)}
            {steps}
            {close}
          </View>
        ) : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: closeSize }}>
              {heading}
              {close}
            </View>
            {plainTip ? null : (
              <View style={{ flexDirection: 'row', alignItems: 'stretch', gap: space[1], flexShrink: 1, minHeight: 0 }}>
                {scroll(body)}
                {steps}
              </View>
            )}
          </>
        )}
      </View>
    </View>
  );
}
