import React from 'react';
import { Platform, View } from 'react-native';

import { MakeButton } from '../../../components/make/MakeButton';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { usePlayerStore } from '../../../state/usePlayerStore';
import { announceForScreenReaders } from '../game/overlayAccessibility';
import { normalizePlayVariant } from '../game/variantRules';
import { coachController } from './coachControllerInstance';
import { coachTipContent, type CoachTipId } from './coachModel';
import { ruleCardHoldsHelp } from './ruleCardController';
import { ruleCardController } from './ruleCardControllerInstance';

type PlayerState = ReturnType<typeof usePlayerStore.getState>;

/**
 * "First interaction with the target" detection, per tip, read off the player
 * store so GameScreen's handlers stay untouched:
 * - digitPad: `revision` bumps on the first placed digit / note / undo — the
 *   player has demonstrated board input;
 * - notes: `notesMode` flips on the first Notes toggle (button or N key);
 * - hint: `hintsUsedCount` bumps on the first charged hint. (A Logic hint with
 *   nothing to teach charges nothing and keeps the tip — the dismiss button
 *   covers that path.)
 */
const TRIGGER_SELECTORS: Record<CoachTipId, (s: PlayerState) => unknown> = {
  digitPad: (s) => s.revision,
  notes: (s) => s.notesMode,
  hint: (s) => s.hintsUsedCount,
};

/** Where the bubble sits relative to its layout parent, and where the caret points. */
const PLACEMENT: Record<CoachTipId, { below: boolean; caretLeft: `${number}%` }> = {
  // Above the digit pad (floats over the board's bottom edge, caret pointing down at the pad).
  digitPad: { below: false, caretLeft: '50%' },
  // Below the toolbar, caret pointing up at the button. The toolbar row is four
  // equal-flex buttons: Hint is the 1st quarter (center 12.5%), Notes the 3rd (center 62.5%).
  hint: { below: true, caretLeft: '12.5%' },
  notes: { below: true, caretLeft: '62.5%' },
};

/**
 * One anchored first-game coach tip. Mounted by GameScreen inside the layout
 * container that also holds its target, and absolutely positioned WITHIN that
 * parent — never position:fixed with measured window coordinates (transformed/
 * backdrop-filtered ancestors capture fixed positioning; this bit us twice).
 *
 * Renders null unless it is the single active tip. No overlay wall — only the
 * bubble itself catches touches, and the first real interaction with the
 * target retires it forever anyway.
 */
export function OnboardingCoachTip({ anchor }: { anchor: CoachTipId }) {
  const { theme } = useMakeTheme();
  const snapshot = React.useSyncExternalStore(
    coachController.subscribe,
    coachController.getSnapshot,
    coachController.getSnapshot,
  );
  const runStatus = usePlayerStore((s) => s.runStatus);
  // One help window at a time: the variant rule card outranks the coach. Subscribing here (not
  // just in VariantRuleCard) means the tip re-appears by itself the moment the card is dismissed.
  const ruleCardSnapshot = React.useSyncExternalStore(
    ruleCardController.subscribe,
    ruleCardController.getSnapshot,
    ruleCardController.getSnapshot,
  );
  const variant = usePlayerStore((s) => normalizePlayVariant(s.variantId));

  React.useEffect(() => {
    void coachController.init();
    // Idempotent; guarantees the help-slot answer resolves even if the rule card mount is ever
    // reordered — an unresolved snapshot on a variant board would hold the coach back forever.
    void ruleCardController.init();
  }, []);

  const done = snapshot.done[anchor];

  // Watch for the first interaction with this tip's target — even while another
  // tip is the visible one, so a tip whose lesson was already demonstrated
  // never shows at all.
  React.useEffect(() => {
    if (!snapshot.ready || snapshot.suppressed || done) return;
    const select = TRIGGER_SELECTORS[anchor];
    const initial = select(usePlayerStore.getState());
    const unsubscribe = usePlayerStore.subscribe((s) => {
      if (select(s) !== initial) coachController.markDone(anchor);
    });
    return unsubscribe;
  }, [anchor, snapshot.ready, snapshot.suppressed, done]);

  const active = coachController.activeTip() === anchor && !ruleCardHoldsHelp(ruleCardSnapshot, variant);
  const content = coachTipContent(anchor);

  React.useEffect(() => {
    if (!active) return;
    announceForScreenReaders(`Tip: ${content.title}. ${content.body}`);
  }, [active, content.title, content.body]);

  if (!active) return null;
  // Terminal overlays (win/lose) own the screen; a floating tip under them is noise.
  if (runStatus === 'completed' || runStatus === 'failed') return null;

  const { below, caretLeft } = PLACEMENT[anchor];

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        zIndex: 30,
        ...(below ? { top: '100%' as const, marginTop: 8 } : { bottom: '100%' as const, marginBottom: 8 }),
      }}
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
          onPress={() => coachController.markDone(anchor)}
          contentStyle={{ height: 32, paddingVertical: 0, paddingHorizontal: 10 }}
        />
      </View>
      {/* Caret: a rotated square sharing the bubble's fill and accent border. */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: caretLeft,
          marginLeft: -5,
          width: 10,
          height: 10,
          backgroundColor: theme.card.background,
          borderColor: theme.accent,
          transform: [{ rotate: '45deg' }],
          ...(below
            ? { top: -5, borderTopWidth: 1, borderLeftWidth: 1 }
            : { bottom: -5, borderBottomWidth: 1, borderRightWidth: 1 }),
        }}
      />
    </View>
  );
}
