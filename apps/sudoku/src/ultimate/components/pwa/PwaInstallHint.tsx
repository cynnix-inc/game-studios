import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Download, X } from 'lucide-react-native';

import { MakeButton } from '../../../components/make/MakeButton';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import {
  readInstallHintDismissed,
  shouldShowInstallHint,
  writeInstallHintDismissed,
  type MinimalStorage,
} from './installHintState';
import { getPwaInstallSnapshot, promptInstall, subscribePwaInstall, type PwaInstallSnapshot } from './pwaWebRuntime';
import { type as typeScale } from '../../../theme/tokens';

function webLocalStorage(): MinimalStorage | null {
  if (Platform.OS !== 'web') return null;
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Small dismissible "Install this game" affordance.
 *
 * Rendered only when the browser has fired `beforeinstallprompt` (i.e. the app
 * is genuinely installable) and the player has not dismissed it before. Absent
 * on native and on any browser that never signals eligibility.
 */
export function PwaInstallHint({ enabled = true }: { enabled?: boolean }) {
  const { theme: makeTheme } = useMakeTheme();
  const [snapshot, setSnapshot] = React.useState<PwaInstallSnapshot>(() => getPwaInstallSnapshot());
  const [dismissed, setDismissed] = React.useState<boolean>(() => readInstallHintDismissed(webLocalStorage()));

  React.useEffect(() => {
    // Re-read on mount: the runtime may have captured the event before this mounted.
    setSnapshot(getPwaInstallSnapshot());
    return subscribePwaInstall(setSnapshot);
  }, []);

  const dismiss = React.useCallback(() => {
    writeInstallHintDismissed(webLocalStorage(), true);
    setDismissed(true);
  }, []);

  const install = React.useCallback(async () => {
    const outcome = await promptInstall();
    // Declining the browser's own prompt counts as a dismissal — never re-nag.
    if (outcome === 'dismissed') dismiss();
  }, [dismiss]);

  if (Platform.OS !== 'web') return null;
  if (!enabled) return null;
  if (!shouldShowInstallHint({ promptAvailable: snapshot.promptAvailable, installed: snapshot.installed, dismissed })) {
    return null;
  }

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 16,
        right: 16,
        bottom: 16,
        alignItems: 'center',
        zIndex: 190,
      }}
    >
      <View
        style={{
          width: '100%',
          maxWidth: 420,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingLeft: 14,
          paddingRight: 8,
          paddingVertical: 10,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: makeTheme.card.border,
          backgroundColor: makeTheme.card.background,
        }}
      >
        <Download width={18} height={18} color={makeTheme.accent} />
        <View style={{ flex: 1 }}>
          <MakeText style={[typeScale.callout, { fontWeight: '600' }]}>
            Install this game
          </MakeText>
          <MakeText tone="secondary" style={typeScale.footnote}>
            Adds it to your home screen. Plays offline.
          </MakeText>
        </View>
        <MakeButton
          title="Install"
          accessibilityLabel="Install this game"
          variant="primary"
          onPress={() => void install()}
          contentStyle={{ height: 36, paddingHorizontal: 14, paddingVertical: 0 }}
          titleStyle={typeScale.footnote}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss install hint"
          onPress={dismiss}
          style={({ pressed }) => ({
            width: 32,
            height: 32,
            borderRadius: 10,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: pressed ? makeTheme.card.border : 'transparent',
          })}
        >
          <X width={16} height={16} color={makeTheme.text.muted} />
        </Pressable>
      </View>
    </View>
  );
}
