import React from 'react';
import { View } from 'react-native';
import { Check, Copy, Link2, Share2, UserPlus } from 'lucide-react-native';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeCard } from '../../components/make/MakeCard';
import { MakeNotice } from '../../components/make/MakeIndicators';
import { LIST_GROUP_GAP, MakeListGroup, MakeListRow } from '../../components/make/MakeList';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { radius, size, space, type as typeScale } from '../../theme/tokens';
import { browserClipboardEnv, copyTextToClipboard } from '../screens/game/clipboard';
import { troubleOf } from './api';
import { linkFor, type Person } from './model';
import { Field, Page, TROUBLE } from './parts';
import { askFeedback } from './useFeedback';

type Given = { id: string; name: string; key: string };

const aboutPerson = (person: Person) => [
  person.you ? 'You' : person.owner ? 'Owner' : null,
  person.opened_at ? `${person.sent} sent` : 'Link not opened',
].filter(Boolean).join(' · ');

/** For the owner: who has Send feedback. Adding someone makes them a private link of their own. */
export function PeoplePage() {
  const { theme } = useMakeTheme();
  const [people, setPeople] = React.useState<Person[] | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [name, setName] = React.useState('');
  const [given, setGiven] = React.useState<Given | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);

  const load = React.useCallback(async () => setPeople(await askFeedback<Person[]>('people_list')), []);
  /** One thing at a time, then the list as it is now. */
  const act = async (work: () => Promise<unknown>, taken: string = TROUBLE.changed) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      await load();
    } catch (error) {
      const trouble = troubleOf(error);
      setProblem(trouble === 'changed' ? taken : TROUBLE[trouble]);
    } finally {
      setBusy(false);
    }
  };
  React.useEffect(() => { load().catch((error: unknown) => setProblem(TROUBLE[troubleOf(error)])); }, [load]);

  const invite = (who: { p_name: string } | { p_person: string }) => act(async () => {
    setGiven(await askFeedback<Given>('invite', who));
    setAdding(false);
    setOpen(null);
    setName('');
  }, 'p_name' in who ? 'Someone already has that name.' : undefined);

  return (
    <Page title="Feedback access">
      <View style={{ gap: LIST_GROUP_GAP }}>
        {given ? <LinkCard key={given.key} given={given} onDone={() => setGiven(null)} /> : null}
        {problem ? <MakeNotice tone="error" title={problem} action={people ? undefined : <MakeButton title="Retry" variant="text" onPress={() => void act(async () => undefined)} />} /> : null}
        {people ? (
          <MakeListGroup>
            {people.map((person) => person.owner && !person.you ? (
              // Another owner looks after their own link.
              <MakeListRow key={person.id} title={person.name} subtitle={aboutPerson(person)} chevron="none" />
            ) : (
              <View key={person.id}>
                <MakeListRow title={person.name} subtitle={aboutPerson(person)} chevron={open === person.id ? 'up' : 'down'}
                  {...({ 'aria-expanded': open === person.id } as object)} onPress={() => setOpen(open === person.id ? null : person.id)} />
                {open === person.id ? (
                  <PersonActions person={person} busy={busy} onLink={() => void invite({ p_person: person.id })}
                    onRemove={() => void act(async () => { await askFeedback('remove', { p_person: person.id }); setOpen(null); setGiven(null); })} />
                ) : null}
              </View>
            ))}
          </MakeListGroup>
        ) : problem ? null : <MakeText style={[typeScale.body, { color: theme.text.secondary }]}>Loading…</MakeText>}
        {people && !given ? (adding ? (
          <MakeCard style={{ padding: space[4], gap: space[3], borderRadius: radius.lg }}>
            <Field label="Name" autoFocus maxLength={40} autoCapitalize="words" autoComplete="off" editable={!busy} value={name}
              onChangeText={(next) => { setName(next); setProblem(null); }} onSubmitEditing={() => { if (name.trim()) void invite({ p_name: name }); }} />
            <MakeButton title="Create link" disabled={busy || !name.trim()} onPress={() => void invite({ p_name: name })}
              leftIcon={<Link2 size={size.icon} color={theme.button.textOnPrimary} />} />
            <MakeButton title="Cancel" variant="text" disabled={busy} onPress={() => { setAdding(false); setName(''); }} />
          </MakeCard>
        ) : (
          <MakeButton title="Add person" onPress={() => { setAdding(true); setOpen(null); }} leftIcon={<UserPlus size={size.icon} color={theme.button.textOnPrimary} />} />
        )) : null}
      </View>
    </Page>
  );
}

function PersonActions({ person, busy, onLink, onRemove }: { person: Person; busy: boolean; onLink: () => void; onRemove: () => void }) {
  const { theme } = useMakeTheme();
  const [asking, setAsking] = React.useState(false);
  return (
    <View style={{ gap: space[3], paddingHorizontal: space[4], paddingTop: space[2], paddingBottom: space[4] }}>
      {asking ? (
        <>
          <MakeButton title={`Remove ${person.name}`} variant="danger" disabled={busy} onPress={onRemove} />
          <MakeButton title="Cancel" variant="secondary" disabled={busy} onPress={() => setAsking(false)} />
        </>
      ) : (
        <>
          <MakeButton title="New link" variant="secondary" disabled={busy} onPress={onLink}
            leftIcon={<Link2 size={size.icon} color={theme.text.primary} />} />
          {person.owner ? null : <MakeButton title="Remove" variant="text" disabled={busy} onPress={() => setAsking(true)} titleStyle={{ color: theme.danger.text }} />}
        </>
      )}
    </View>
  );
}

/** A link that was just made. It's shown this once: only its fingerprint is kept. */
function LinkCard({ given, onDone }: { given: Given; onDone: () => void }) {
  const { theme } = useMakeTheme();
  const [copied, setCopied] = React.useState<'no' | 'yes' | 'blocked'>('no');
  const link = linkFor(window.location.origin, given.key);
  const canShare = typeof navigator.share === 'function';
  const copy = async () => setCopied(await copyTextToClipboard(link, browserClipboardEnv()) ? 'yes' : 'blocked');
  return (
    <MakeCard style={{ padding: space[4], gap: space[3], borderRadius: radius.lg }}>
      <MakeText accessibilityRole="header" style={[typeScale.title3, { color: theme.text.primary }]}>{`${given.name}’s private link`}</MakeText>
      {canShare ? (
        <MakeButton title="Share" leftIcon={<Share2 size={size.icon} color={theme.button.textOnPrimary} />}
          // Closing the phone's share window isn't a mistake.
          onPress={() => { navigator.share({ title: 'Ultimate Sudoku', text: 'Your private link to send feedback on Ultimate Sudoku', url: link }).catch(() => undefined); }} />
      ) : null}
      <MakeButton title={copied === 'yes' ? 'Link copied' : 'Copy link'} variant={canShare ? 'secondary' : 'primary'} onPress={() => void copy()}
        leftIcon={React.createElement(copied === 'yes' ? Check : Copy, { size: size.icon, color: canShare ? theme.text.primary : theme.button.textOnPrimary })} />
      {copied === 'blocked' ? <MakeText selectable style={[typeScale.callout, { color: theme.text.primary }]}>{link}</MakeText> : null}
      <MakeButton title="Done" variant="text" onPress={onDone} />
    </MakeCard>
  );
}
