import React from 'react';
import { View } from 'react-native';
import { Check, Copy, Link2, Mail, Share2, UserPlus } from 'lucide-react-native';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeCard } from '../../components/make/MakeCard';
import { MakeNotice } from '../../components/make/MakeIndicators';
import { LIST_GROUP_GAP, MakeListGroup, MakeListRow } from '../../components/make/MakeList';
import { MakeSegmentedControl } from '../../components/make/MakeSegmentedControl';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { radius, size, space, type as typeScale } from '../../theme/tokens';
import { browserClipboardEnv, copyTextToClipboard } from '../screens/game/clipboard';
import { troubleOf } from './api';
import { isEmail, linkFor, type Person } from './model';
import { Field, Page, TROUBLE } from './parts';
import { askFeedback } from './useFeedback';

/** `key` only for a private link. By email there's nothing to pass on. */
type Given = { id: string; name: string; key: string | null };
type NewLink = Given & { key: string };
type Way = 'email' | 'link';
const WAYS = [{ value: 'email', label: 'Email' }, { value: 'link', label: 'Link' }] as const;
const ADD = 'add';

const aboutPerson = (person: Person) => [
  person.you ? 'You' : person.owner ? 'Owner' : null,
  person.email,
  person.opened_at ? `${person.sent} sent` : person.email ? 'Not signed in yet' : 'Link not opened',
].filter(Boolean).join(' · ');

/** For the owner: who has Send feedback, by the email they sign in with or by a private link of their own. */
export function PeoplePage() {
  const { theme } = useMakeTheme();
  const [people, setPeople] = React.useState<Person[] | null>(null);
  /** One at a time: a person, by their id, or the card to add one. */
  const [open, setOpen] = React.useState<string | null>(null);
  const [given, setGiven] = React.useState<NewLink | null>(null);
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

  const invite = (who: { p_name: string; p_email?: string } | { p_person: string; p_email?: string }) => act(async () => {
    const { key, ...person } = await askFeedback<Given>('invite', who);
    setGiven(key ? { ...person, key } : null);
    setOpen(null);
  }, `Someone already has that ${'p_person' in who ? 'email' : who.p_email ? 'name or email' : 'name'}.`);

  const show = (next: string | null) => { setOpen(next); setProblem(null); };
  const clear = () => setProblem(null);
  // Beside the buttons it's about: with a long list, the top of the page is out of sight.
  const notice = problem ? (
    <MakeNotice tone="error" title={problem} action={open ? undefined : <MakeButton title="Retry" variant="text" onPress={() => void act(async () => undefined)} />} />
  ) : null;

  return (
    <Page title="Feedback access">
      <View style={{ gap: LIST_GROUP_GAP }}>
        {given ? <LinkCard key={given.key} given={given} onDone={() => setGiven(null)} /> : null}
        {open ? null : notice}
        {people ? (
          <MakeListGroup>
            {people.map((person) => person.owner && !person.you ? (
              // Another owner looks after their own email and links.
              <MakeListRow key={person.id} title={person.name} subtitle={aboutPerson(person)} chevron="none" />
            ) : (
              <View key={person.id}>
                <MakeListRow title={person.name} subtitle={aboutPerson(person)} chevron={open === person.id ? 'up' : 'down'}
                  {...({ 'aria-expanded': open === person.id } as object)} onPress={() => show(open === person.id ? null : person.id)} />
                {open === person.id ? (
                  <PersonActions person={person} busy={busy} notice={notice} onEdit={clear} onLink={() => void invite({ p_person: person.id })}
                    onEmail={(email) => void invite({ p_person: person.id, p_email: email })}
                    onRemove={() => void act(async () => { await askFeedback('remove', { p_person: person.id }); setOpen(null); setGiven(null); })} />
                ) : null}
              </View>
            ))}
          </MakeListGroup>
        ) : problem ? null : <MakeText style={[typeScale.body, { color: theme.text.secondary }]}>Loading…</MakeText>}
        {people && !given ? (open === ADD ? (
          <AddPerson busy={busy} notice={notice} onEdit={clear} onAdd={(who) => void invite(who)} onCancel={() => show(null)} />
        ) : (
          <MakeButton title="Add person" onPress={() => show(ADD)} leftIcon={<UserPlus size={size.icon} color={theme.button.textOnPrimary} />} />
        )) : null}
      </View>
    </Page>
  );
}

function EmailField(props: Omit<React.ComponentProps<typeof Field>, 'label'>) {
  return <Field label="Email" inputMode="email" autoCapitalize="none" autoCorrect={false} autoComplete="off" maxLength={254} {...props} />;
}

function AddPerson({ busy, notice, onEdit, onAdd, onCancel }: {
  busy: boolean;
  notice: React.ReactNode;
  onEdit: () => void;
  onAdd: (who: { p_name: string; p_email?: string }) => void;
  onCancel: () => void;
}) {
  const { theme } = useMakeTheme();
  const [way, setWay] = React.useState<Way>('email');
  const [name, setName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const ready = !busy && Boolean(name.trim()) && (way === 'link' || isEmail(email));
  const add = () => { if (ready) onAdd(way === 'email' ? { p_name: name, p_email: email } : { p_name: name }); };
  return (
    <MakeCard style={{ padding: space[4], gap: space[3], borderRadius: radius.lg }}>
      <MakeSegmentedControl accessibilityLabel="Add by" options={WAYS} value={way} onChange={(next) => { setWay(next); onEdit(); }} />
      <Field label="Name" autoFocus maxLength={40} autoCapitalize="words" autoComplete="off" editable={!busy} value={name}
        onChangeText={(next) => { setName(next); onEdit(); }} onSubmitEditing={add} />
      {way === 'email' ? (
        <EmailField editable={!busy} value={email} onChangeText={(next) => { setEmail(next); onEdit(); }} onSubmitEditing={add} />
      ) : null}
      {notice}
      <MakeButton title={way === 'email' ? 'Add' : 'Create link'} disabled={!ready} onPress={add}
        leftIcon={React.createElement(way === 'email' ? UserPlus : Link2, { size: size.icon, color: theme.button.textOnPrimary })} />
      <MakeButton title="Cancel" variant="secondary" disabled={busy} onPress={onCancel} />
    </MakeCard>
  );
}

function PersonActions({ person, busy, notice, onEdit, onEmail, onLink, onRemove }: {
  person: Person;
  busy: boolean;
  notice: React.ReactNode;
  onEdit: () => void;
  onEmail: (email: string) => void;
  onLink: () => void;
  onRemove: () => void;
}) {
  const { theme } = useMakeTheme();
  const [doing, setDoing] = React.useState<'email' | 'remove' | null>(null);
  const [email, setEmail] = React.useState(person.email ?? '');
  const ready = !busy && isEmail(email);
  const cancel = <MakeButton title="Cancel" variant="secondary" disabled={busy} onPress={() => { setDoing(null); setEmail(person.email ?? ''); onEdit(); }} />;
  return (
    <View style={{ gap: space[3], paddingHorizontal: space[4], paddingTop: space[2], paddingBottom: space[4] }}>
      {doing === 'email' ? (
        <EmailField autoFocus editable={!busy} value={email} onChangeText={(next) => { setEmail(next); onEdit(); }} onSubmitEditing={() => { if (ready) onEmail(email); }} />
      ) : null}
      {notice}
      {doing === 'remove' ? (
        <>
          <MakeButton title={`Remove ${person.name}`} variant="danger" disabled={busy} onPress={onRemove} />
          {cancel}
        </>
      ) : doing === 'email' ? (
        <>
          <MakeButton title="Save" disabled={!ready} onPress={() => onEmail(email)} />
          {cancel}
        </>
      ) : (
        <>
          <MakeButton title={person.email ? 'Change email' : 'Add email'} variant="secondary" disabled={busy} onPress={() => setDoing('email')}
            leftIcon={<Mail size={size.icon} color={theme.text.primary} />} />
          <MakeButton title="New link" variant="secondary" disabled={busy} onPress={onLink}
            leftIcon={<Link2 size={size.icon} color={theme.text.primary} />} />
          {person.owner ? null : <MakeButton title="Remove" variant="text" disabled={busy} onPress={() => setDoing('remove')} titleStyle={{ color: theme.danger.text }} />}
        </>
      )}
    </View>
  );
}

/** A link that was just made. It's shown this once: only its fingerprint is kept. */
function LinkCard({ given, onDone }: { given: NewLink; onDone: () => void }) {
  const { theme } = useMakeTheme();
  const [copied, setCopied] = React.useState<'no' | 'yes' | 'blocked'>('no');
  const link = linkFor(window.location.origin, given.key);
  const canShare = typeof navigator.share === 'function';
  const copy = async () => setCopied(await copyTextToClipboard(link, browserClipboardEnv()) ? 'yes' : 'blocked');
  // It's above the list, and the button that made it can be a long way down.
  const box = React.useRef<View | null>(null);
  React.useEffect(() => { (box.current as unknown as HTMLElement | null)?.scrollIntoView({ block: 'center' }); }, []);
  return (
    <View ref={box}>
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
    </View>
  );
}
