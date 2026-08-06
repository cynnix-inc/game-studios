/**
 * Shared state for the coach tips. The three OnboardingCoachTip mounts live in
 * different layout containers inside GameScreen (each anchored next to its
 * target), so they cannot share React state without new plumbing through the
 * screen — instead they all read this tiny external store via
 * useSyncExternalStore. Factory + injected deps so every branch is testable;
 * the app-wide singleton (which wires in the react-native-touching storage) is
 * in coachControllerInstance.ts so this file stays importable from node jest.
 */

import { activeCoachTip, coachFlagKey, doneMapFromFlags, type CoachDoneMap, type CoachTipId } from './coachModel';
import { onboardingSuppressedByEnv, type OnboardingEnv } from './introGate';
import type { OnboardingFlags } from './onboardingFlagsModel';

export type CoachSnapshot = {
  /** False until the persisted flags have been read. No tip renders before that. */
  ready: boolean;
  /** True when the env gate (visual/e2e harnesses) says the coach must stay hidden. */
  suppressed: boolean;
  done: CoachDoneMap;
};

export type CoachControllerDeps = {
  readFlags: () => Promise<OnboardingFlags>;
  writeFlags: (update: Partial<OnboardingFlags>) => Promise<void>;
  readEnv: () => OnboardingEnv;
};

const ALL_DONE: CoachDoneMap = { digitPad: true, notes: true, hint: true };

export function createCoachController(deps: CoachControllerDeps) {
  // Safe default until init resolves: everything "done" so nothing can flash.
  let snapshot: CoachSnapshot = { ready: false, suppressed: false, done: { ...ALL_DONE } };
  const listeners = new Set<() => void>();
  let initStarted = false;

  function setSnapshot(next: CoachSnapshot) {
    snapshot = next;
    for (const listener of listeners) listener();
  }

  return {
    getSnapshot(): CoachSnapshot {
      return snapshot;
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** Idempotent; every tip mount calls it, only the first one does work. */
    async init(): Promise<void> {
      if (initStarted) return;
      initStarted = true;
      if (onboardingSuppressedByEnv(deps.readEnv())) {
        setSnapshot({ ready: true, suppressed: true, done: { ...ALL_DONE } });
        return;
      }
      const flags = await deps.readFlags();
      setSnapshot({ ready: true, suppressed: false, done: doneMapFromFlags(flags) });
    },

    /** Retire a tip forever (interaction with its target, or its dismiss control). */
    markDone(id: CoachTipId): void {
      if (snapshot.done[id]) return;
      setSnapshot({ ...snapshot, done: { ...snapshot.done, [id]: true } });
      void deps.writeFlags({ [coachFlagKey(id)]: true });
    },

    /** The tip that should render right now, or null. */
    activeTip(): CoachTipId | null {
      if (!snapshot.ready || snapshot.suppressed) return null;
      return activeCoachTip(snapshot.done);
    },
  };
}

export type CoachController = ReturnType<typeof createCoachController>;
