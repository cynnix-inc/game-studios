import React from 'react';
import { Image, View } from 'react-native';
import { Check, ExternalLink, Users } from 'lucide-react-native';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeCard } from '../../components/make/MakeCard';
import { MakeNotice } from '../../components/make/MakeIndicators';
import { LIST_GROUP_GAP, MakeListGroup, MakeListRow } from '../../components/make/MakeList';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { radius, size, space, type as typeScale } from '../../theme/tokens';
import { troubleOf, type Trouble } from './api';
import { groupItems, linkFor, shortDate, siteOf, splitReplies, TEST_SITE, titleOf, type Item, type ListedItem, type Reply } from './model';
import { Field, Page, TROUBLE } from './parts';
import { askFeedback, checkAnswers, goTo, useFeedback } from './useFeedback';

const photo = (base64: string) => 'data:image/jpeg;base64,' + base64;

/** What a page shows until what it asked for is there. */
function Waiting({ trouble, onRetry }: { trouble: Trouble | null; onRetry: () => void }) {
  const { theme } = useMakeTheme();
  return trouble ? (
    <MakeNotice tone="error" title={TROUBLE[trouble]} action={<MakeButton title="Retry" variant="text" onPress={onRetry} />} />
  ) : <MakeText style={[typeScale.body, { color: theme.text.secondary }]}>Loading…</MakeText>;
}

/** Everything this player sent, what needs them first. The owner sees what everyone sent. */
export function ListPage() {
  const { theme } = useMakeTheme();
  const items = useFeedback((s) => s.items);
  const owner = useFeedback((s) => s.access?.owner === true);
  const [trouble, setTrouble] = React.useState<Trouble | null>(null);
  const load = React.useCallback(() => {
    setTrouble(null);
    askFeedback<ListedItem[]>('list').then((all) => useFeedback.setState({ items: all }), (error: unknown) => setTrouble(troubleOf(error)));
  }, []);
  React.useEffect(load, [load]);

  return (
    <Page title="Earlier feedback">
      <View style={{ gap: LIST_GROUP_GAP }}>
        {!items || trouble ? <Waiting trouble={trouble} onRetry={load} /> : null}
        {items && !items.length ? (
          <MakeText style={[typeScale.body, { color: theme.text.secondary }]}>Nothing has been sent yet.</MakeText>
        ) : null}
        {groupItems(items ?? []).map((group) => (
          <MakeListGroup key={group.title} label={group.title} labelSize="headline">
            {group.items.map((item) => (
              <MakeListRow
                key={item.id}
                icon={() => item.small ? (
                  <Image source={{ uri: photo(item.small) }} aria-hidden style={{ width: 56, height: 56, borderRadius: radius.sm }} />
                ) : null}
                title={titleOf(item)}
                subtitle={[item.mine ? null : item.by, shortDate(item.created_at), item.place].filter(Boolean).join(' · ')}
                value={item.unread ? 'New' : undefined}
                onPress={() => goTo({ name: 'item', id: item.id })}
              />
            ))}
          </MakeListGroup>
        ))}
        {owner ? (
          <MakeListGroup>
            <MakeListRow icon={Users} title="Who can send feedback" onPress={() => goTo({ name: 'people' })} />
          </MakeListGroup>
        ) : null}
      </View>
    </Page>
  );
}

const SAID: Record<Reply['kind'], string> = {
  question: 'Question', testing: 'Ready to try', closed: 'Answer', live: 'In the live game', note: 'Note, for the owner only',
  good: 'Looks good', not_yet: 'Not yet', answer: 'Answer',
};
const STANDS: Record<Item['status'], string | null> = {
  new: 'Not done yet. When there’s an answer, the feedback button shows a number.',
  good: 'Looks good. It waits to go live now.',
  live: 'Done. It’s in the live game.',
  question: null, testing: null, closed: null,
};

/** One item: the picture, what was said, and the answer with what can be said back. */
export function ItemPage({ id }: { id: number }) {
  const { theme } = useMakeTheme();
  const [item, setItem] = React.useState<Item | null>(null);
  const [trouble, setTrouble] = React.useState<Trouble | null>(null);
  const load = React.useCallback(async () => {
    setTrouble(null);
    try {
      setItem(await askFeedback<Item>('item', { p_id: id }));
      // Opening it marked it as read, so the number on the button goes down.
      void checkAnswers();
    } catch (error) {
      setTrouble(troubleOf(error));
    }
  }, [id]);
  React.useEffect(() => { void load(); }, [load]);

  if (!item) return <Page title="Feedback"><Waiting trouble={trouble} onRetry={() => void load()} /></Page>;
  const { current, before } = splitReplies(item);
  // The number is for whoever sent it. The owner looking at someone else's doesn't get one.
  const stands = item.status === 'new' && !item.mine ? 'Not done yet.' : STANDS[item.status];
  return (
    <Page title={item.mine ? 'Your feedback' : `From ${item.by}`}>
      <View style={{ gap: space[4] }}>
        {item.picture ? (
          <View style={{ alignItems: 'center' }}>
            <img src={photo(item.picture)} alt="The screen, with what was circled" style={{
              display: 'block', maxWidth: '100%', maxHeight: '48vh', borderRadius: radius.md, border: `1px solid ${theme.control.border}`,
            }} />
          </View>
        ) : null}
        <View style={{ gap: space[1] }}>
          <MakeText style={[typeScale.headline, { color: theme.text.primary }]}>{item.words || 'Circled on the picture'}</MakeText>
          <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>
            {`${item.mine ? 'You' : item.by} sent this on ${shortDate(item.created_at)} · ${item.place}`}
          </MakeText>
        </View>
        {before.map((reply, i) => (
          <View key={i} style={{ gap: space[1], paddingLeft: space[3], borderLeftWidth: 2, borderLeftColor: theme.control.border }}>
            <MakeText style={[typeScale.footnote, { color: theme.text.secondary }]}>
              {[SAID[reply.kind], reply.kind === 'good' || reply.kind === 'not_yet' || reply.kind === 'answer' ? (reply.mine ? 'you' : reply.by) : null,
                shortDate(reply.created_at)].filter(Boolean).join(' · ')}
            </MakeText>
            {reply.words ? <MakeText style={[typeScale.body, { color: theme.text.primary }]}>{reply.words}</MakeText> : null}
          </View>
        ))}
        {current ? <Answer key={`${item.status} ${current.created_at}`} item={item} reply={current} onSaid={load} /> : null}
        {stands ? <MakeText style={[typeScale.body, { color: theme.text.secondary }]}>{stands}</MakeText> : null}
        {trouble ? <MakeNotice tone="error" title={TROUBLE[trouble]} /> : null}
      </View>
    </Page>
  );
}

/** The answer on the table: a question to answer, something to try, or why it stays as it is. */
function Answer({ item, reply, onSaid }: { item: Item; reply: Reply; onSaid: () => Promise<void> }) {
  const { theme } = useMakeTheme();
  const accessKey = useFeedback((s) => s.access?.key);
  const [writing, setWriting] = React.useState(item.status === 'question');
  const [words, setWords] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [trouble, setTrouble] = React.useState<Trouble | null>(null);
  const say = async (kind: 'good' | 'not_yet' | 'answer') => {
    setBusy(true);
    setTrouble(null);
    try {
      await askFeedback('reply', { p_id: item.id, p_say: kind, p_words: words });
      await onSaid();
    } catch (error) {
      setTrouble(troubleOf(error));
    } finally {
      setBusy(false);
    }
  };
  const half = { flex: 1 };
  const sides = { paddingHorizontal: space[2] };
  const question = item.status === 'question';
  // Changes go on the test site first. Someone who plays the live game gets there with the same link.
  const elsewhere = item.status === 'testing' && accessKey && siteOf(window.location.origin) === 'live' ? linkFor(TEST_SITE, accessKey) : null;
  return (
    <MakeCard style={{ padding: space[4], gap: space[3], borderRadius: radius.lg }}>
      <MakeText accessibilityRole="header" style={[typeScale.title3, { color: theme.text.primary }]}>
        {question ? 'A question for you' : item.status === 'testing' ? 'Ready to try' : 'Answer'}
      </MakeText>
      <MakeText style={[typeScale.body, { color: theme.text.primary }]}>{reply.words}</MakeText>
      {elsewhere ? (
        <MakeButton title="Open the test site" variant="secondary" onPress={() => window.open(elsewhere, '_blank', 'noopener')}
          leftIcon={<ExternalLink size={size.icon} color={theme.text.primary} />} />
      ) : null}
      {trouble ? <MakeNotice tone="error" title={TROUBLE[trouble]} /> : null}
      {writing ? (
        <>
          <Field label={question ? 'Your answer' : 'What’s still not right?'} tall autoFocus={!question} maxLength={2000} editable={!busy} value={words} onChangeText={setWords} />
          <View style={{ flexDirection: 'row', gap: space[3] }}>
            <MakeButton title={busy ? 'Sending…' : 'Send'} style={half} contentStyle={sides} disabled={busy || !words.trim()} onPress={() => void say(question ? 'answer' : 'not_yet')} />
            {question ? null : <MakeButton title="Cancel" variant="secondary" style={half} contentStyle={sides} disabled={busy} onPress={() => setWriting(false)} />}
          </View>
        </>
      ) : item.status === 'testing' ? (
        <View style={{ flexDirection: 'row', gap: space[3] }}>
          <MakeButton title="Looks good" style={half} contentStyle={sides} disabled={busy} onPress={() => void say('good')}
            leftIcon={<Check size={size.icon} color={theme.button.textOnPrimary} />} />
          <MakeButton title="Not yet" variant="secondary" style={half} contentStyle={sides} disabled={busy} onPress={() => setWriting(true)} />
        </View>
      ) : null}
    </MakeCard>
  );
}
