import React from 'react';
import { PlayPrompt } from '../game/PlayPrompt';
import { usePlayerStore } from '../../../state/usePlayerStore';
import type { PlayVariant } from '../game/variantRules';
import { ruleCardController } from './ruleCardControllerInstance';
import { ruleCardContent } from './ruleCardModel';

/** A variant's first rule stays in the guidance area until acknowledged. */
export function VariantRuleCard({ variant }: { variant: PlayVariant }) {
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

  if (!active || !content || runStatus === 'completed' || runStatus === 'failed') return null;
  return (
    <PlayPrompt
      message={{ title: content.title, body: content.body }}
      dismissLabel={content.dismissLabel}
      dismiss={() => ruleCardController.markSeen(active)}
    />
  );
}
