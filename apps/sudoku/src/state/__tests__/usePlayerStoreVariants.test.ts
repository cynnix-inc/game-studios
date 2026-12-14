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

// Free-play pack loading touches AsyncStorage (no window in the node test env), so the classic
// path is served a fixed, valid classic board. Sudoku X does NOT go through this service — it
// generates — so the variant path under test here is the real one.
jest.mock('../../services/freeplayPacks', () => ({
  freePlayPacksService: {
    getPuzzleSync: () => {
      const solution: number[] = [];
      for (let r = 0; r < 9; r++) {
        for (let c = 0; c < 9; c++) solution.push(((r * 3 + Math.floor(r / 3) + c) % 9) + 1);
      }
      const puzzle = solution.slice();
      for (let i = 0; i < 81; i += 3) puzzle[i] = 0;
      return { puzzle, solution, repeat: true };
    },
  },
}));

import { usePlayerStore } from '../usePlayerStore';
import { useSettingsStore } from '../useSettingsStore';
import { setAccountOwner } from '../../services/accountScope';
import { puzzleFingerprint } from '../../services/achievementsModel';
import * as killerPacks from '../../services/killerPacks';
import * as progression from '../../services/progression';
import {
  MAIN_DIAGONAL_CELLS,
  WINDOKU_BOX_CELLS,
  cageOfCell,
  cageSumsFromSolution,
  countWindokuSolutionsUpTo2,
  countXSolutionsUpTo2,
  generateRatedFreePlay,
  generateWindokuPuzzle,
  generateXPuzzle,
  givensForWindokuDifficulty,
  givensForXDifficulty,
  serializeGrid,
} from '@cynnix-studios/sudoku-core';

/** A valid classic solution whose main diagonal repeats a digit — i.e. NOT Sudoku X valid. */
function classicSolutionGrid(): number[] {
  const out: number[] = [];
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      out.push(((r * 3 + Math.floor(r / 3) + c) % 9) + 1);
    }
  }
  return out;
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
  } as never);
  useSettingsStore.setState({ settings: null } as never);
}

beforeEach(() => {
  resetStoreForTest();
});

test.each(['classic', 'killer'] as const)('%s replay requires a previous solve by this account', variantId => {
  const deal = killerPacks.getKillerPuzzle('novice');
  const pack = jest.spyOn(killerPacks, 'getKillerPuzzle').mockReturnValue({ ...deal, repeat: true });
  const solved = jest.spyOn(progression, 'hasSolvedFreePlay').mockReturnValue(false);
  const start = () => usePlayerStore.getState().newPuzzle('novice', { variantId });
  try {
    setAccountOwner('player-a');
    start();
    expect(usePlayerStore.getState().isReplay).toBe(false);
    const fingerprint = puzzleFingerprint(usePlayerStore.getState());
    solved.mockImplementation((owner, key) => owner === 'player-a' && key === fingerprint);
    start();
    expect(usePlayerStore.getState().isReplay).toBe(true);
    expect(usePlayerStore.getState().getSavePayload()).toMatchObject({ isReplay: true });
    setAccountOwner('player-b');
    start();
    expect(usePlayerStore.getState().isReplay).toBe(false);
    expect(solved).toHaveBeenLastCalledWith('player-b', fingerprint);
    // A background sync imports the first solve while the board is still open.
    solved.mockImplementation((owner, key) => owner === 'player-b' && key === fingerprint);
    usePlayerStore.getState().markCompleted({ clientSubmissionId: 'late-sync' });
    expect(usePlayerStore.getState().isReplay).toBe(true);
  } finally {
    pack.mockRestore();
    solved.mockRestore();
    setAccountOwner(null);
  }
});

describe.each(['even-odd', 'killer'] as const)('%s coaching and Show Next Move', (variantId) => {
  const solution = classicSolutionGrid().map((d) => [1, 5, 9, 2, 6, 7, 3, 4, 8][d - 1]!);
  const cages = cageSumsFromSolution(Array.from({ length: 27 }, (_, i) => [i * 3, i * 3 + 1, i * 3 + 2]), solution);

  function install(puzzle: number[]) {
    usePlayerStore.setState({
      variantId, puzzle, solution, givensMask: puzzle.map(Boolean),
      killerCages: variantId === 'killer' ? cages : null,
      killerCageOf: variantId === 'killer' ? cageOfCell(cages) : null,
    } as never);
  }

  it('charges once per request and selects the same forced square without changing the puzzle', () => {
    const puzzle = [...solution];
    puzzle[4] = 0;
    install(puzzle);
    expect(usePlayerStore.getState().hintExplainTechnique()).toMatchObject({ kind: 'step', focusCell: 4, digits: [] });
    expect(usePlayerStore.getState()).toMatchObject({
      selectedIndex: 4, hintsUsedCount: 1, revision: 1, hintBreakdown: { explain_technique: 1 },
    });
    expect(usePlayerStore.getState().hintHighlightNextMove()).toEqual({ kind: 'highlighted', cell: 4 });
    expect(usePlayerStore.getState()).toMatchObject({
      selectedIndex: 4, hintsUsedCount: 2, revision: 2,
      hintBreakdown: { explain_technique: 1, highlight_next_move: 1 },
    });
    expect(usePlayerStore.getState().moves).toHaveLength(2);
    expect(usePlayerStore.getState().puzzle[4]).toBe(0);
  });

  it.each(['board_broken', 'beyond_engine'])('keeps a %s refusal free for both hints', (reason) => {
    const puzzle = Array<number>(81).fill(0);
    if (reason === 'board_broken') puzzle[0] = 3;
    install(puzzle);
    const refusal = { kind: 'unavailable', reason };
    expect(usePlayerStore.getState().hintExplainTechnique()).toMatchObject(refusal);
    expect(usePlayerStore.getState().hintHighlightNextMove()).toMatchObject(refusal);
    expect(usePlayerStore.getState()).toMatchObject({
      selectedIndex: null, hintsUsedCount: 0, revision: 0, moves: [], statsStartedCounted: false,
    });
    expect(usePlayerStore.getState().hintBreakdown).toEqual({});
  });
});

describe('newPuzzle installs the requested variant', () => {
  it('starting Sudoku X deals a real diagonal puzzle at the variant clue count', () => {
    usePlayerStore.getState().newPuzzle('expert', { mode: 'free', variantId: 'sudoku-x', subVariantId: 'classic:9x9' });
    const s = usePlayerStore.getState();

    expect(s.variantId).toBe('sudoku-x');
    // The nav layer passes a classic sub-variant for every variant; the store normalises it so the
    // stats bucket names the rule actually being played.
    expect(s.subVariantId).toBe('sudoku-x:double-diagonal');
    expect(s.difficulty).toBe('expert');
    expect(s.runStatus).toBe('running');

    const givens = (s.puzzle as unknown as number[]).filter((v) => v !== 0).length;
    expect(givens).toBe(givensForXDifficulty('expert'));
    expect(countXSolutionsUpTo2(s.puzzle as unknown as number[])).toBe(1);
    expect(s.givensMask).toEqual((s.puzzle as unknown as number[]).map((v) => v !== 0));
  });

  it('classic is unchanged: same ids as before variants existed', () => {
    usePlayerStore.getState().newPuzzle('skilled', { mode: 'free', variantId: 'classic', subVariantId: 'classic:9x9' });
    const s = usePlayerStore.getState();

    expect(s.variantId).toBe('classic');
    expect(s.subVariantId).toBe('classic:9x9');
    expect(s.puzzle).toHaveLength(81);
    expect(s.givensMask).toEqual((s.puzzle as unknown as number[]).map((v) => v !== 0));
  });

  it('an unknown variant falls back to classic rather than an unenforced board', () => {
    usePlayerStore.getState().newPuzzle('skilled', { mode: 'free', variantId: 'jigsaw' });
    expect(usePlayerStore.getState().variantId).toBe('classic');
  });

  it('"New Puzzle" inside a run stays on the variant being played', () => {
    usePlayerStore.getState().newPuzzle('skilled', { mode: 'free', variantId: 'sudoku-x' });
    // No meta at all — this is what the in-game New Puzzle / Try Again buttons used to do, and it
    // used to drop the player back onto a classic board without saying so.
    usePlayerStore.getState().newPuzzle('skilled');

    const s = usePlayerStore.getState();
    expect(s.variantId).toBe('sudoku-x');
    expect(s.subVariantId).toBe('sudoku-x:double-diagonal');
    expect(countXSolutionsUpTo2(s.puzzle as unknown as number[])).toBe(1);
  });

  it('a classic run with no meta still starts classic', () => {
    usePlayerStore.getState().newPuzzle('skilled');
    expect(usePlayerStore.getState().variantId).toBe('classic');
  });

  it('variant runs are free play, never daily', () => {
    usePlayerStore.getState().newPuzzle('skilled', { variantId: 'sudoku-x' });
    const s = usePlayerStore.getState();
    // The ranked daily leaderboard is classic-only; a variant run must not be able to enter it.
    expect(s.mode).toBe('free');
    expect(s.dailyDateKey).toBeNull();
  });
});

describe('win detection goes through the variant rules', () => {
  /** Seeds a board that is one cell short of the given solution. */
  function seedNearlyComplete(variantId: string, solution: number[]) {
    const puzzle = solution.slice();
    puzzle[40] = 0;
    usePlayerStore.setState({
      variantId,
      puzzle: puzzle as unknown as never,
      solution: solution as unknown as never,
      givensMask: Array.from({ length: 81 }, () => false),
      selectedIndex: 40,
      runStatus: 'running',
      completedAtMs: null,
    } as never);
  }

  it('sudoku-x: a full board that breaks a diagonal does NOT win', () => {
    const solution = classicSolutionGrid();
    seedNearlyComplete('sudoku-x', solution);

    usePlayerStore.getState().inputDigit(solution[40] as never);

    const s = usePlayerStore.getState();
    // The board is now completely filled and matches the stored solution exactly...
    expect((s.puzzle as unknown as number[]).every((v, i) => v === solution[i])).toBe(true);
    // ...but that solution repeats a digit on the main diagonal, so under Sudoku X rules it is not
    // solved. The old classic-shaped check would have declared a win here.
    expect(s.runStatus).toBe('running');
    expect(s.completedAtMs).toBeNull();
  });

  it('classic: the very same board still wins, so classic behaviour is untouched', () => {
    const solution = classicSolutionGrid();
    seedNearlyComplete('classic', solution);

    usePlayerStore.getState().inputDigit(solution[40] as never);

    expect(usePlayerStore.getState().runStatus).toBe('completed');
  });

  it('sudoku-x: a genuinely diagonal-valid board wins', () => {
    usePlayerStore.getState().newPuzzle('novice', { variantId: 'sudoku-x' });
    const { solution, givensMask } = usePlayerStore.getState();
    const solutionArr = solution as unknown as number[];

    // Fill every non-given cell with the solution digit.
    const openCells = Array.from({ length: 81 }, (_, i) => i).filter((i) => !givensMask[i]);
    for (const cell of openCells) {
      usePlayerStore.getState().selectCell(cell);
      usePlayerStore.getState().inputDigit(solutionArr[cell] as never);
    }

    const s = usePlayerStore.getState();
    expect(s.runStatus).toBe('completed');
    expect(s.mistakes).toBe(0);
  });

  it('sudoku-x: revealing the last cell also settles the win through the variant rules', () => {
    const solution = classicSolutionGrid();
    seedNearlyComplete('sudoku-x', solution);

    usePlayerStore.getState().hintRevealCellValue();

    const s = usePlayerStore.getState();
    expect((s.puzzle as unknown as number[])[40]).toBe(solution[40]);
    // Diagonal-invalid, so still no win even though the hint filled the board.
    expect(s.runStatus).toBe('running');
  });
});

describe('hints respect the variant', () => {
  it('Assist never offers a digit the diagonals forbid', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    grid[0] = 7; // shares only the main diagonal with cell 80
    usePlayerStore.setState({
      variantId: 'sudoku-x',
      puzzle: grid as unknown as never,
      solution: grid as unknown as never,
      givensMask: Array.from({ length: 81 }, () => false),
      selectedIndex: 80,
      runStatus: 'running',
    } as never);

    const candidates = usePlayerStore.getState().hintShowCandidates();
    expect(candidates).not.toBeNull();
    expect(candidates!.has(7)).toBe(false);
  });

  it('Assist on a classic board is unchanged and still offers that digit', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    grid[0] = 7;
    usePlayerStore.setState({
      variantId: 'classic',
      puzzle: grid as unknown as never,
      solution: grid as unknown as never,
      givensMask: Array.from({ length: 81 }, () => false),
      selectedIndex: 80,
      runStatus: 'running',
    } as never);

    const candidates = usePlayerStore.getState().hintShowCandidates();
    expect(candidates!.has(7)).toBe(true);
  });

});

/**
 * The Logic hint on Sudoku X.
 *
 * It used to be refused outright: the technique solver read rows, columns and boxes only, so any
 * step it produced on an X board was a step for a different puzzle. The engine's `rateX` rates over
 * all 29 houses, so the refusal is gone — and the thing that most needs holding down now is that
 * removing it did not quietly change the PRICE. Logic is priced far below Direct and both compete
 * on the same scoring table; a variant that charged differently for the same lesson would be a
 * scoring bug, not a feature.
 *
 * Boards are seeded from fixed generator seeds rather than `newPuzzle`, so these are the same two
 * boards on every machine and every run.
 */
describe('the Logic hint works on Sudoku X, and costs exactly what it costs on classic', () => {
  /** Installs a board as a live run, leaving hint counters at zero. */
  function seedRun(args: { variantId: string; puzzle: readonly number[]; solution: readonly number[] }) {
    usePlayerStore.setState({
      variantId: args.variantId,
      puzzle: [...args.puzzle] as unknown as never,
      solution: [...args.solution] as unknown as never,
      givensMask: args.puzzle.map((v) => v !== 0),
      selectedIndex: null,
      runStatus: 'running',
      hintsUsedCount: 0,
      hintBreakdown: {},
      moves: [],
      revision: 0,
    } as never);
  }

  function seedSudokuX(seed: string, tier: 'novice' | 'expert' = 'expert') {
    const g = generateXPuzzle(tier, { seed });
    seedRun({ variantId: 'sudoku-x', puzzle: g.puzzle, solution: g.solution });
    return g;
  }

  function seedClassic(seed: string) {
    const g = generateRatedFreePlay('skilled', { seedString: seed });
    seedRun({ variantId: 'classic', puzzle: g.puzzle, solution: g.solution });
    return g;
  }

  it('teaches a real step on a Sudoku X board instead of refusing', () => {
    seedSudokuX('us3:x-logic-hint:expert:5');

    const outcome = usePlayerStore.getState().hintExplainTechnique();

    expect(outcome).not.toBeNull();
    expect(outcome!.kind).toBe('step');
    if (outcome!.kind !== 'step') return;
    expect(outcome!.title.length).toBeGreaterThan(0);
    // The step is selected on the board, which is what the overlay's footer promises.
    expect(usePlayerStore.getState().selectedIndex).toBe(outcome!.focusCell);
  });

  it('charges an X lesson through the same key, at the same count, as a classic one', () => {
    seedSudokuX('us3:x-logic-hint:expert:5');
    expect(usePlayerStore.getState().hintExplainTechnique()!.kind).toBe('step');
    const x = usePlayerStore.getState();
    const xBreakdown = { ...x.hintBreakdown };
    const xHints = x.hintsUsedCount;
    const xMoves = x.moves.map((m) => ({ kind: m.kind, hintType: (m as { hintType?: string }).hintType }));
    const xRevision = x.revision;

    resetStoreForTest();
    seedClassic('us3:logic-hint-test:1');
    expect(usePlayerStore.getState().hintExplainTechnique()!.kind).toBe('step');
    const c = usePlayerStore.getState();

    // Byte-for-byte the same charge: same breakdown key, same count, same move-log entry, same
    // revision bump. This is the assertion that a Sudoku X lesson is not quietly cheaper or dearer.
    expect(xBreakdown).toEqual({ explain_technique: 1 });
    expect(xBreakdown).toEqual(c.hintBreakdown);
    expect(xHints).toBe(c.hintsUsedCount);
    expect(xMoves).toEqual(c.moves.map((m) => ({ kind: m.kind, hintType: (m as { hintType?: string }).hintType })));
    expect(xRevision).toBe(c.revision);
  });

  it('Show Next Move points at the diagonal-aware step on an X board, charged once', () => {
    seedSudokuX('us3:x-logic-hint:expert:5');

    const res = usePlayerStore.getState().hintHighlightNextMove();

    expect(res).not.toBeNull();
    expect(res!.kind).toBe('highlighted');
    if (res!.kind !== 'highlighted') return;
    expect(usePlayerStore.getState().selectedIndex).toBe(res!.cell);
    // Priced as its own hint, and it says nothing else — no technique name anywhere in the result.
    expect(usePlayerStore.getState().hintBreakdown).toEqual({ highlight_next_move: 1 });
    expect(Object.keys(res!)).toEqual(['kind', 'cell']);
  });

  it('a diagonal clash breaks the board honestly, and that costs nothing', () => {
    // The X-specific breakage: two equal digits sharing no row, column or box — only a diagonal.
    // Classic rules see nothing wrong with it, so this is exactly the case a classic-only solver
    // would have answered confidently and wrongly.
    const g = seedSudokuX('us3:x-logic-hint:novice:4', 'novice');
    const board = [...g.puzzle] as unknown as number[];
    const filled = MAIN_DIAGONAL_CELLS.find((c) => board[c] !== 0) as number;
    const empty = MAIN_DIAGONAL_CELLS.find((c) => board[c] === 0) as number;
    board[empty] = board[filled] as number;
    usePlayerStore.setState({ puzzle: board as unknown as never } as never);

    const outcome = usePlayerStore.getState().hintExplainTechnique();

    expect(outcome!.kind).toBe('unavailable');
    if (outcome!.kind !== 'unavailable') return;
    expect(outcome!.reason).toBe('board_broken');
    // Nothing taught, nothing charged — the rule every "no step" outcome follows.
    expect(usePlayerStore.getState().hintsUsedCount).toBe(0);
    expect(usePlayerStore.getState().hintBreakdown).toEqual({});
    expect(usePlayerStore.getState().moves).toEqual([]);
  });

  it('a finished X board says so and charges nothing', () => {
    const g = generateXPuzzle('novice', { seed: 'us3:x-logic-hint:novice:4' });
    seedRun({ variantId: 'sudoku-x', puzzle: g.solution, solution: g.solution });

    const outcome = usePlayerStore.getState().hintExplainTechnique();

    expect(outcome!.kind).toBe('unavailable');
    if (outcome!.kind !== 'unavailable') return;
    expect(outcome!.reason).toBe('already_solved');
    expect(usePlayerStore.getState().hintsUsedCount).toBe(0);
    expect(usePlayerStore.getState().hintBreakdown).toEqual({});
  });
});

/**
 * The two check hints compare the board to the STORED SOLUTION and nothing else, so they are
 * variant-agnostic by construction. That is worth a test rather than a comment: it is the reason
 * they needed no change when Sudoku X arrived, and a future refactor that started consulting the
 * rule set would break here rather than in the field.
 */
describe('the check hints read the solution, so Sudoku X needs no special case', () => {
  function seedXRun(seed: string) {
    const g = generateXPuzzle('novice', { seed });
    usePlayerStore.setState({
      variantId: 'sudoku-x',
      puzzle: [...g.puzzle] as unknown as never,
      solution: [...g.solution] as unknown as never,
      givensMask: g.puzzle.map((v) => v !== 0),
      runStatus: 'running',
      hintsUsedCount: 0,
      hintBreakdown: {},
      moves: [],
      revision: 0,
    } as never);
    return g;
  }

  it('Check Square judges a right and a wrong entry on an X board, and charges either way', () => {
    const g = seedXRun('us3:x-logic-hint:novice:4');
    const open = g.puzzle.findIndex((v) => v === 0);

    // A correct entry.
    usePlayerStore.getState().selectCell(open);
    usePlayerStore.getState().inputDigit(g.solution[open] as never);
    const right = usePlayerStore.getState().hintCheckSelectedCell();
    expect(right!.correct).toBe(true);

    // A wrong one, in the same square.
    const wrong = ((g.solution[open] as number) % 9) + 1;
    usePlayerStore.setState({
      puzzle: usePlayerStore
        .getState()
        .puzzle.map((v, i) => (i === open ? wrong : v)) as unknown as never,
    } as never);
    const bad = usePlayerStore.getState().hintCheckSelectedCell();
    expect(bad!.correct).toBe(false);

    // Charged flat per use, whichever way the answer went, and it never states a value.
    expect(usePlayerStore.getState().hintBreakdown.check_selected_cell).toBe(2);
    expect(right!.body).not.toMatch(/[0-9]/);
    expect(bad!.body).not.toMatch(/[0-9]/);
  });

  it('Check Board counts wrong entries on an X board and charges once', () => {
    const g = seedXRun('us3:x-logic-hint:novice:4');
    const open = g.puzzle.map((v, i) => (v === 0 ? i : -1)).filter((i) => i >= 0);

    // Nothing entered yet: nothing to check, nothing charged.
    const empty = usePlayerStore.getState().hintCheckWholeBoard();
    expect(empty!.kind).toBe('nothing_to_check');
    expect(usePlayerStore.getState().hintBreakdown).toEqual({});

    // Two entries, one of them wrong.
    const a = open[0] as number;
    const b = open[1] as number;
    usePlayerStore.setState({
      puzzle: usePlayerStore.getState().puzzle.map((v, i) => {
        if (i === a) return g.solution[a] as number;
        if (i === b) return ((g.solution[b] as number) % 9) + 1;
        return v;
      }) as unknown as never,
    } as never);

    const counted = usePlayerStore.getState().hintCheckWholeBoard();
    expect(counted!.kind).toBe('counted');
    if (counted!.kind !== 'counted') return;
    expect(counted!.incorrectCount).toBe(1);
    // Counts are spelled out, so the copy still names no square and no value.
    expect(counted!.body).not.toMatch(/[0-9]/);
    expect(usePlayerStore.getState().hintBreakdown).toEqual({ check_whole_board: 1 });
  });
});

describe('saves round-trip the variant', () => {
  it('a Sudoku X save records the variant and restores as Sudoku X', () => {
    usePlayerStore.getState().newPuzzle('advanced', { variantId: 'sudoku-x' });
    const payload = usePlayerStore.getState().getSavePayload();

    expect(payload).not.toBeNull();
    expect(payload!.mode).toBe('free');
    expect(payload!.variantId).toBe('sudoku-x');
    expect(payload!.subVariantId).toBe('sudoku-x:double-diagonal');

    const saved = payload as Extract<NonNullable<typeof payload>, { mode: 'free' }>;
    const savedPuzzle = saved.serializedPuzzle;

    // Wipe to a classic run, then restore the save.
    resetStoreForTest();
    expect(usePlayerStore.getState().variantId).toBe('classic');

    usePlayerStore
      .getState()
      .hydrateFromSave(saved.serializedPuzzle, saved.serializedSolution, saved.givensMask, {
        variantId: saved.variantId,
        subVariantId: saved.subVariantId,
        difficulty: saved.difficulty,
        runStatus: 'paused',
      });

    const s = usePlayerStore.getState();
    expect(s.variantId).toBe('sudoku-x');
    expect(s.subVariantId).toBe('sudoku-x:double-diagonal');
    expect(s.difficulty).toBe('advanced');
    expect(serializeGrid(s.puzzle)).toBe(savedPuzzle);
  });

  it('a save written by an older build (no variant recorded) restores as classic', () => {
    const grid = classicSolutionGrid();
    const blanked = grid.slice();
    blanked[0] = 0;

    usePlayerStore
      .getState()
      .hydrateFromSave(serializeGrid(blanked as never), serializeGrid(grid as never), Array.from({ length: 81 }, () => false), {
        // Deliberately no variantId / subVariantId, exactly as a legacy save would be.
        runStatus: 'paused',
      });

    const s = usePlayerStore.getState();
    expect(s.variantId).toBe('classic');
    expect(s.subVariantId).toBe('classic:9x9');
    expect(s.runStatus).toBe('paused');
  });

  it('a save naming a variant this build cannot enforce restores as classic', () => {
    const grid = classicSolutionGrid();

    usePlayerStore
      .getState()
      .hydrateFromSave(serializeGrid(grid as never), serializeGrid(grid as never), Array.from({ length: 81 }, () => false), {
        variantId: 'jigsaw',
        subVariantId: 'killer:9x9',
        runStatus: 'paused',
      });

    // Restoring it as "killer" would mean drawing no cages and enforcing no cage sums while telling
    // the player they are playing Killer.
    expect(usePlayerStore.getState().variantId).toBe('classic');
  });

  it('a classic save still round-trips exactly as before', () => {
    usePlayerStore.getState().newPuzzle('skilled', { variantId: 'classic' });
    const payload = usePlayerStore.getState().getSavePayload();
    const saved = payload as Extract<NonNullable<typeof payload>, { mode: 'free' }>;

    expect(saved.variantId).toBe('classic');
    expect(saved.subVariantId).toBe('classic:9x9');

    usePlayerStore.getState().hydrateFromSave(saved.serializedPuzzle, saved.serializedSolution, saved.givensMask, {
      variantId: saved.variantId,
      subVariantId: saved.subVariantId,
      difficulty: saved.difficulty,
    });

    const s = usePlayerStore.getState();
    expect(s.variantId).toBe('classic');
    expect(s.subVariantId).toBe('classic:9x9');
    expect(serializeGrid(s.puzzle)).toBe(saved.serializedPuzzle);
  });
});

// ---------------------------------------------------------------------------
// Windoku: the same guarantees Sudoku X earned, proven on the third variant.
// ---------------------------------------------------------------------------

describe('newPuzzle installs Windoku', () => {
  it('starting Windoku deals a real window puzzle at the variant clue count', () => {
    usePlayerStore.getState().newPuzzle('expert', { mode: 'free', variantId: 'windoku', subVariantId: 'classic:9x9' });
    const s = usePlayerStore.getState();

    expect(s.variantId).toBe('windoku');
    // The nav layer passes a classic sub-variant for every variant; the store normalises it so the
    // stats bucket names the rule actually being played.
    expect(s.subVariantId).toBe('windoku:four-windows');
    expect(s.difficulty).toBe('expert');
    expect(s.runStatus).toBe('running');

    const givens = (s.puzzle as unknown as number[]).filter((v) => v !== 0).length;
    expect(givens).toBe(givensForWindokuDifficulty('expert'));
    expect(countWindokuSolutionsUpTo2(s.puzzle as unknown as number[])).toBe(1);
    expect(s.givensMask).toEqual((s.puzzle as unknown as number[]).map((v) => v !== 0));
  });

  it('"New Puzzle" inside a run stays on Windoku', () => {
    usePlayerStore.getState().newPuzzle('skilled', { mode: 'free', variantId: 'windoku' });
    // No meta at all — the in-game New Puzzle / Try Again buttons.
    usePlayerStore.getState().newPuzzle('skilled');

    const s = usePlayerStore.getState();
    expect(s.variantId).toBe('windoku');
    expect(s.subVariantId).toBe('windoku:four-windows');
    expect(countWindokuSolutionsUpTo2(s.puzzle as unknown as number[])).toBe(1);
  });

  it('windoku runs are free play, never daily', () => {
    usePlayerStore.getState().newPuzzle('skilled', { variantId: 'windoku' });
    const s = usePlayerStore.getState();
    // The ranked daily leaderboard is classic-only; a variant run must not be able to enter it.
    // (GameScreen's guard is `variant !== 'classic'`, which windoku satisfies by not being classic.)
    expect(s.mode).toBe('free');
    expect(s.dailyDateKey).toBeNull();
    expect(s.variantId).not.toBe('classic');
  });
});

describe('Windoku win detection goes through the variant rules', () => {
  function seedNearlyComplete(variantId: string, solution: number[]) {
    const puzzle = solution.slice();
    puzzle[40] = 0;
    usePlayerStore.setState({
      variantId,
      puzzle: puzzle as unknown as never,
      solution: solution as unknown as never,
      givensMask: Array.from({ length: 81 }, () => false),
      selectedIndex: 40,
      runStatus: 'running',
      completedAtMs: null,
    } as never);
  }

  it('a full board that breaks a shaded window does NOT win', () => {
    // classicSolutionGrid repeats a digit inside window 0 (checked in variantRules.test.ts), so it
    // is exactly the board that would falsely win if win detection ignored the windows.
    const solution = classicSolutionGrid();
    seedNearlyComplete('windoku', solution);

    usePlayerStore.getState().inputDigit(solution[40] as never);

    const s = usePlayerStore.getState();
    expect((s.puzzle as unknown as number[]).every((v, i) => v === solution[i])).toBe(true);
    expect(s.runStatus).toBe('running');
    expect(s.completedAtMs).toBeNull();
  });

  it('a genuinely window-valid board wins', () => {
    usePlayerStore.getState().newPuzzle('novice', { variantId: 'windoku' });
    const { solution, givensMask } = usePlayerStore.getState();
    const solutionArr = solution as unknown as number[];

    const openCells = Array.from({ length: 81 }, (_, i) => i).filter((i) => !givensMask[i]);
    for (const cell of openCells) {
      usePlayerStore.getState().selectCell(cell);
      usePlayerStore.getState().inputDigit(solutionArr[cell] as never);
    }

    const s = usePlayerStore.getState();
    expect(s.runStatus).toBe('completed');
    expect(s.mistakes).toBe(0);
  });

  it('revealing the last cell also settles the win through the variant rules', () => {
    const solution = classicSolutionGrid();
    seedNearlyComplete('windoku', solution);

    usePlayerStore.getState().hintRevealCellValue();

    const s = usePlayerStore.getState();
    expect((s.puzzle as unknown as number[])[40]).toBe(solution[40]);
    // Window-invalid, so still no win even though the hint filled the board.
    expect(s.runStatus).toBe('running');
  });
});

describe('hints respect Windoku', () => {
  it('Assist never offers a digit the shaded windows forbid', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    // Cells 12 and 28 share ONLY window 0: different rows, columns and 3x3 boxes.
    grid[12] = 7;
    usePlayerStore.setState({
      variantId: 'windoku',
      puzzle: grid as unknown as never,
      solution: grid as unknown as never,
      givensMask: Array.from({ length: 81 }, () => false),
      selectedIndex: 28,
      runStatus: 'running',
    } as never);

    const candidates = usePlayerStore.getState().hintShowCandidates();
    expect(candidates).not.toBeNull();
    expect(candidates!.has(7)).toBe(false);
  });

  it('Assist on a classic board still offers that digit, so classic is unchanged', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    grid[12] = 7;
    usePlayerStore.setState({
      variantId: 'classic',
      puzzle: grid as unknown as never,
      solution: grid as unknown as never,
      givensMask: Array.from({ length: 81 }, () => false),
      selectedIndex: 28,
      runStatus: 'running',
    } as never);

    const candidates = usePlayerStore.getState().hintShowCandidates();
    expect(candidates!.has(7)).toBe(true);
  });
});

describe('the Logic hint works on Windoku, and costs exactly what it costs on classic', () => {
  function seedRun(args: { variantId: string; puzzle: readonly number[]; solution: readonly number[] }) {
    usePlayerStore.setState({
      variantId: args.variantId,
      puzzle: [...args.puzzle] as unknown as never,
      solution: [...args.solution] as unknown as never,
      givensMask: args.puzzle.map((v) => v !== 0),
      selectedIndex: null,
      runStatus: 'running',
      hintsUsedCount: 0,
      hintBreakdown: {},
      moves: [],
      revision: 0,
    } as never);
  }

  it('teaches a real step on a Windoku board and charges the same key at the same count', () => {
    const g = generateWindokuPuzzle('expert', { seed: 'us3:w-logic-hint:expert:0' });
    seedRun({ variantId: 'windoku', puzzle: g.puzzle, solution: g.solution });

    const outcome = usePlayerStore.getState().hintExplainTechnique();
    expect(outcome).not.toBeNull();
    expect(outcome!.kind).toBe('step');
    if (outcome!.kind !== 'step') return;
    expect(usePlayerStore.getState().selectedIndex).toBe(outcome!.focusCell);

    const w = usePlayerStore.getState();
    const wBreakdown = { ...w.hintBreakdown };
    const wHints = w.hintsUsedCount;
    const wMoves = w.moves.map((m) => ({ kind: m.kind, hintType: (m as { hintType?: string }).hintType }));
    const wRevision = w.revision;

    resetStoreForTest();
    const c = generateRatedFreePlay('skilled', { seedString: 'us3:logic-hint-test:1' });
    seedRun({ variantId: 'classic', puzzle: c.puzzle, solution: c.solution });
    expect(usePlayerStore.getState().hintExplainTechnique()!.kind).toBe('step');
    const cs = usePlayerStore.getState();

    // Byte-for-byte the same charge: a Windoku lesson is not quietly cheaper or dearer.
    expect(wBreakdown).toEqual({ explain_technique: 1 });
    expect(wBreakdown).toEqual(cs.hintBreakdown);
    expect(wHints).toBe(cs.hintsUsedCount);
    expect(wMoves).toEqual(cs.moves.map((m) => ({ kind: m.kind, hintType: (m as { hintType?: string }).hintType })));
    expect(wRevision).toBe(cs.revision);
  });

  it('Show Next Move points at the window-aware step on a Windoku board, charged once', () => {
    const g = generateWindokuPuzzle('expert', { seed: 'us3:w-logic-hint:expert:0' });
    seedRun({ variantId: 'windoku', puzzle: g.puzzle, solution: g.solution });

    const res = usePlayerStore.getState().hintHighlightNextMove();

    expect(res).not.toBeNull();
    expect(res!.kind).toBe('highlighted');
    if (res!.kind !== 'highlighted') return;
    expect(usePlayerStore.getState().selectedIndex).toBe(res!.cell);
    expect(usePlayerStore.getState().hintBreakdown).toEqual({ highlight_next_move: 1 });
    expect(Object.keys(res!)).toEqual(['kind', 'cell']);
  });

  it('a window clash breaks the board honestly, and that costs nothing', () => {
    // The Windoku-specific breakage: two equal digits sharing no row, column or box — only a
    // shaded window. Classic rules see nothing wrong with it.
    const g = generateWindokuPuzzle('novice', { seed: 'us3:w-logic-hint:novice:1' });
    seedRun({ variantId: 'windoku', puzzle: g.puzzle, solution: g.solution });
    const board = [...g.puzzle];

    let planted = false;
    outer: for (const window of WINDOKU_BOX_CELLS) {
      for (const filled of window) {
        if (board[filled] === 0) continue;
        for (const empty of window) {
          if (board[empty] !== 0) continue;
          const sameRow = Math.floor(filled / 9) === Math.floor(empty / 9);
          const sameCol = filled % 9 === empty % 9;
          const sameBox =
            Math.floor(filled / 27) === Math.floor(empty / 27) &&
            Math.floor((filled % 9) / 3) === Math.floor((empty % 9) / 3);
          if (sameRow || sameCol || sameBox) continue;
          board[empty] = board[filled]!;
          planted = true;
          break outer;
        }
      }
    }
    expect(planted).toBe(true);
    usePlayerStore.setState({ puzzle: board as unknown as never } as never);

    const outcome = usePlayerStore.getState().hintExplainTechnique();

    expect(outcome!.kind).toBe('unavailable');
    if (outcome!.kind !== 'unavailable') return;
    expect(outcome!.reason).toBe('board_broken');
    expect(usePlayerStore.getState().hintsUsedCount).toBe(0);
    expect(usePlayerStore.getState().hintBreakdown).toEqual({});
    expect(usePlayerStore.getState().moves).toEqual([]);
  });

  it('the check hints judge a Windoku board against the solution, unchanged', () => {
    const g = generateWindokuPuzzle('novice', { seed: 'us3:w-logic-hint:novice:0' });
    seedRun({ variantId: 'windoku', puzzle: g.puzzle, solution: g.solution });
    const open = g.puzzle.findIndex((v) => v === 0);

    usePlayerStore.getState().selectCell(open);
    usePlayerStore.getState().inputDigit(g.solution[open] as never);
    const right = usePlayerStore.getState().hintCheckSelectedCell();
    expect(right!.correct).toBe(true);
    expect(right!.body).not.toMatch(/[0-9]/);
    expect(usePlayerStore.getState().hintBreakdown.check_selected_cell).toBe(1);
  });
});

describe('saves round-trip Windoku', () => {
  it('a Windoku save records the variant and restores as Windoku', () => {
    usePlayerStore.getState().newPuzzle('advanced', { variantId: 'windoku' });
    const payload = usePlayerStore.getState().getSavePayload();

    expect(payload).not.toBeNull();
    expect(payload!.mode).toBe('free');
    expect(payload!.variantId).toBe('windoku');
    expect(payload!.subVariantId).toBe('windoku:four-windows');

    const saved = payload as Extract<NonNullable<typeof payload>, { mode: 'free' }>;
    const savedPuzzle = saved.serializedPuzzle;

    // Wipe to a classic run, then restore the save.
    resetStoreForTest();
    expect(usePlayerStore.getState().variantId).toBe('classic');

    usePlayerStore
      .getState()
      .hydrateFromSave(saved.serializedPuzzle, saved.serializedSolution, saved.givensMask, {
        variantId: saved.variantId,
        subVariantId: saved.subVariantId,
        difficulty: saved.difficulty,
        runStatus: 'paused',
      });

    const s = usePlayerStore.getState();
    expect(s.variantId).toBe('windoku');
    expect(s.subVariantId).toBe('windoku:four-windows');
    expect(s.difficulty).toBe('advanced');
    expect(serializeGrid(s.puzzle)).toBe(savedPuzzle);
  });
});
