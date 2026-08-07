import { FLAGS_ALL_SEEN, FLAGS_NONE_SEEN, type OnboardingFlags } from './onboardingFlagsModel';
import { createRuleCardController, ruleCardHoldsHelp, type RuleCardControllerDeps } from './ruleCardController';

const ENV_PLAIN = { forceIntro: false, visualTest: false, e2e: false };

function makeDeps(overrides?: Partial<RuleCardControllerDeps> & { flags?: OnboardingFlags }) {
  const writes: Array<Partial<OnboardingFlags>> = [];
  const deps: RuleCardControllerDeps = {
    readFlags: async () => ({ ...(overrides?.flags ?? FLAGS_NONE_SEEN) }),
    writeFlags: async (update) => {
      writes.push(update);
    },
    readEnv: () => ({ ...ENV_PLAIN }),
    ...overrides,
  };
  return { deps, writes };
}

describe('createRuleCardController: safe default before init', () => {
  it('shows nothing before the flags are read, whatever the variant', () => {
    const { deps } = makeDeps();
    const controller = createRuleCardController(deps);
    expect(controller.getSnapshot().ready).toBe(false);
    expect(controller.visibleCard('sudoku-x')).toBeNull();
    expect(controller.visibleCard('windoku')).toBeNull();
    expect(controller.visibleCard('classic')).toBeNull();
  });
});

describe('init', () => {
  it('fresh flags → both cards available, classic still shows nothing', async () => {
    const { deps } = makeDeps();
    const controller = createRuleCardController(deps);
    await controller.init();
    expect(controller.visibleCard('sudoku-x')).toBe('sudoku-x');
    expect(controller.visibleCard('windoku')).toBe('windoku');
    expect(controller.visibleCard('classic')).toBeNull();
  });

  it('already-seen flags → nothing shows', async () => {
    const { deps } = makeDeps({ flags: FLAGS_ALL_SEEN });
    const controller = createRuleCardController(deps);
    await controller.init();
    expect(controller.visibleCard('sudoku-x')).toBeNull();
    expect(controller.visibleCard('windoku')).toBeNull();
  });

  it('per-variant flags stay independent', async () => {
    const { deps } = makeDeps({ flags: { ...FLAGS_NONE_SEEN, ruleCardSudokuXSeen: true } });
    const controller = createRuleCardController(deps);
    await controller.init();
    expect(controller.visibleCard('sudoku-x')).toBeNull();
    expect(controller.visibleCard('windoku')).toBe('windoku');
  });

  it('is idempotent: the second call never re-reads storage', async () => {
    let reads = 0;
    const { deps } = makeDeps({
      readFlags: async () => {
        reads += 1;
        return { ...FLAGS_NONE_SEEN };
      },
    });
    const controller = createRuleCardController(deps);
    await controller.init();
    await controller.init();
    expect(reads).toBe(1);
  });

  it('env suppression (visual/e2e harness) hides the cards without touching storage', async () => {
    let reads = 0;
    const { deps } = makeDeps({
      readFlags: async () => {
        reads += 1;
        return { ...FLAGS_NONE_SEEN };
      },
      readEnv: () => ({ ...ENV_PLAIN, e2e: true }),
    });
    const controller = createRuleCardController(deps);
    await controller.init();
    expect(controller.getSnapshot().suppressed).toBe(true);
    expect(controller.visibleCard('windoku')).toBeNull();
    expect(reads).toBe(0);
  });

  it('__FORCE_INTRO__ defeats env suppression, matching the coach', async () => {
    const { deps } = makeDeps({ readEnv: () => ({ forceIntro: true, visualTest: false, e2e: true }) });
    const controller = createRuleCardController(deps);
    await controller.init();
    expect(controller.visibleCard('sudoku-x')).toBe('sudoku-x');
  });
});

describe('markSeen', () => {
  it('retires the card immediately and persists exactly its own flag', async () => {
    const { deps, writes } = makeDeps();
    const controller = createRuleCardController(deps);
    await controller.init();
    controller.markSeen('windoku');
    expect(controller.visibleCard('windoku')).toBeNull();
    expect(controller.visibleCard('sudoku-x')).toBe('sudoku-x');
    expect(writes).toEqual([{ ruleCardWindokuSeen: true }]);
  });

  it('is a no-op (no duplicate write) when already seen', async () => {
    const { deps, writes } = makeDeps();
    const controller = createRuleCardController(deps);
    await controller.init();
    controller.markSeen('sudoku-x');
    controller.markSeen('sudoku-x');
    expect(writes).toEqual([{ ruleCardSudokuXSeen: true }]);
  });

  it('notifies subscribers so mounted cards re-render', async () => {
    const { deps } = makeDeps();
    const controller = createRuleCardController(deps);
    await controller.init();
    let notified = 0;
    controller.subscribe(() => {
      notified += 1;
    });
    controller.markSeen('windoku');
    expect(notified).toBe(1);
  });
});

describe('ruleCardHoldsHelp: only one help window at a time, the rule card outranks the coach', () => {
  it('never holds the slot on a classic board, even before the flags resolve', async () => {
    const { deps } = makeDeps();
    const controller = createRuleCardController(deps);
    expect(ruleCardHoldsHelp(controller.getSnapshot(), 'classic')).toBe(false);
    await controller.init();
    expect(ruleCardHoldsHelp(controller.getSnapshot(), 'classic')).toBe(false);
  });

  it('holds the slot on a variant board while the flags are still being read (no double bubble)', () => {
    const { deps } = makeDeps();
    const controller = createRuleCardController(deps);
    expect(ruleCardHoldsHelp(controller.getSnapshot(), 'windoku')).toBe(true);
    expect(ruleCardHoldsHelp(controller.getSnapshot(), 'sudoku-x')).toBe(true);
  });

  it('holds while the card is unseen, frees the slot the moment it is dismissed', async () => {
    const { deps } = makeDeps();
    const controller = createRuleCardController(deps);
    await controller.init();
    expect(ruleCardHoldsHelp(controller.getSnapshot(), 'windoku')).toBe(true);
    controller.markSeen('windoku');
    expect(ruleCardHoldsHelp(controller.getSnapshot(), 'windoku')).toBe(false);
    // The other variant's card is untouched.
    expect(ruleCardHoldsHelp(controller.getSnapshot(), 'sudoku-x')).toBe(true);
  });

  it('frees the slot under env suppression (the coach is env-gated on its own)', async () => {
    const { deps } = makeDeps({ readEnv: () => ({ ...ENV_PLAIN, e2e: true }) });
    const controller = createRuleCardController(deps);
    await controller.init();
    expect(ruleCardHoldsHelp(controller.getSnapshot(), 'windoku')).toBe(false);
  });
});
