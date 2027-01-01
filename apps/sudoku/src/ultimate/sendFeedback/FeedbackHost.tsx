import React from 'react';
import { Modal, View } from 'react-native';
import { Check } from 'lucide-react-native';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeCard } from '../../components/make/MakeCard';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { usePlayerStore } from '../../state/usePlayerStore';
import { radius, size, space, type as typeScale } from '../../theme/tokens';
import { isRunningInstalled } from '../components/pwa/installHintState';
import { announceForScreenReaders, trapFocusWithin } from '../screens/game/overlayAccessibility';
import { ItemPage, ListPage } from './EarlierPages';
import { FeedbackIcon } from './FeedbackButton';
import { CloseContext, Page } from './parts';
import { PeoplePage } from './PeoplePage';
import { FEEDBACK_SCREEN } from './picture';
import { SendPage } from './SendPage';
import { acceptLink, checkAnswers, closeFeedback, goBack, hasDraft, useFeedback } from './useFeedback';

const CHECK_EVERY_MS = 5 * 60_000;

/**
 * Send feedback, over whatever screen the button was tapped on. `playing`: that screen is a game.
 * Nothing at all for players who don't have it.
 */
export function FeedbackHost({ playing }: { playing: boolean }) {
  const open = useFeedback((s) => s.trail.length > 0);
  const has = useFeedback((s) => s.access !== null);

  // The clock stands still while this is open, and goes on only if it was running.
  React.useEffect(() => {
    if (!open || !playing || usePlayerStore.getState().runStatus !== 'running') return undefined;
    usePlayerStore.getState().pauseRun();
    return () => usePlayerStore.getState().resumeRun();
  }, [open, playing]);

  // There are no notifications: the button shows a number once an answer is there.
  React.useEffect(() => {
    if (!has) return undefined;
    const look = () => { if (!document.hidden) void checkAnswers(); };
    look();
    const timer = setInterval(look, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [has]);

  return open ? <FeedbackScreens playing={playing} /> : null;
}

/** The part of the page that shows. A phone's keyboard covers the rest without making the page smaller. */
function useVisibleArea(): { top: number; height: number } {
  const read = () => {
    const seen = window.visualViewport;
    // Zoomed in with two fingers, the page is still whole.
    return !seen || seen.scale > 1.01 ? { top: 0, height: window.innerHeight } : { top: Math.round(seen.offsetTop), height: Math.round(seen.height) };
  };
  const [area, setArea] = React.useState(read);
  React.useEffect(() => {
    const seen = window.visualViewport;
    const update = () => setArea(read());
    seen?.addEventListener('resize', update);
    seen?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      seen?.removeEventListener('resize', update);
      seen?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  return area;
}

const elementOf = (view: View | null) => view as unknown as HTMLElement | null;
const focusOn = (view: View | null) => elementOf(view)?.focus({ preventScroll: true });

function FeedbackScreens({ playing }: { playing: boolean }) {
  const { theme } = useMakeTheme();
  const area = useVisibleArea();
  const page = useFeedback((s) => s.trail[s.trail.length - 1]);
  const inside = useFeedback((s) => s.trail.length > 1);
  const sending = useFeedback((s) => s.sending);
  const [asking, setAsking] = React.useState(false);
  const root = React.useRef<View | null>(null);

  // A page that was replaced took the focus with it.
  React.useEffect(() => { focusOn(root.current); }, [page]);
  // So does a button that goes away, like Undo. The next key must still not reach what's behind.
  React.useEffect(() => {
    const keep = (event: KeyboardEvent) => {
      if (elementOf(root.current)?.contains(event.target as Node)) return;
      event.stopImmediatePropagation();
      focusOn(root.current);
    };
    window.addEventListener('keydown', keep, true);
    return () => window.removeEventListener('keydown', keep, true);
  }, []);
  // Back to the button it was opened with. Read before the modal takes the focus.
  React.useLayoutEffect(() => {
    const before = document.activeElement;
    return () => { if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true }); };
  }, []);

  const close = () => {
    if (sending) return;
    if (hasDraft()) setAsking(true);
    else closeFeedback();
  };
  return (
    <Modal visible transparent animationType="none"
      // Escape: one step back, like the arrow, and out from the first page.
      onRequestClose={() => { if (asking) setAsking(false); else if (inside) goBack(); else close(); }}>
      {/* Under a phone's keyboard too, so the game doesn't show for a moment when it goes away. */}
      <View {...FEEDBACK_SCREEN} style={{ position: 'absolute', inset: 0, backgroundColor: theme.bg }}>
        <View
          ref={root}
          {...({
            tabIndex: -1,
            // What's behind listens to the whole window: the board, Practice and Sign in must not hear what's typed here.
            onKeyDown: (event: React.KeyboardEvent) => event.stopPropagation(),
          } as object)}
          style={{ position: 'absolute', left: 0, right: 0, top: area.top, height: area.height, ...({ outlineStyle: 'none' } as object) }}
        >
          <CloseContext.Provider value={close}>
            {page?.name === 'send' ? <SendPage playing={playing} />
              : page?.name === 'sent' ? <SentPage />
                : page?.name === 'list' ? <ListPage />
                  : page?.name === 'item' ? <ItemPage key={page.id} id={page.id} />
                    : page?.name === 'people' ? <PeoplePage />
                      : <WelcomePage />}
          </CloseContext.Provider>
          {asking ? <DiscardQuestion onKeep={() => setAsking(false)} /> : null}
        </View>
      </View>
    </Modal>
  );
}

function DiscardQuestion({ onKeep }: { onKeep: () => void }) {
  const { theme } = useMakeTheme();
  const dialog = React.useRef<View | null>(null);
  // Otherwise what's typed next would still go in the words behind it.
  React.useEffect(() => trapFocusWithin(dialog.current), []);
  return (
    <View ref={dialog} role="alertdialog" aria-label="Discard this feedback?" style={{
      position: 'absolute', inset: 0, padding: space[4], backgroundColor: theme.scrim, alignItems: 'center', justifyContent: 'center',
    }}>
      <MakeCard style={{ width: '100%', maxWidth: size.dialog, padding: space[6], gap: space[3], borderRadius: radius.xl }}>
        <MakeText accessibilityRole="header" style={typeScale.title3}>Discard this feedback?</MakeText>
        <MakeText tone="secondary">It hasn’t been sent yet.</MakeText>
        <MakeButton title="Keep it" onPress={onKeep} />
        <MakeButton title="Discard" variant="danger" onPress={closeFeedback} />
      </MakeCard>
    </View>
  );
}

/** Says it arrived, then goes back to the game by itself. */
function SentPage() {
  const { theme } = useMakeTheme();
  React.useEffect(() => {
    announceForScreenReaders('Feedback sent.');
    const timer = setTimeout(closeFeedback, 2600);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View testID="feedback-sent" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space[4], padding: space[6] }}>
      <View style={{ width: space[16], height: space[16], borderRadius: radius.full, backgroundColor: theme.button.primary, alignItems: 'center', justifyContent: 'center' }}>
        <Check aria-hidden size={size.iconLg + space[2]} color={theme.button.textOnPrimary} strokeWidth={3} />
      </View>
      <MakeText accessibilityRole="header" style={[typeScale.title2, { color: theme.text.primary }]}>Feedback sent</MakeText>
      <MakeText style={[typeScale.body, { color: theme.text.secondary, textAlign: 'center', maxWidth: 320 }]}>
        When there’s an answer, the feedback button shows a number.
      </MakeText>
      <MakeButton title="Done" variant="secondary" onPress={closeFeedback} />
    </View>
  );
}

/** What a private link opens: whether it works here, and how to send feedback. */
function WelcomePage() {
  const { theme } = useMakeTheme();
  const link = useFeedback((s) => s.link);
  const access = useFeedback((s) => s.access);
  const body = [typeScale.body, { color: theme.text.primary }];
  if (link || !access) {
    return (
      <Page title="Send feedback">
        <View style={{ gap: space[4] }}>
          <MakeText accessibilityLiveRegion="polite" style={body}>
            {link?.state === 'checking' ? 'Checking your link…'
              : link?.state === 'offline' ? 'Your link couldn’t be checked. Look at your connection, then try again.'
                : 'This link doesn’t work any more. Ask for a new one.'}
          </MakeText>
          {link?.state === 'offline' ? <MakeButton title="Try again" onPress={() => void acceptLink(link.key)} />
            : link?.state === 'checking' ? null : <MakeButton title="OK" onPress={goBack} />}
        </View>
      </Page>
    );
  }
  // An iPhone gives a website on the Home Screen its own storage, so the link that Safari opened isn't known there.
  const inSafari = /iPhone|iPad/.test(navigator.userAgent) && !isRunningInstalled(window);
  return (
    <Page title={`Hi ${access.name}`}>
      <View style={{ gap: space[5] }}>
        <MakeText style={body}>You can now say what should change in Ultimate Sudoku.</MakeText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
          <View style={{
            width: size.touch, height: size.touch, borderRadius: radius.full, borderWidth: 1, borderColor: theme.control.border,
            backgroundColor: theme.button.secondaryBackground, alignItems: 'center', justifyContent: 'center',
          }}>
            <FeedbackIcon aria-hidden color={theme.accent} />
          </View>
          <MakeText style={[body, { flex: 1 }]}>Tap this button, at the top of every screen, when you see something.</MakeText>
        </View>
        <MakeText style={body}>It takes a picture of the screen for you. Circle what you mean, say what should change, and send it.</MakeText>
        <MakeText style={body}>When there’s an answer, the button shows a number.</MakeText>
        {access.owner ? <MakeText style={body}>You pick who else can send feedback: in Settings, under Help and account.</MakeText> : null}
        {inSafari ? (
          <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>
            On an iPhone this works here in Safari. The icon on your Home Screen doesn’t have the button.
          </MakeText>
        ) : null}
        <MakeButton title="Got it" size="lg" onPress={goBack} />
      </View>
    </Page>
  );
}
