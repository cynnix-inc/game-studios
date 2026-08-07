/**
 * Shared state for the first-play variant rule card, mirroring
 * coachController.ts: a tiny external store read via useSyncExternalStore,
 * built by a factory with injected deps so every branch is testable from node
 * jest. The app-wide singleton (wired to real storage/env) lives in
 * ruleCardControllerInstance.ts.
 */

import type { PlayVariant } from '../game/variantRules';
import { onboardingSuppressedByEnv, type OnboardingEnv } from './introGate';
import type { OnboardingFlags } from './onboardingFlagsModel';
import { ruleCardFlagKey, ruleCardVariantFor, seenMapFromFlags, type RuleCardSeenMap, type RuleCardVariant } from './ruleCardModel';

export type RuleCardSnapshot = {
  /** False until the persisted flags have been read. No card renders before that. */
  ready: boolean;
  /** True when the env gate (visual/e2e harnesses) says the card must stay hidden. */
  suppressed: boolean;
  seen: RuleCardSeenMap;
};

export type RuleCardControllerDeps = {
  readFlags: () => Promise<OnboardingFlags>;
  writeFlags: (update: Partial<OnboardingFlags>) => Promise<void>;
  readEnv: () => OnboardingEnv;
};

const ALL_SEEN: RuleCardSeenMap = { 'sudoku-x': true, windoku: true, 'even-odd': true, killer: true };

export function createRuleCardController(deps: RuleCardControllerDeps) {
  // Safe default until init resolves: everything "seen" so nothing can flash.
  let snapshot: RuleCardSnapshot = { ready: false, suppressed: false, seen: { ...ALL_SEEN } };
  const listeners = new Set<() => void>();
  let initStarted = false;

  function setSnapshot(next: RuleCardSnapshot) {
    snapshot = next;
    for (const listener of listeners) listener();
  }

  return {
    getSnapshot(): RuleCardSnapshot {
      return snapshot;
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** Idempotent; the card mount calls it on every game screen, only the first call does work. */
    async init(): Promise<void> {
      if (initStarted) return;
      initStarted = true;
      if (onboardingSuppressedByEnv(deps.readEnv())) {
        setSnapshot({ ready: true, suppressed: true, seen: { ...ALL_SEEN } });
        return;
      }
      const flags = await deps.readFlags();
      setSnapshot({ ready: true, suppressed: false, seen: seenMapFromFlags(flags) });
    },

    /** Retire a variant's card forever (its dismiss control). */
    markSeen(variant: RuleCardVariant): void {
      if (snapshot.seen[variant]) return;
      setSnapshot({ ...snapshot, seen: { ...snapshot.seen, [variant]: true } });
      void deps.writeFlags({ [ruleCardFlagKey(variant)]: true });
    },

    /** The card the current game should show right now, or null. */
    visibleCard(variant: PlayVariant): RuleCardVariant | null {
      if (!snapshot.ready || snapshot.suppressed) return null;
      const ruleVariant = ruleCardVariantFor(variant);
      if (ruleVariant == null || snapshot.seen[ruleVariant]) return null;
      return ruleVariant;
    },
  };
}

export type RuleCardController = ReturnType<typeof createRuleCardController>;

/**
 * Whether the rule card claims the game's single help slot right now (owner rule 2026-08-07:
 * only one help window at a time — the variant's rule outranks the coach tips).
 *
 * Deliberately holds the slot while the flags are still being READ on a variant board: if the
 * coach showed during that window and the rule card then arrived, the two would stack — exactly
 * the double-bubble this exists to prevent. On classic boards (no rule card exists) and under
 * env suppression the slot is free immediately.
 */
export function ruleCardHoldsHelp(snapshot: RuleCardSnapshot, variant: PlayVariant): boolean {
  const ruleVariant = ruleCardVariantFor(variant);
  if (ruleVariant == null) return false;
  if (!snapshot.ready) return true;
  if (snapshot.suppressed) return false;
  return !snapshot.seen[ruleVariant];
}
