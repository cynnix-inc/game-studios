jest.mock('../../services/telemetry', () => ({
  trackEvent: jest.fn(async () => {}),
}));

jest.mock('../../services/stats', () => ({
  recordRunStarted: jest.fn(async () => {}),
  recordRunCompleted: jest.fn(async () => {}),
  recordRunAbandoned: jest.fn(async () => {}),
  recordDailySubmissionResult: jest.fn(async () => {}),
  syncStatsOnce: jest.fn(async () => {}),
  loadLocalStats: jest.fn(async () => ({})),
}));

jest.mock('../../services/daily', () => ({
  loadDailyByDateKey: jest.fn(async () => ({ ok: false, reason: 'offline' })),
}));

import { usePlayerStore } from '../usePlayerStore';
import { trackEvent } from '../../services/telemetry';
import { useSettingsStore } from '../../state/useSettingsStore';
import {
  assertPuzzleSolutionContract,
  generateRatedFreePlay,
  getRunTimerElapsedMs,
  serializeGrid,
  type RunTimer,
  type SudokuMove,
} from '@cynnix-studios/sudoku-core';

function makeGrid(fill: number): number[] {
  return Array.from({ length: 81 }, () => fill);
}

function resetStoreForTest() {
  // Minimal deterministic state for tests; we avoid generator randomness.
  usePlayerStore.setState({
    profile: null,
    guestEnabled: false,
    deviceId: 'device_test',
    revision: 0,
    moves: [],
    notesMode: false,
    notes: Array.from({ length: 81 }, () => new Set<number>()),
    undoStack: [],
    redoStack: [],
    mode: 'free',
    dailyDateKey: null,
    dailyLoad: { status: 'idle' },
    dailySource: null,
    // Not resetting the variant let a test that started e.g. a Sudoku X run leak diagonal rules
    // into every later suite (the hint solver then reads the seeded classic board as Sudoku X).
    variantId: 'classic',
    subVariantId: 'classic:9x9',
    difficulty: 'skilled',
    puzzle: makeGrid(0) as unknown as never,
    solution: makeGrid(1) as unknown as never,
    givensMask: Array.from({ length: 81 }, () => false),
    selectedIndex: null,
    mistakes: 0,
    hintsUsedCount: 0,
    hintBreakdown: {},
    runTimer: { startedAtMs: 0, totalPausedMs: 0, pausedAtMs: null } as unknown as never,
    runStatus: 'running',
    // The seeded board stands in for a deliberately started run; boot-placeholder behavior is
    // exercised explicitly by the phantom-save regression test below.
    runWasStarted: true,
    completedAtMs: null,
    completionClientSubmissionId: null,
    // Epic1 additions (notes/undo/redo) will be set by implementation.
  } as never);
  useSettingsStore.setState({ settings: null } as never);
}

describe('usePlayerStore: initial puzzle contract', () => {
  it('initial puzzle givens match solution and are unique', () => {
    const s = usePlayerStore.getState();
    const givensOnly = s.puzzle.map((v, i) => (s.givensMask[i] ? v : 0));
    assertPuzzleSolutionContract(givensOnly, s.solution);
  });
});

describe('usePlayerStore: boot placeholder must never persist', () => {
  beforeEach(() => resetStoreForTest());

  it('getSavePayload is null until a run is deliberately started (phantom "Continue" regression)', () => {
    // Boot state: the store holds a placeholder board no player asked for. The unload-time save
    // flush used to persist it, so refreshing the menu manufactured an in-progress game.
    usePlayerStore.setState({ runWasStarted: false } as never);
    expect(usePlayerStore.getState().getSavePayload()).toBeNull();

    // Sudoku X generates in-process; the classic path draws from packs, whose started-tracking
    // write rejects in node (AsyncStorage needs `window`) and would kill the suite.
    usePlayerStore.getState().newPuzzle('skilled', { variantId: 'sudoku-x' });
    expect(usePlayerStore.getState().getSavePayload()).not.toBeNull();
  });
});

describe('usePlayerStore Epic 1: notes + undo/redo', () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  it('toggles notes without changing the cell value', () => {
    const s = usePlayerStore.getState();
    s.selectCell(0);
    s.toggleNotesMode();
    s.inputDigit(3);

    const after = usePlayerStore.getState();
    expect(after.puzzle[0]).toBe(0);
    expect(after.notes[0]?.has(3)).toBe(true);
  });

  it('undo reverts a value change and redo reapplies it', () => {
    const s = usePlayerStore.getState();
    s.selectCell(0);
    s.inputDigit(5);
    expect(usePlayerStore.getState().puzzle[0]).toBe(5);

    s.undo();
    expect(usePlayerStore.getState().puzzle[0]).toBe(0);

    s.redo();
    expect(usePlayerStore.getState().puzzle[0]).toBe(5);
  });
});

describe('usePlayerStore: auto-advance', () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  it('advances to the next empty editable cell after digit entry when enabled', () => {
    // Enable auto-advance
    useSettingsStore.setState({
      settings: {
        schemaVersion: 1,
        kind: 'sudoku_settings',
        updatedAtMs: 0,
        updatedByDeviceId: 'device_test',
        toggles: { autoAdvance: true },
        extra: {},
      },
    } as never);

    // Mark cell 1 as given, so the next empty editable should be cell 2.
    usePlayerStore.setState({ givensMask: [false, true, false, ...Array.from({ length: 78 }, () => false)] } as never);

    const s = usePlayerStore.getState();
    s.selectCell(0);
    s.inputDigit(5);

    expect(usePlayerStore.getState().selectedIndex).toBe(2);
  });

  it('advances backward when enabled and autoAdvanceDirection is backward (Shift parity)', () => {
    // Enable auto-advance
    useSettingsStore.setState({
      settings: {
        schemaVersion: 1,
        kind: 'sudoku_settings',
        updatedAtMs: 0,
        updatedByDeviceId: 'device_test',
        toggles: { autoAdvance: true },
        extra: {},
      },
    } as never);

    // Mark cell 1 as given, so from cell 2 the previous empty editable should be cell 0.
    usePlayerStore.setState({ givensMask: [false, true, false, ...Array.from({ length: 78 }, () => false)] } as never);

    const s = usePlayerStore.getState();
    s.selectCell(2);
    s.inputDigit(5, { autoAdvanceDirection: 'backward' });

    expect(usePlayerStore.getState().selectedIndex).toBe(0);
  });
});

describe('usePlayerStore: hint types (Make)', () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  function makeSingleCandidatePuzzle(): number[] {
    // Row 0 has digits 1..8 filled at cols 1..8. Cell (0,0) must be 9.
    const g = makeGrid(0);
    g[1] = 1;
    g[2] = 2;
    g[3] = 3;
    g[4] = 4;
    g[5] = 5;
    g[6] = 6;
    g[7] = 7;
    g[8] = 8;
    return g;
  }

  it('show_candidates records a hint and returns candidates without mutating the puzzle', () => {
    usePlayerStore.setState({
      puzzle: makeSingleCandidatePuzzle() as unknown as never,
      selectedIndex: 0,
      givensMask: Array.from({ length: 81 }, () => false),
    } as never);

    const before = usePlayerStore.getState().puzzle.slice();
    const candidates = usePlayerStore.getState().hintShowCandidates();

    expect(candidates).not.toBeNull();
    expect(candidates && candidates.has(9)).toBe(true);
    expect(usePlayerStore.getState().puzzle).toEqual(before);
    expect(usePlayerStore.getState().hintsUsedCount).toBe(1);
    expect(usePlayerStore.getState().hintBreakdown.show_candidates).toBe(1);
  });

  it('explain_technique records a hint and selects the square the step is about', () => {
    // A real, uniquely-solvable board: the technique solver only reasons about those, which is what
    // stops it teaching a step on a board a wrong entry has already ruined.
    const generated = generateRatedFreePlay('novice', { seedString: 'us3:store-logic-hint:1' });
    usePlayerStore.setState({
      puzzle: generated.puzzle as unknown as never,
      solution: generated.solution as unknown as never,
      givensMask: generated.givensMask,
      selectedIndex: null,
    } as never);

    const res = usePlayerStore.getState().hintExplainTechnique();

    expect(res).not.toBeNull();
    expect(res?.kind).toBe('step');
    if (res?.kind !== 'step') throw new Error('expected a teachable step');
    expect(res.title.length).toBeGreaterThan(0);
    expect(res.focusCell).not.toBeNull();
    expect(usePlayerStore.getState().selectedIndex).toBe(res.focusCell);
    expect(usePlayerStore.getState().hintsUsedCount).toBe(1);
    expect(usePlayerStore.getState().hintBreakdown.explain_technique).toBe(1);
  });
});

describe('usePlayerStore: Zen mode', () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  it('increments mistakes and logs mistake moves when zenMode is enabled (but lives are unlimited)', () => {
    useSettingsStore.setState({
      settings: {
        schemaVersion: 1,
        kind: 'sudoku_settings',
        updatedAtMs: 0,
        updatedByDeviceId: 'device_test',
        toggles: { zenMode: true },
        extra: {},
      },
    } as never);

    const s = usePlayerStore.getState();
    s.selectCell(0);
    // resetStoreForTest sets solution to all 1s, so 2 is wrong.
    s.inputDigit(2);

    const after = usePlayerStore.getState();
    expect(after.mistakes).toBe(1);
    expect(after.moves.some((m) => m.kind === 'mistake')).toBe(true);
    // With deviceId present, a wrong entry records both `set` and `mistake` moves.
    expect(after.revision).toBe(2);
    // Zen implies unlimited lives; a single wrong entry should never fail the run.
    expect(after.runStatus).toBe('running');
  });

  // Zen is a Free Play modifier. Daily is a ranked, comparable run: everyone plays the same board
  // under the same rules, so a saved preference must never disarm its lives limit.
  it('does not apply to a Daily run: the lives limit still ends the game', () => {
    useSettingsStore.setState({
      settings: {
        schemaVersion: 1,
        kind: 'sudoku_settings',
        updatedAtMs: 0,
        updatedByDeviceId: 'device_test',
        toggles: { zenMode: true },
        extra: { gameplay: { livesLimit: 1 } },
      },
    } as never);
    usePlayerStore.setState({ mode: 'daily' } as never);

    const s = usePlayerStore.getState();
    s.selectCell(0);
    s.inputDigit(2);

    expect(usePlayerStore.getState().runStatus).toBe('failed');
  });

  it('still applies in Free Play with the same settings', () => {
    useSettingsStore.setState({
      settings: {
        schemaVersion: 1,
        kind: 'sudoku_settings',
        updatedAtMs: 0,
        updatedByDeviceId: 'device_test',
        toggles: { zenMode: true },
        extra: { gameplay: { livesLimit: 1 } },
      },
    } as never);
    usePlayerStore.setState({ mode: 'free' } as never);

    const s = usePlayerStore.getState();
    s.selectCell(0);
    s.inputDigit(2);

    expect(usePlayerStore.getState().runStatus).toBe('running');
  });
});

describe('usePlayerStore: lives limit (loss)', () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  it('sets runStatus=failed and pauses timer when a wrong entry hits the lives limit', () => {
    useSettingsStore.setState({
      settings: {
        schemaVersion: 1,
        kind: 'sudoku_settings',
        updatedAtMs: 0,
        updatedByDeviceId: 'device_test',
        extra: { gameplay: { livesLimit: 1 } },
      },
    } as never);

    const s = usePlayerStore.getState();
    s.selectCell(0);
    // resetStoreForTest sets solution to all 1s, so 2 is wrong.
    s.inputDigit(2);

    const after = usePlayerStore.getState();
    expect(after.runStatus).toBe('failed');
    expect(after.runTimer.pausedAtMs).not.toBeNull();
  });
});

describe('usePlayerStore Epic 10: telemetry completion', () => {
  beforeEach(() => {
    resetStoreForTest();
    jest.clearAllMocks();
  });

  it('emits complete_puzzle with ranked=false for free play', () => {
    usePlayerStore.setState({ mode: 'free', difficulty: 'advanced' } as never);
    usePlayerStore.getState().markCompleted({ clientSubmissionId: 'cid_free', completedAtMs: 1000, nowMs: 1000 });

    expect(trackEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'complete_puzzle',
        props: expect.objectContaining({
          mode: 'free',
          difficulty: 'advanced',
          ranked: false,
          correlation_id: 'cid_free',
        }),
      }),
    );
  });

  it('emits complete_puzzle with ranked=null for daily', () => {
    usePlayerStore.setState({ mode: 'daily', dailyDateKey: '2025-12-22', difficulty: 'novice' } as never);
    usePlayerStore.getState().markCompleted({ clientSubmissionId: 'cid_daily', completedAtMs: 1000, nowMs: 1000 });

    expect(trackEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'complete_puzzle',
        props: expect.objectContaining({
          mode: 'daily',
          ranked: null,
          correlation_id: 'cid_daily',
          utc_date: '2025-12-22',
        }),
      }),
    );
  });
});

describe('usePlayerStore: input is blocked while the run is paused', () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  it('ignores digit entry, clear, undo, and hints while paused; input works again after resume', () => {
    const s = usePlayerStore.getState();
    s.selectCell(0);
    s.inputDigit(5);
    expect(usePlayerStore.getState().puzzle[0]).toBe(5);

    usePlayerStore.getState().pauseRun();

    usePlayerStore.getState().inputDigit(7);
    expect(usePlayerStore.getState().puzzle[0]).toBe(5);

    usePlayerStore.getState().clearCell();
    expect(usePlayerStore.getState().puzzle[0]).toBe(5);

    usePlayerStore.getState().undo();
    expect(usePlayerStore.getState().puzzle[0]).toBe(5);

    expect(usePlayerStore.getState().hintShowCandidates()).toBeNull();
    expect(usePlayerStore.getState().hintExplainTechnique()).toBeNull();
    const hintsBefore = usePlayerStore.getState().hintsUsedCount;
    usePlayerStore.getState().hintRevealCellValue();
    expect(usePlayerStore.getState().hintsUsedCount).toBe(hintsBefore);

    usePlayerStore.getState().resumeRun();
    usePlayerStore.getState().inputDigit(7);
    expect(usePlayerStore.getState().puzzle[0]).toBe(7);
  });
});

describe('usePlayerStore: failed daily load must not corrupt the save slot', () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  it('marks the daily unavailable, keeps the previous board, and getSavePayload returns null', async () => {
    const prevPuzzle = usePlayerStore.getState().puzzle;
    const prevSolution = usePlayerStore.getState().solution;

    // The mocked loadDailyByDateKey always fails with { ok: false, reason: 'offline' }.
    await usePlayerStore.getState().loadDaily('2026-08-04');

    const after = usePlayerStore.getState();
    expect(after.mode).toBe('daily');
    expect(after.dailyLoad.status).toBe('unavailable');
    // The previous run's board is untouched...
    expect(after.puzzle).toEqual(prevPuzzle);
    expect(after.solution).toEqual(prevSolution);
    // ...and must never be persisted as a daily save (that would corrupt the single slot).
    expect(after.getSavePayload()).toBeNull();
  });

  it('getSavePayload still saves a ready daily run', () => {
    usePlayerStore.setState({
      mode: 'daily',
      dailyDateKey: '2026-08-04',
      dailyLoad: { status: 'ready' },
      // loadDaily sets this on a real install; the fixture seeds state directly.
      runWasStarted: true,
    } as never);
    const payload = usePlayerStore.getState().getSavePayload();
    expect(payload).not.toBeNull();
    expect(payload?.mode).toBe('daily');
  });
});

describe('usePlayerStore: run timer persistence on hydrate/resume', () => {
  beforeEach(() => {
    resetStoreForTest();
    jest.restoreAllMocks();
  });

  it('prefers persisted runTimer on hydrateFromSave even when moves exist (so elapsed time does not reset)', () => {
    // Freeze "now" so hydrateFromSave would previously reset startedAtMs when folding moves.
    jest.spyOn(Date, 'now').mockReturnValue(100_000);

    const puzzle = makeGrid(0);
    const solution = makeGrid(1);
    const serializedPuzzle = serializeGrid(puzzle as never);
    const serializedSolution = serializeGrid(solution as never);

    const persistedTimer: RunTimer = { startedAtMs: 10_000, totalPausedMs: 2_000, pausedAtMs: 99_000 };
    const moves: SudokuMove[] = [
      { schemaVersion: 1, device_id: 'device_test', rev: 1, ts: 20_000, kind: 'set', cell: 0, value: 5 },
    ];

    usePlayerStore.getState().hydrateFromSave(serializedPuzzle, serializedSolution, Array.from({ length: 81 }, () => false), {
      deviceId: 'device_test',
      revision: 1,
      moves,
      runTimer: persistedTimer,
      runStatus: 'paused',
    });

    const after = usePlayerStore.getState();
    expect(after.runTimer).toEqual(persistedTimer);
    expect(after.runStatus).toBe('paused');

    // Sanity: elapsed time should reflect the persisted timer (not be reset to ~0).
    const elapsedMs0 = getRunTimerElapsedMs(after.runTimer, 100_000);
    expect(elapsedMs0).toBeGreaterThan(0);

    // Resume should clear pausedAtMs and elapsed should tick forward.
    usePlayerStore.getState().resumeRun(100_000);
    const resumed = usePlayerStore.getState();
    expect(resumed.runStatus).toBe('running');
    expect(resumed.runTimer.pausedAtMs).toBeNull();

    const elapsedMs1 = getRunTimerElapsedMs(resumed.runTimer, 101_000);
    expect(elapsedMs1).toBeGreaterThan(elapsedMs0);
  });
});


