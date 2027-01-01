import React from 'react';
import { Platform, TextInput, View } from 'react-native';
import { Loader2, Mail } from 'lucide-react-native';
import Svg, { Path } from 'react-native-svg';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeNotice } from '../../components/make/MakeIndicators';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { radius, size, space, type as typeScale } from '../../theme/tokens';
import { usePlayerStore } from '../../state/usePlayerStore';
import { signInGoogle, signInGoogleWeb, signInWithMagicLink } from '../../services/auth';
import { getSessionUser } from '../../services/auth';
import { computeNextProfileFromSession } from '../../services/authBootstrapLogic';
import { toPlayerFacingAuthError } from './authErrorMessage';
import { isValidSignInEmail } from './emailValidation';
import { Sheet } from './Sheet';
import { trackEvent } from '../../services/telemetry';

function GoogleLogo({ size: logoSize = 20 }: { size?: number }) {
  // Google "G" 4-color mark (from latest Make AuthModal snapshot)
  return (
    <Svg width={logoSize} height={logoSize} viewBox="0 0 24 24">
      <Path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <Path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <Path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        fill="#FBBC05"
      />
      <Path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </Svg>
  );
}

// Google's own light button, identical in every theme (its brand rules fix these colours). This is
// the one place in the app where hard-coded colours are allowed.
const GOOGLE_BUTTON = { fill: '#ffffff', ink: '#1f1f1f', border: '#747775' } as const;

// Last-resort guard so the modal can never sit on a spinner forever (the sign-in
// services have their own, shorter timeouts; this only fires if one of them hangs).
const SIGN_IN_WATCHDOG_MS = 20_000;
const SIGN_IN_TIMEOUT_MESSAGE = 'Sign-in is taking longer than expected. Check your connection and try again.';

/**
 * Sign in, as a Sheet over whatever screen the player was on (Home, Settings, Daily, the win card).
 * Close, Escape, tapping outside and "Keep playing as a guest" all do the same thing: return to
 * where the player was. Two clearly separate ways in: Google, then email.
 */
export function UltimateAuthModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { theme: makeTheme } = useMakeTheme();
  const [loading, setLoading] = React.useState<'none' | 'google' | 'email'>('none');
  const [error, setError] = React.useState<string>('');
  const [email, setEmail] = React.useState('');
  const [emailFocused, setEmailFocused] = React.useState(false);
  const [magicLinkSent, setMagicLinkSent] = React.useState(false);

  // Web: Esc always closes the auth modal. Dismissing is safe even mid-request —
  // Google sign-in re-runs from scratch and sending a magic link is idempotent.
  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (typeof window === 'undefined') return;
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  // Every fresh open starts from a clean form: no leftover spinner, error, or "link sent" view.
  React.useEffect(() => {
    if (!open) return;
    setLoading('none');
    setError('');
    setMagicLinkSent(false);
  }, [open]);

  // Web Google sign-in navigates away; pressing Back restores this page from the
  // back/forward cache with its JS state intact, which used to leave the modal
  // stuck on "Signing in…" forever. Clear the spinner whenever the page comes back.
  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (!open) return;
    if (loading !== 'google') return;
    const clearRedirectSpinner = () => setLoading('none');
    const onVisibility = () => {
      if (document.visibilityState === 'visible') clearRedirectSpinner();
    };
    window.addEventListener('pageshow', clearRedirectSpinner);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pageshow', clearRedirectSpinner);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loading, open]);

  // Backstop for a request that never settles (no TCP reset, captive portal, …).
  React.useEffect(() => {
    if (!open) return;
    if (loading === 'none') return;
    const t = setTimeout(() => {
      setLoading('none');
      setError(SIGN_IN_TIMEOUT_MESSAGE);
    }, SIGN_IN_WATCHDOG_MS);
    return () => clearTimeout(t);
  }, [loading, open]);

  if (!open) return null;

  const isLoading = loading !== 'none';

  // Dismissal is never blocked by a pending request: a modal the player cannot
  // close is worse than a sign-in they have to retry.
  const dismiss = () => {
    onClose();
  };

  async function syncProfileAndClose() {
    // Supabase session propagation can be async across platforms; do a short bounded retry
    // so the home UI reliably flips to the authenticated state right after sign-in.
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const user = await getSessionUser();
        if (user) {
          const { profile, setProfile } = usePlayerStore.getState();
          // AuthBootstrap may have signed this player in already, with their name from Rankings.
          if (profile?.mode !== 'supabase' || profile.userId !== user.id) {
            setProfile(computeNextProfileFromSession({ user }));
          }
          // Sign-in succeeded; close immediately (even while the modal is in a loading state).
          onClose();
          return;
        }
      } catch {
        // ignore and retry
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    // If session isn't available yet, still close the modal; AuthBootstrap will reconcile shortly.
    onClose();
  }

  const emailValid = isValidSignInEmail(email);

  async function sendMagicLink() {
    if (!emailValid || isLoading) return;
    setError('');
    setLoading('email');
    try {
      // Same origin pattern as Google web sign-in: the emailed link lands back on the app.
      const redirectTo =
        Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : undefined;
      await signInWithMagicLink(email.trim(), redirectTo);
      setMagicLinkSent(true);
    } catch (e) {
      setError(toPlayerFacingAuthError(e));
    } finally {
      setLoading('none');
    }
  }

  async function signInWithGoogle() {
    setError('');
    setLoading('google');
    if (Platform.OS === 'web') {
      const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
      try {
        await signInGoogleWeb(redirectTo);
        void trackEvent({ name: 'sign_in_success', props: { provider: 'google' } });
      } catch (e) {
        setError(toPlayerFacingAuthError(e));
        setLoading('none');
      }
      return;
    }
    try {
      await signInGoogle();
      void trackEvent({ name: 'sign_in_success', props: { provider: 'google' } });
      await syncProfileAndClose();
    } catch (e) {
      setError(toPlayerFacingAuthError(e));
    } finally {
      setLoading('none');
    }
  }

  const guestButton = (
    <View style={{ alignItems: 'center' }}>
      <MakeButton
        accessibilityLabel="Keep playing as a guest"
        title="Keep playing as a guest"
        variant="text"
        compact
        onPress={dismiss}
      />
    </View>
  );

  // "Link sent" success view: player finishes sign-in from their inbox.
  if (magicLinkSent) {
    return (
      <Sheet title="Sign in" onClose={dismiss}>
        <View style={{ alignItems: 'center', gap: space[5], paddingVertical: space[2] }}>
          <View
            style={{
              width: 64,
              height: 64,
              borderRadius: radius.full,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: makeTheme.card.hoverBackground,
              borderWidth: 1,
              borderColor: makeTheme.card.border,
            }}
          >
            <Mail size={28} color={makeTheme.accent} />
          </View>

          <View style={{ alignItems: 'center', gap: space[2] }}>
            <MakeText
              accessibilityRole="header"
              accessibilityLiveRegion="polite"
              style={[typeScale.title3, { color: makeTheme.text.primary, textAlign: 'center' }]}
            >
              Check your email
            </MakeText>
            <MakeText style={[typeScale.body, { color: makeTheme.text.secondary, textAlign: 'center' }]}>
              Look for a sign-in link at <MakeText style={{ fontWeight: '600', color: makeTheme.text.primary }}>{email.trim()}</MakeText>
            </MakeText>
            <MakeText style={[typeScale.callout, { color: makeTheme.text.secondary, textAlign: 'center' }]}>
              Open the link on this device. If it doesn’t arrive, check spam or try Google.
            </MakeText>
          </View>

          <View style={{ alignSelf: 'stretch', gap: space[2] }}>
            <MakeButton
              accessibilityLabel="Back to sign-in options"
              title="Back to sign-in options"
              variant="secondary"
              onPress={() => {
                setMagicLinkSent(false);
                setError('');
              }}
            />
            {guestButton}
          </View>
        </View>
      </Sheet>
    );
  }

  // While the address is not valid the send button stays quiet: readable, outlined, not filled.
  const sendQuiet = !emailValid;

  return (
    <Sheet title="Sign in" onClose={dismiss}>
      <View style={{ gap: space[5] }}>
        {error ? (
          <MakeNotice tone="error" title="Sign-in didn’t go through" detail={error} />
        ) : null}

        <MakeText style={[typeScale.body, { color: makeTheme.text.secondary }]}>
          Keep progress across devices. Eligible Daily scores appear in Rankings under your public player name.
        </MakeText>

        {/* Way one: Google. Google's own light button, the same in every theme. */}
        <MakeButton
          accessibilityLabel="Sign in with Google"
          title={loading === 'google' ? 'Signing in…' : 'Sign in with Google'}
          variant="secondary"
          disabled={isLoading}
          onPress={() => void signInWithGoogle()}
          leftIcon={
            loading === 'google' ? (
              <Loader2 size={size.icon} color={GOOGLE_BUTTON.ink} />
            ) : (
              <GoogleLogo size={size.icon} />
            )
          }
          style={{ backgroundColor: GOOGLE_BUTTON.fill, borderColor: GOOGLE_BUTTON.border }}
          titleStyle={{ color: GOOGLE_BUTTON.ink }}
        />

        {/* Divider: a line either side of a centred label */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <View style={{ flex: 1, height: 1, backgroundColor: makeTheme.control.border }} />
          <MakeText style={[typeScale.callout, { color: makeTheme.text.secondary }]}>or use email</MakeText>
          <View style={{ flex: 1, height: 1, backgroundColor: makeTheme.control.border }} />
        </View>

        {/* Way two: an email link. The label is always visible; the help line says why there is no password. */}
        <View style={{ gap: space[4] }}>
          <View style={{ gap: space[2] }}>
            <MakeText style={[typeScale.body, { color: makeTheme.text.primary, fontWeight: '600' }]}>
              Email address
            </MakeText>
            <TextInput
              accessibilityLabel="Email address"
              editable={!isLoading}
              value={email}
              onChangeText={(t) => {
                setEmail(t);
                if (error) setError('');
              }}
              onFocus={() => setEmailFocused(true)}
              onBlur={() => setEmailFocused(false)}
              onSubmitEditing={() => void sendMagicLink()}
              placeholder="Enter your email address"
              placeholderTextColor={makeTheme.input.placeholder}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              style={[
                typeScale.body,
                {
                  height: size.control,
                  borderWidth: 1,
                  borderColor: makeTheme.input.border,
                  backgroundColor: makeTheme.input.background,
                  color: makeTheme.input.text,
                  borderRadius: radius.md,
                  paddingHorizontal: space[4],
                  paddingVertical: 0,
                },
                Platform.OS === 'web'
                  ? ({
                      outlineStyle: 'solid',
                      outlineWidth: emailFocused ? 2 : 0,
                      outlineOffset: 2,
                      outlineColor: makeTheme.focusRing,
                    } as unknown as object)
                  : null,
              ]}
            />
            <MakeText style={[typeScale.footnote, { color: makeTheme.text.secondary }]}>
              We’ll email a link to sign you in. No password needed.
            </MakeText>
          </View>

          <MakeButton
            accessibilityLabel="Send sign-in link"
            title={loading === 'email' ? 'Sending…' : 'Send sign-in link'}
            variant={sendQuiet ? 'secondary' : 'primary'}
            disabled={!emailValid || isLoading}
            onPress={() => void sendMagicLink()}
            // Quiet, not faded: the label stays readable while the address is not valid.
            style={sendQuiet && !isLoading ? { opacity: 1 } : undefined}
            titleStyle={sendQuiet ? { color: makeTheme.text.secondary } : undefined}
            leftIcon={
              loading === 'email' ? (
                <Loader2 size={size.icon} color={makeTheme.button.textOnPrimary} />
              ) : (
                <Mail size={size.icon} color={sendQuiet ? makeTheme.text.secondary : makeTheme.button.textOnPrimary} />
              )
            }
          />
        </View>

        {/* Guest play is always an explicit choice; it dismisses exactly like Close. */}
        {guestButton}
      </View>
    </Sheet>
  );
}
