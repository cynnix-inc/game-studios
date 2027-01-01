import React from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { ChevronRight, Send, Undo2 } from 'lucide-react-native';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeNotice } from '../../components/make/MakeIndicators';
import { MakeListGroup, MakeListRow } from '../../components/make/MakeList';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { opacity, size, space, type as typeScale } from '../../theme/tokens';
import { FeedbackIcon } from './FeedbackButton';
import { readDetails } from './details';
import { DrawOnPicture } from './DrawOnPicture';
import { Field, Page, TROUBLE } from './parts';
import { editDraft, goTo, hasDraft, sendDraft, useFeedback } from './useFeedback';

/** Circle it, say it, send it. */
export function SendPage({ playing }: { playing: boolean }) {
  const { theme, resolvedThemeType } = useMakeTheme();
  // The height is what the keyboard leaves of the screen.
  const { width, height } = useWindowDimensions();
  const draft = useFeedback((s) => s.draft);
  const sending = useFeedback((s) => s.sending);
  const unread = useFeedback((s) => s.unread);
  const newest = useFeedback((s) => s.newest);
  const waiting = useFeedback((s) => s.waiting);
  const [problem, setProblem] = React.useState<string | null>(null);
  if (!draft) return null;

  const keyboard = window.innerHeight - height > 120;
  const beside = width >= 640 && width > window.innerHeight * 1.1;
  // A small phone with its keyboard up: only the words and Send.
  const tight = keyboard && !beside && height < 400;
  const taking = draft.picture === 'taking';
  const picture = typeof draft.picture === 'object' && 'canvas' in draft.picture ? draft.picture : null;

  const submit = async () => {
    if (!hasDraft()) return setProblem(picture ? 'Circle something, or say what should change.' : 'Say what should change.');
    setProblem(null);
    const trouble = await sendDraft(readDetails(resolvedThemeType, playing));
    if (trouble) setProblem(trouble === 'failed' || trouble === 'changed' ? 'It couldn’t be sent. Nothing is lost: tap Send to try again.' : TROUBLE[trouble]);
  };

  return (
    <Page title="Send feedback" wide scroll={false}>
      {unread && !keyboard ? (
        <View style={{ marginBottom: space[2] }}>
          <MakeListGroup>
            <MakeListRow icon={({ size: side, color }) => <FeedbackIcon aria-hidden size={side} color={color ?? theme.accent} />}
              title={unread === 1 ? 'You have an answer to read' : `You have ${unread} answers to read`}
              onPress={() => goTo(unread === 1 && newest ? { name: 'item', id: newest } : { name: 'list' })} />
          </MakeListGroup>
        </View>
      ) : null}
      <View style={{ flex: 1, minHeight: 0, flexDirection: beside ? 'row' : 'column', gap: beside ? space[8] : space[3] }}>
        {tight ? null : (
          <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: size.touch }}>
              <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{picture ? 'Circle what you mean' : ''}</MakeText>
              {draft.lines.length ? (
                <MakeButton title="Undo" variant="text" compact disabled={sending} onPress={() => editDraft({ lines: draft.lines.slice(0, -1) })}
                  leftIcon={<Undo2 size={size.iconSm} color={theme.accent} />} />
              ) : null}
            </View>
            {picture ? (
              <DrawOnPicture picture={picture} lines={draft.lines} locked={sending}
                onLines={(lines) => { setProblem(null); editDraft({ lines }); }}
                onTouch={() => {
                  // With the phone's keyboard up the picture is small: the first touch puts the keyboard away.
                  if (keyboard) (document.activeElement as HTMLElement | null)?.blur();
                  return keyboard;
                }} />
            ) : (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space[6] }}>
                <MakeText accessibilityLiveRegion="polite" style={[typeScale.body, { color: theme.text.secondary, textAlign: 'center' }]}>
                  {taking ? 'Taking the picture…' : 'The picture didn’t work this time. Say what should change, and where.'}
                </MakeText>
              </View>
            )}
          </View>
        )}
        {/* The field's focus ring is drawn outside it: room for that, without moving it out of line. */}
        <ScrollView style={[{ flexGrow: 0, margin: -space[1] }, beside ? { width: 340 + 2 * space[1] } : { flexShrink: 0 }]} keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: space[3], padding: space[1] }}>
          <Field label="What should change?" tall maxLength={2000} editable={!sending} value={draft.words}
            onChangeText={(words) => { setProblem(null); editDraft({ words }); }} />
          {problem ? <MakeNotice tone="error" title={problem} /> : null}
          <MakeButton title={sending ? 'Sending…' : 'Send'} size="lg" disabled={sending || taking} onPress={() => void submit()}
            leftIcon={<Send size={size.icon} color={theme.button.textOnPrimary} />}
            // The keyboard stays up until it's sent, so Send doesn't move from under the finger.
            {...({ onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault() } as object)} />
          {keyboard ? null : (
            <Pressable accessibilityRole="button" accessibilityLabel={waiting ? `Earlier feedback, ${waiting} waiting for you` : 'Earlier feedback'}
              disabled={sending} onPress={() => goTo({ name: 'list' })}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: size.touch, opacity: pressed ? opacity.pressed : 1 })}>
              <MakeText style={[typeScale.callout, { flex: 1, color: theme.accent, fontWeight: '600' }]}>Earlier feedback</MakeText>
              {waiting ? <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{waiting} waiting for you</MakeText> : null}
              <ChevronRight aria-hidden size={size.icon} color={theme.text.muted} />
            </Pressable>
          )}
        </ScrollView>
      </View>
    </Page>
  );
}
