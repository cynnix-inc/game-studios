import React from 'react';
import { PlayPrompt } from '../game/PlayPrompt';
import { usePlayerStore } from '../../../state/usePlayerStore';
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

// Listen for interactions even while another message has priority in the shared space.
export function OnboardingCoachTip({ anchor, hidden }: { anchor: CoachTipId; hidden: boolean }) {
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

  if (hidden || !active || runStatus === 'completed' || runStatus === 'failed') return null;

  return (
    <PlayPrompt
      message={{ title: content.body, body: '' }}
      dismissLabel={content.dismissLabel}
      dismiss={() => coachController.markDone(anchor)}
    />
  );
}
