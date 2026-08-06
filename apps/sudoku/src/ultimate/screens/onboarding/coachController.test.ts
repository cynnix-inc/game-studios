import { createCoachController, type CoachControllerDeps } from './coachController';
import { FLAGS_ALL_SEEN, FLAGS_NONE_SEEN, type OnboardingFlags } from './onboardingFlagsModel';
import type { OnboardingEnv } from './introGate';

function deps(overrides: Partial<CoachControllerDeps> = {}): CoachControllerDeps & { writes: Partial<OnboardingFlags>[] } {
  const writes: Partial<OnboardingFlags>[] = [];
  return {
    writes,
    readFlags: async () => ({ ...FLAGS_NONE_SEEN }),
    writeFlags: async (update) => {
      writes.push(update);
    },
    readEnv: (): OnboardingEnv => ({ forceIntro: false, visualTest: false, e2e: false }),
    ...overrides,
  };
}

describe('coachController: init', () => {
  it('renders nothing before init resolves (safe default: all done, not ready)', () => {
    const c = createCoachController(deps());
    expect(c.getSnapshot().ready).toBe(false);
    expect(c.activeTip()).toBeNull();
  });

  it('fresh flags → the digit pad tip is active', async () => {
    const c = createCoachController(deps());
    await c.init();
    expect(c.getSnapshot()).toEqual({
      ready: true,
      suppressed: false,
      done: { digitPad: false, notes: false, hint: false },
    });
    expect(c.activeTip()).toBe('digitPad');
  });

  it('is idempotent: a second init never re-reads flags', async () => {
    let reads = 0;
    const d = deps({
      readFlags: async () => {
        reads += 1;
        return { ...FLAGS_NONE_SEEN };
      },
    });
    const c = createCoachController(d);
    await Promise.all([c.init(), c.init()]);
    await c.init();
    expect(reads).toBe(1);
  });

  it('suppressed env (visual/e2e harness) → ready but silent, and flags are never even read', async () => {
    let reads = 0;
    const d = deps({
      readEnv: () => ({ forceIntro: false, visualTest: true, e2e: false }),
      readFlags: async () => {
        reads += 1;
        return { ...FLAGS_NONE_SEEN };
      },
    });
    const c = createCoachController(d);
    await c.init();
    expect(c.getSnapshot().suppressed).toBe(true);
    expect(c.activeTip()).toBeNull();
    expect(reads).toBe(0);
  });

  it('__FORCE_INTRO__ re-enables the coach under a harness (deliberate e2e exercising)', async () => {
    const c = createCoachController(deps({ readEnv: () => ({ forceIntro: true, visualTest: false, e2e: true }) }));
    await c.init();
    expect(c.getSnapshot().suppressed).toBe(false);
    expect(c.activeTip()).toBe('digitPad');
  });

  it('storage read failure fails soft to all-done (flags module contract) → no tips', async () => {
    // readOnboardingFlags itself returns FLAGS_ALL_SEEN on a read failure; the
    // controller just has to respect it.
    const c = createCoachController(deps({ readFlags: async () => ({ ...FLAGS_ALL_SEEN }) }));
    await c.init();
    expect(c.activeTip()).toBeNull();
  });
});

describe('coachController: markDone', () => {
  it('advances to the next tip and persists exactly the per-tip flag', async () => {
    const d = deps();
    const c = createCoachController(d);
    await c.init();

    c.markDone('digitPad');
    expect(c.activeTip()).toBe('notes');
    c.markDone('notes');
    expect(c.activeTip()).toBe('hint');
    c.markDone('hint');
    expect(c.activeTip()).toBeNull();

    expect(d.writes).toEqual([{ coachDigitPadDone: true }, { coachNotesDone: true }, { coachHintDone: true }]);
  });

  it('marking an already-done tip is a no-op (no duplicate persistence)', async () => {
    const d = deps();
    const c = createCoachController(d);
    await c.init();
    c.markDone('notes');
    c.markDone('notes');
    expect(d.writes).toEqual([{ coachNotesDone: true }]);
  });

  it('out-of-order interaction retires a tip that never showed', async () => {
    const d = deps();
    const c = createCoachController(d);
    await c.init();
    // Player toggles Notes while the digit-pad tip is showing.
    c.markDone('notes');
    expect(c.activeTip()).toBe('digitPad');
    c.markDone('digitPad');
    // Notes is already retired — the hint tip comes next.
    expect(c.activeTip()).toBe('hint');
  });

  it('notifies subscribers and stops notifying after unsubscribe', async () => {
    const c = createCoachController(deps());
    await c.init();
    let calls = 0;
    const unsubscribe = c.subscribe(() => {
      calls += 1;
    });
    c.markDone('digitPad');
    expect(calls).toBe(1);
    unsubscribe();
    c.markDone('notes');
    expect(calls).toBe(1);
  });
});
