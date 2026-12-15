import React from 'react';
import { Modal, Platform, Pressable, TextInput, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { Loader2, Mail, X } from 'lucide-react-native';
import Svg, { Path } from 'react-native-svg';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeCard } from '../../components/make/MakeCard';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { usePlayerStore } from '../../state/usePlayerStore';
import { signInGoogle, signInGoogleWeb, signInWithMagicLink } from '../../services/auth';
import { getSessionUser } from '../../services/auth';
import { computeNextProfileFromSession } from '../../services/authBootstrapLogic';
import { toPlayerFacingAuthError } from './authErrorMessage';
import { isValidSignInEmail } from './emailValidation';
import { trackEvent } from '../../services/telemetry';

function GoogleLogo({ size = 20 }: { size?: number }) {
  // Google "G" 4-color mark (from latest Make AuthModal snapshot)
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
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

// Last-resort guard so the modal can never sit on a spinner forever (the sign-in
// services have their own, shorter timeouts; this only fires if one of them hangs).
const SIGN_IN_WATCHDOG_MS = 20_000;
const SIGN_IN_TIMEOUT_MESSAGE = 'Sign-in is taking longer than expected. Check your connection and try again.';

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
  const [magicLinkSent, setMagicLinkSent] = React.useState(false);

  // Match Make: max-w-md (448px)
  const cardMaxWidth = 448;
  const padX = 24;
  const padY = 24;
  const sectionGap = 24;
  const providerGap = 12;
  const buttonHeight = 48; // Make: h-12
  const inputHeight = 48; // match button height
  const inputRadius = 12; // match button radius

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
          usePlayerStore.getState().setProfile(
            computeNextProfileFromSession({
              user: { id: user.id, email: user.email ?? null },
            }),
          );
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

  // "Link sent" success view: player finishes sign-in from their inbox.
  if (magicLinkSent) {
    return (
      <Modal transparent visible={open} animationType="fade" onRequestClose={onClose}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close auth modal"
          onPress={dismiss}
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.50)',
            ...(Platform.OS === 'web' ? ({ backdropFilter: 'blur(12px)' } as unknown as object) : null),
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          {Platform.OS !== 'web' ? <BlurView intensity={18} tint="dark" style={{ position: 'absolute', inset: 0 }} /> : null}

          <Pressable
            accessibilityRole="none"
            onPress={(e) => {
              // RN web: prevent the outer overlay from receiving the click.
              const maybe = e as unknown as { stopPropagation?: () => void };
              maybe.stopPropagation?.();
            }}
            style={{ width: '100%', maxWidth: cardMaxWidth }}
          >
            <MakeCard
              style={[
                { borderRadius: 24 },
                Platform.select({
                  ios: {
                    shadowColor: '#000',
                    shadowOpacity: 0.28,
                    shadowRadius: 24,
                    shadowOffset: { width: 0, height: 14 },
                  },
                  android: { elevation: 14 },
                  web: {
                    boxShadow: '0 28px 80px rgba(0,0,0,0.45)',
                  } as unknown as object,
                }),
              ]}
            >
              <View style={{ paddingHorizontal: padX, paddingVertical: 32, alignItems: 'center', gap: sectionGap }}>
                <View
                  style={{
                    width: 64,
                    height: 64,
                    borderRadius: 32,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: makeTheme.card.hoverBackground,
                    borderWidth: 1,
                    borderColor: makeTheme.card.border,
                  }}
                >
                  <Mail width={28} height={28} color={makeTheme.accent} />
                </View>

                <View style={{ alignItems: 'center', gap: 8 }}>
                  <MakeText weight="medium" style={{ fontSize: 20, lineHeight: 30, textAlign: 'center' }}>
                    Check your email
                  </MakeText>
                  <MakeText tone="secondary" style={{ fontSize: 16, lineHeight: 24, textAlign: 'center' }}>
                    Look for a sign-in link at <MakeText weight="semibold">{email.trim()}</MakeText>
                  </MakeText>
                  <MakeText tone="muted" style={{ fontSize: 14, lineHeight: 21, textAlign: 'center' }}>
                    Open the link on this device. If it doesn’t arrive, check spam or try Google.
                  </MakeText>
                </View>

                <View style={{ alignSelf: 'stretch', gap: providerGap }}>
                  <MakeButton
                    accessibilityLabel="Back to sign-in options"
                    title="Back to sign-in options"
                    variant="secondary"
                    elevation="flat"
                    radius={12}
                    onPress={() => {
                      setMagicLinkSent(false);
                      setError('');
                    }}
                    contentStyle={{ height: buttonHeight, paddingVertical: 0, paddingHorizontal: 18 }}
                    titleStyle={{ fontSize: 16, lineHeight: 24 }}
                  />
                  <MakeButton
                    accessibilityLabel="Close"
                    title="Close"
                    variant="ghost"
                    radius={12}
                    onPress={dismiss}
                    contentStyle={{ height: buttonHeight, paddingVertical: 0, paddingHorizontal: 18 }}
                    titleStyle={{ fontSize: 16, lineHeight: 24 }}
                  />
                </View>
              </View>
            </MakeCard>
          </Pressable>
        </Pressable>
      </Modal>
    );
  }

  return (
    <Modal transparent visible={open} animationType="fade" onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close auth modal"
        onPress={dismiss}
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.50)',
          ...(Platform.OS === 'web' ? ({ backdropFilter: 'blur(12px)' } as unknown as object) : null),
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
        }}
      >
        {/* Native: approximate the backdrop blur (web uses CSS backdrop-filter above). */}
        {Platform.OS !== 'web' ? <BlurView intensity={18} tint="dark" style={{ position: 'absolute', inset: 0 }} /> : null}

        <Pressable
          accessibilityRole="none"
          onPress={(e) => {
            // RN web: prevent the outer overlay from receiving the click.
            const maybe = e as unknown as { stopPropagation?: () => void };
            maybe.stopPropagation?.();
          }}
          style={{ width: '100%', maxWidth: cardMaxWidth }}
        >
          <MakeCard
            style={[
              { borderRadius: 24 },
              // Modal cards float above the dimmed ground: deep, soft shadow.
              Platform.select({
                ios: {
                  shadowColor: '#000',
                  shadowOpacity: 0.28,
                  shadowRadius: 24,
                  shadowOffset: { width: 0, height: 14 },
                },
                android: { elevation: 14 },
                web: {
                  boxShadow: '0 28px 80px rgba(0,0,0,0.45)',
                } as unknown as object,
              }),
            ]}
          >
            {/* Header */}
            <View
              style={{
                position: 'relative',
                paddingHorizontal: padX,
                paddingVertical: padY,
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={dismiss}
                style={(state) => {
                  const hovered =
                    Platform.OS === 'web' && 'hovered' in state ? Boolean((state as unknown as { hovered?: boolean }).hovered) : false;
                  return {
                    position: 'absolute',
                    top: padY,
                    right: padX,
                    // RN-web: ensure the close button sits above the centered header content.
                    zIndex: 10,
                    width: 32,
                    height: 32,
                    borderRadius: 999,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor:
                      (Platform.OS === 'web' && hovered) || state.pressed ? makeTheme.card.hoverBackground : 'transparent',
                    ...(Platform.OS === 'web'
                      ? ({
                          transition: 'background-color 150ms ease, opacity 150ms ease',
                        } as unknown as object)
                      : null),
                  };
                }}
              >
                <X width={20} height={20} color={makeTheme.text.muted} />
              </Pressable>

              <View style={{ alignItems: 'center', gap: 8 }}>
                {/* Make: h2 defaults to text-xl, font-weight-medium */}
                <MakeText weight="medium" style={{ fontSize: 20, lineHeight: 30, textAlign: 'center' }}>
                  Welcome to Ultimate Sudoku
                </MakeText>
                {/* Make: p defaults to text-base */}
                <MakeText tone="secondary" style={{ fontSize: 16, lineHeight: 24, textAlign: 'center' }}>
                  Signing in saves your progress and posts eligible Daily scores under your public player name.
                </MakeText>
              </View>
            </View>

            {/* Content */}
            <View style={{ paddingHorizontal: padX, paddingBottom: padY, gap: sectionGap }}>
              {/* Error Message */}
              {error ? (
                <View
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    borderRadius: 10,
                    backgroundColor: makeTheme.feedback.errorBackground,
                    borderWidth: 1,
                    borderColor: makeTheme.feedback.errorBorder,
                  }}
                >
                  <MakeText accessibilityRole="alert" style={{ fontSize: 14, lineHeight: 21, color: makeTheme.feedback.errorText }}>{error}</MakeText>
                </View>
              ) : null}

              {/* Provider buttons (Google + email magic link). The white background is a provider
                  brand treatment (Google sign-in guidelines), not a theme surface. */}
              <View style={{ gap: providerGap }}>
                {/* Google Sign In - Standard light style (brand: white bg, gray border) */}
                <MakeButton
                  accessibilityLabel="Sign in with Google"
                  title={loading === 'google' ? 'Signing in…' : 'Sign in with Google'}
                  variant="secondary"
                  elevation="flat"
                  radius={12}
                  disabled={isLoading}
                  onPress={async () => {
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
                  }}
                  leftIcon={
                    loading === 'google' ? (
                      <Loader2 width={20} height={20} color="#374151" />
                    ) : (
                      <GoogleLogo size={20} />
                    )
                  }
                  contentStyle={{
                    height: buttonHeight,
                    paddingVertical: 0,
                    paddingHorizontal: 18,
                    backgroundColor: '#ffffff',
                    borderColor: '#d1d5db',
                    borderWidth: 1,
                  }}
                  titleStyle={{ fontSize: 16, lineHeight: 24, color: '#374151' }}
                />
              </View>

              {/* Divider: line with centered label */}
              <View style={{ position: 'relative', height: 20, justifyContent: 'center' }}>
                <View style={{ position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: makeTheme.card.border }} />
                <View style={{ alignSelf: 'center', paddingHorizontal: 16, backgroundColor: makeTheme.card.background }}>
                  <MakeText tone="muted" style={{ fontSize: 14, lineHeight: 20 }}>
                    or use email
                  </MakeText>
                </View>
              </View>

              {/* Email magic link */}
              <View style={{ gap: providerGap }}>
                <View style={{ gap: 8 }}>
                  <MakeText tone="secondary" weight="medium" style={{ fontSize: 16, lineHeight: 24 }}>
                    Email
                  </MakeText>
                  <TextInput
                    accessibilityLabel="Email"
                    editable={!isLoading}
                    value={email}
                    onChangeText={(t) => {
                      setEmail(t);
                      if (error) setError('');
                    }}
                    onSubmitEditing={() => void sendMagicLink()}
                    placeholder="you@example.com"
                    placeholderTextColor={makeTheme.input.placeholder}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoComplete="email"
                    autoCorrect={false}
                    style={{
                      height: inputHeight,
                      borderWidth: 1,
                      borderColor: makeTheme.input.border,
                      backgroundColor: makeTheme.input.background,
                      color: makeTheme.input.text,
                      borderRadius: inputRadius,
                      paddingHorizontal: 12,
                      paddingVertical: 0,
                      fontSize: 16,
                    }}
                  />
                </View>

                <MakeButton
                  accessibilityLabel="Send sign-in link"
                  title={loading === 'email' ? 'Sending…' : 'Send sign-in link'}
                  radius={12}
                  elevation="flat"
                  disabled={!emailValid || isLoading}
                  onPress={() => void sendMagicLink()}
                  leftIcon={
                    loading === 'email' ? (
                      <Loader2 width={18} height={18} color={makeTheme.button.textOnPrimary} />
                    ) : (
                      <Mail width={18} height={18} color={makeTheme.button.textOnPrimary} />
                    )
                  }
                  contentStyle={{ height: buttonHeight, paddingVertical: 0, paddingHorizontal: 18 }}
                  titleStyle={{ fontSize: 16, lineHeight: 24 }}
                />
              </View>
            </View>
          </MakeCard>
        </Pressable>
      </Pressable>
    </Modal>
  );
}


