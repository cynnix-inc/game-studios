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

// Free-play pack loading touches AsyncStorage (no window in the node test env); serve a fixed,
// valid classic board so newPuzzle can run.
jest.mock('../../services/freeplayPacks', () => ({
  freePlayPacksService: {
    getPuzzleSync: () => {
      const solution: number[] = [];
      for (let r = 0; r < 9; r++) {
        for (let c = 0; c < 9; c++) solution.push(((r * 3 + Math.floor(r / 3) + c) % 9) + 1);
      }
      const puzzle = solution.slice();
      for (let i = 0; i < 81; i += 3) puzzle[i] = 0;
      return { puzzle, solution };
    },
  },
}));

import { usePlayerStore } from '../usePlayerStore';
import { useSettingsStore } from '../useSettingsStore';
import { trackEvent } from '../../services/telemetry';
import { WRONG_ENTRY_FLASH_MS } from '../../ultimate/screens/game/wrongEntryFlash';
import { generateRatedFreePlay, serializeGrid } from '@cynnix-studios/sudoku-core';

function makeGrid(fill: number): number[] {
  return Array.from({ length: 81 }, () => fill);
}

function resetStoreForTest() {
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
    completedAtMs: null,
    completionClientSubmissionId: null,
    statsStartedCounted: false,
    zenModeAtStart: null,
    wrongEntryFlash: null,
  } as never);
  useSettingsStore.setState({ settings: null } as never);
}

beforeEach(() => {
  resetStoreForTest();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// check_selected_cell
// ---------------------------------------------------------------------------

describe('hintCheckSelectedCell', () => {
  it('charges check_selected_cell exactly once, answers honestly, and never mutates the board', () => {
    // Solution is all 1s: cell 0 holds a correct entry, cell 1 a wrong one.
    const puzzle = makeGrid(0);
    puzzle[0] = 1;
    puzzle[1] = 2;
    usePlayerStore.setState({ puzzle: puzzle as unknown as never, selectedIndex: 0 } as never);
    const before = usePlayerStore.getState().puzzle.slice();

    const right = usePlayerStore.getState().hintCheckSelectedCell();
    expect(right).not.toBeNull();
    expect(right!.kind).toBe('checked');
    expect(right!.correct).toBe(true);
    expect(usePlayerStore.getState().hintBreakdown.check_selected_cell).toBe(1);
    expect(usePlayerStore.getState().hintsUsedCount).toBe(1);
    // The ONLY breakdown key touched is check_selected_cell.
    expect(Object.keys(usePlayerStore.getState().hintBreakdown)).toEqual(['check_selected_cell']);

    usePlayerStore.getState().selectCell(1);
    const wrong = usePlayerStore.getState().hintCheckSelectedCell();
    expect(wrong!.correct).toBe(false);
    expect(usePlayerStore.getState().hintBreakdown.check_selected_cell).toBe(2);

    expect(usePlayerStore.getState().puzzle).toEqual(before);
    // The check is also a real move-log event, so a restored save re-derives the same penalty.
    expect(usePlayerStore.getState().moves.filter((m) => m.kind === 'hint' && m.hintType === 'check_selected_cell')).toHaveLength(2);
    expect(trackEvent).toHaveBeenCalledWith({ name: 'hint_used', props: { type: 'check_selected_cell' } });
  });

  it('never leaks a digit in either answer', () => {
    const puzzle = makeGrid(0);
    puzzle[0] = 1; // correct
    puzzle[1] = 2; // wrong
    usePlayerStore.setState({ puzzle: puzzle as unknown as never } as never);

    for (const cell of [0, 1]) {
      usePlayerStore.getState().selectCell(cell);
      const res = usePlayerStore.getState().hintCheckSelectedCell();
      expect(res!.title + res!.body).not.toMatch(/\d/);
    }
  });

  it('refuses (and charges nothing) without a filled, non-given selected cell — or while paused', () => {
    const puzzle = makeGrid(0);
    puzzle[3] = 1;
    const givens = Array.from({ length: 81 }, () => false);
    givens[3] = true;
    usePlayerStore.setState({ puzzle: puzzle as unknown as never, givensMask: givens } as never);

    // No selection.
    expect(usePlayerStore.getState().hintCheckSelectedCell()).toBeNull();
    // Empty cell.
    usePlayerStore.getState().selectCell(0);
    expect(usePlayerStore.getState().hintCheckSelectedCell()).toBeNull();
    // A given.
    usePlayerStore.getState().selectCell(3);
    expect(usePlayerStore.getState().hintCheckSelectedCell()).toBeNull();

    expect(usePlayerStore.getState().hintsUsedCount).toBe(0);
    expect(usePlayerStore.getState().hintBreakdown.check_selected_cell).toBeUndefined();

    // Paused runs accept no hint actions (frozen-timer rule).
    const puzzle2 = makeGrid(0);
    puzzle2[0] = 2;
    usePlayerStore.setState({ puzzle: puzzle2 as unknown as never, givensMask: Array.from({ length: 81 }, () => false), selectedIndex: 0 } as never);
    usePlayerStore.getState().pauseRun();
    expect(usePlayerStore.getState().hintCheckSelectedCell()).toBeNull();
    expect(usePlayerStore.getState().hintsUsedCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// check_whole_board
// ---------------------------------------------------------------------------

describe('hintCheckWholeBoard', () => {
  it('counts wrong entries, charges check_whole_board once, and names no square', () => {
    const puzzle = makeGrid(0);
    puzzle[0] = 1; // correct (solution is all 1s)
    puzzle[1] = 2; // wrong
    puzzle[2] = 3; // wrong
    usePlayerStore.setState({ puzzle: puzzle as unknown as never } as never);

    const res = usePlayerStore.getState().hintCheckWholeBoard();
    if (!res || res.kind !== 'counted') throw new Error('expected counted');
    expect(res.incorrectCount).toBe(2);
    expect(res.title + res.body).not.toMatch(/\d/);

    expect(usePlayerStore.getState().hintBreakdown.check_whole_board).toBe(1);
    expect(Object.keys(usePlayerStore.getState().hintBreakdown)).toEqual(['check_whole_board']);
    expect(usePlayerStore.getState().hintsUsedCount).toBe(1);
    expect(usePlayerStore.getState().moves.filter((m) => m.kind === 'hint' && m.hintType === 'check_whole_board')).toHaveLength(1);
    expect(trackEvent).toHaveBeenCalledWith({ name: 'hint_used', props: { type: 'check_whole_board' } });
  });

  it('still charges when every entry is correct: "all clear" is the information being sold', () => {
    const puzzle = makeGrid(0);
    puzzle[0] = 1;
    puzzle[1] = 1;
    usePlayerStore.setState({ puzzle: puzzle as unknown as never } as never);

    const res = usePlayerStore.getState().hintCheckWholeBoard();
    if (!res || res.kind !== 'counted') throw new Error('expected counted');
    expect(res.incorrectCount).toBe(0);
    // Deliberate pricing decision (documented in checkHints.ts): the engine prices this hint flat
    // per use with no conditional on the answer, so a clean bill of health costs the same.
    expect(usePlayerStore.getState().hintBreakdown.check_whole_board).toBe(1);
  });

  it('with no entries there is nothing to check: honest message, nothing charged, no move logged', () => {
    const res = usePlayerStore.getState().hintCheckWholeBoard();
    expect(res!.kind).toBe('nothing_to_check');
    expect(usePlayerStore.getState().hintsUsedCount).toBe(0);
    expect(usePlayerStore.getState().hintBreakdown.check_whole_board).toBeUndefined();
    expect(usePlayerStore.getState().moves.some((m) => m.kind === 'hint')).toBe(false);
    expect(trackEvent).not.toHaveBeenCalledWith(expect.objectContaining({ name: 'hint_used' }));
  });

  it('returns null while paused', () => {
    usePlayerStore.getState().pauseRun();
    expect(usePlayerStore.getState().hintCheckWholeBoard()).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// highlight_next_move
// ---------------------------------------------------------------------------

describe('hintHighlightNextMove', () => {
  it('selects the next-move square, charges highlight_next_move once, and explains NOTHING', () => {
    const generated = generateRatedFreePlay('novice', { seedString: 'us3:store-highlight-hint:1' });
    usePlayerStore.setState({
      puzzle: generated.puzzle as unknown as never,
      solution: generated.solution as unknown as never,
      givensMask: generated.givensMask,
      selectedIndex: null,
    } as never);

    const res = usePlayerStore.getState().hintHighlightNextMove();
    if (!res || res.kind !== 'highlighted') throw new Error('expected highlighted');
    expect(usePlayerStore.getState().selectedIndex).toBe(res.cell);
    // The silence IS the product: no technique name, no body, no digits — just kind and cell.
    expect(Object.keys(res).sort()).toEqual(['cell', 'kind']);

    expect(usePlayerStore.getState().hintBreakdown.highlight_next_move).toBe(1);
    expect(Object.keys(usePlayerStore.getState().hintBreakdown)).toEqual(['highlight_next_move']);
    expect(usePlayerStore.getState().hintsUsedCount).toBe(1);
    expect(usePlayerStore.getState().moves.filter((m) => m.kind === 'hint' && m.hintType === 'highlight_next_move')).toHaveLength(1);
    expect(trackEvent).toHaveBeenCalledWith({ name: 'hint_used', props: { type: 'highlight_next_move' } });
  });

  it('works on Sudoku X too, charged identically (it used to decline)', () => {
    // This test used to pin the refusal: the technique solver could not see the diagonals, so it
    // would have pointed at the next-move square of a DIFFERENT puzzle. `rateX` reads all 29
    // houses, so the square is now the right one — and it must cost exactly what it costs on a
    // classic board, through the same breakdown key. Charging a variant differently for the same
    // hint would be a scoring bug.
    usePlayerStore.getState().newPuzzle('skilled', { variantId: 'sudoku-x' });

    const res = usePlayerStore.getState().hintHighlightNextMove();
    expect(res!.kind).toBe('highlighted');
    if (!res || res.kind !== 'highlighted') return;
    expect(usePlayerStore.getState().selectedIndex).toBe(res.cell);
    expect(Object.keys(res).sort()).toEqual(['cell', 'kind']);
    expect(usePlayerStore.getState().hintBreakdown.highlight_next_move).toBe(1);
    expect(usePlayerStore.getState().hintsUsedCount).toBe(1);
  });

  it('degrades honestly on a broken board: unavailable outcome, nothing charged', () => {
    // Two 1s in the same row: no solvable board exists from here.
    const puzzle = makeGrid(0);
    puzzle[0] = 1;
    puzzle[1] = 1;
    usePlayerStore.setState({ puzzle: puzzle as unknown as never } as never);

    const res = usePlayerStore.getState().hintHighlightNextMove();
    expect(res!.kind).toBe('unavailable');
    expect(usePlayerStore.getState().hintsUsedCount).toBe(0);
    expect(usePlayerStore.getState().hintBreakdown.highlight_next_move).toBeUndefined();
  });

  it('returns null while paused', () => {
    usePlayerStore.getState().pauseRun();
    expect(usePlayerStore.getState().hintHighlightNextMove()).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Wrong-entry flash
// ---------------------------------------------------------------------------

describe('wrong-entry flash state machine', () => {
  it('fires on a counted mistake, stamped for WRONG_ENTRY_FLASH_MS from the entry time', () => {
    jest.spyOn(Date, 'now').mockReturnValue(50_000);
    usePlayerStore.getState().selectCell(7);
    usePlayerStore.getState().inputDigit(2); // solution is all 1s -> mistake

    const flash = usePlayerStore.getState().wrongEntryFlash;
    expect(flash).toEqual({ cell: 7, untilMs: 50_000 + WRONG_ENTRY_FLASH_MS });
  });

  it('does not fire on a correct entry', () => {
    usePlayerStore.getState().selectCell(7);
    usePlayerStore.getState().inputDigit(1);
    expect(usePlayerStore.getState().wrongEntryFlash).toBeNull();
  });

  it('fires in Zen too: Zen counts mistakes (sound + conflict reds stay), so the flash stays consistent', () => {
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

    usePlayerStore.getState().selectCell(7);
    usePlayerStore.getState().inputDigit(2);
    expect(usePlayerStore.getState().wrongEntryFlash?.cell).toBe(7);
    expect(usePlayerStore.getState().runStatus).toBe('running');
  });

  it('clears only once its time is up, and a stale (earlier) expiry never clears a newer flash', () => {
    jest.spyOn(Date, 'now').mockReturnValue(50_000);
    usePlayerStore.getState().selectCell(7);
    usePlayerStore.getState().inputDigit(2);
    const first = usePlayerStore.getState().wrongEntryFlash!;

    // Too early: nothing happens.
    usePlayerStore.getState().clearWrongEntryFlash(first.untilMs - 1);
    expect(usePlayerStore.getState().wrongEntryFlash).toEqual(first);

    // A second mistake replaces the flash...
    (Date.now as jest.Mock).mockReturnValue(50_800);
    usePlayerStore.getState().selectCell(8);
    usePlayerStore.getState().inputDigit(3);
    const second = usePlayerStore.getState().wrongEntryFlash!;
    expect(second.cell).toBe(8);

    // ...and the FIRST flash's timer firing (with its own earlier expiry) must not clear it.
    usePlayerStore.getState().clearWrongEntryFlash(first.untilMs);
    expect(usePlayerStore.getState().wrongEntryFlash).toEqual(second);

    // At the second flash's own expiry it retires.
    usePlayerStore.getState().clearWrongEntryFlash(second.untilMs);
    expect(usePlayerStore.getState().wrongEntryFlash).toBeNull();
  });

  it('does NOT fire on restore-from-save, even though the save carries mistakes', () => {
    // Seed a live flash so the test proves hydrate CLEARS rather than merely "does not add".
    usePlayerStore.getState().selectCell(7);
    usePlayerStore.getState().inputDigit(2);
    expect(usePlayerStore.getState().wrongEntryFlash).not.toBeNull();

    const puzzle = makeGrid(0);
    const solution = makeGrid(1);
    usePlayerStore.getState().hydrateFromSave(
      serializeGrid(puzzle as never),
      serializeGrid(solution as never),
      Array.from({ length: 81 }, () => false),
      { mistakes: 4, runStatus: 'paused' },
    );

    expect(usePlayerStore.getState().wrongEntryFlash).toBeNull();
  });

  it('a new puzzle clears any lingering flash', () => {
    usePlayerStore.getState().selectCell(7);
    usePlayerStore.getState().inputDigit(2);
    expect(usePlayerStore.getState().wrongEntryFlash).not.toBeNull();

    usePlayerStore.getState().newPuzzle('skilled');
    expect(usePlayerStore.getState().wrongEntryFlash).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Telemetry: start_freeplay + abandon_puzzle
// ---------------------------------------------------------------------------

describe('telemetry emit sites', () => {
  it('newPuzzle emits start_freeplay with difficulty and variant', () => {
    usePlayerStore.getState().newPuzzle('advanced');

    expect(trackEvent).toHaveBeenCalledWith({
      name: 'start_freeplay',
      props: { difficulty: 'advanced', variant_id: 'classic', sub_variant_id: 'classic:9x9' },
    });
  });

  it('a Sudoku X free-play start names its variant honestly', () => {
    usePlayerStore.getState().newPuzzle('expert', { variantId: 'sudoku-x' });

    expect(trackEvent).toHaveBeenCalledWith({
      name: 'start_freeplay',
      props: { difficulty: 'expert', variant_id: 'sudoku-x', sub_variant_id: 'sudoku-x:double-diagonal' },
    });
  });

  it('abandoning a STARTED run emits abandon_puzzle; an untouched run does not', () => {
    // Untouched: newPuzzle over a board the player never acted on -> no abandon event.
    usePlayerStore.getState().newPuzzle('skilled');
    expect((trackEvent as jest.Mock).mock.calls.some(([e]) => e.name === 'abandon_puzzle')).toBe(false);

    // Started: one action counts the run as started; replacing it is an abandonment.
    // (Cell 0 is blanked in the mocked pack, so it is editable.)
    usePlayerStore.getState().selectCell(0);
    usePlayerStore.getState().inputDigit(1);
    usePlayerStore.getState().newPuzzle('skilled');

    expect(trackEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'abandon_puzzle',
        props: expect.objectContaining({
          mode: 'free',
          difficulty: 'skilled',
          variant_id: 'classic',
          mistakes_count: expect.any(Number),
          hints_used_count: expect.any(Number),
          play_time_ms: expect.any(Number),
        }),
      }),
    );
  });

  it('completing a run does not emit abandon_puzzle', () => {
    usePlayerStore.getState().selectCell(0);
    usePlayerStore.getState().inputDigit(1);
    usePlayerStore.getState().markCompleted({ clientSubmissionId: 'cid_x', completedAtMs: 1000, nowMs: 1000 });
    usePlayerStore.getState().newPuzzle('skilled');

    expect((trackEvent as jest.Mock).mock.calls.some(([e]) => e.name === 'abandon_puzzle')).toBe(false);
  });
});
