import React from 'react';
import { Platform, View } from 'react-native';

import { MakeButton } from '../../../components/make/MakeButton';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { usePlayerStore } from '../../../state/usePlayerStore';
import { announceForScreenReaders } from '../game/overlayAccessibility';
import type { PlayVariant } from '../game/variantRules';
import { ruleCardController } from './ruleCardControllerInstance';
import { ruleCardContent } from './ruleCardModel';

/**
 * The one-time variant rule card. Mounted by GameScreen inside the board stack
 * container and absolutely positioned WITHIN it, floating over the top rows of
 * the grid — never position:fixed with measured window coordinates (the same
 * transformed-ancestor rule the coach tips follow; this bit us twice).
 *
 * Unlike the coach tips it is NOT retired by board interaction: it is the
 * player's one statement of the variant's rule, so it stays until its "Got it"
 * is pressed. No overlay wall — only the card itself catches touches, and it
 * sits at the top edge while the digit-pad coach tip owns the bottom, so a
 * first-ever game that is also a variant never stacks the two.
 */
export function VariantRuleCard({ variant }: { variant: PlayVariant }) {
  const { theme } = useMakeTheme();
  const snapshot = React.useSyncExternalStore(
    ruleCardController.subscribe,
    ruleCardController.getSnapshot,
    ruleCardController.getSnapshot,
  );
  const runStatus = usePlayerStore((s) => s.runStatus);

  React.useEffect(() => {
    void ruleCardController.init();
  }, []);

  const active = snapshot.ready && !snapshot.suppressed ? ruleCardController.visibleCard(variant) : null;
  const content = active ? ruleCardContent(active) : null;

  React.useEffect(() => {
    if (!active || !content) return;
    announceForScreenReaders(`${content.title}. ${content.body}`);
  }, [active, content]);

  if (!active || !content) return null;
  // Terminal overlays (win/lose) own the screen; the card can wait for the next game.
  if (runStatus === 'completed' || runStatus === 'failed') return null;

  return (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', left: 6, right: 6, top: 6, zIndex: 30 }}
    >
      <View
        style={{
          backgroundColor: theme.card.background,
          borderWidth: 1,
          borderColor: theme.accent,
          borderRadius: 12,
          paddingHorizontal: 12,
          paddingVertical: 10,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          ...(Platform.OS === 'web'
            ? ({ boxShadow: '0 10px 28px rgba(0,0,0,0.35)' } as unknown as object)
            : null),
        }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <MakeText weight="semibold" style={{ fontSize: 13, lineHeight: 17 }}>
            {content.title}
          </MakeText>
          <MakeText tone="secondary" style={{ fontSize: 12, lineHeight: 16 }}>
            {content.body}
          </MakeText>
        </View>
        <MakeButton
          title="Got it"
          accessibilityLabel={content.dismissLabel}
          variant="secondary"
          elevation="flat"
          radius={8}
          onPress={() => ruleCardController.markSeen(active)}
          contentStyle={{ height: 32, paddingVertical: 0, paddingHorizontal: 10 }}
        />
      </View>
    </View>
  );
}
