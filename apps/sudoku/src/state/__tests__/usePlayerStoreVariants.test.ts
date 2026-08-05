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
      return { puzzle, solution };
    },
  },
}));

import { usePlayerStore } from '../usePlayerStore';
import { useSettingsStore } from '../useSettingsStore';
import { countXSolutionsUpTo2, givensForXDifficulty, serializeGrid } from '@cynnix-studios/sudoku-core';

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
    usePlayerStore.getState().newPuzzle('skilled', { mode: 'free', variantId: 'killer' });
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

  it('Logic declines on Sudoku X and charges nothing for it', () => {
    usePlayerStore.getState().newPuzzle('skilled', { variantId: 'sudoku-x' });
    const before = usePlayerStore.getState().hintsUsedCount;

    const outcome = usePlayerStore.getState().hintExplainTechnique();

    expect(outcome).not.toBeNull();
    expect(outcome!.kind).toBe('unavailable');
    // The technique engine cannot read diagonals; teaching a step from it would be teaching
    // reasoning for a different puzzle. The player gets no information, so no penalty.
    expect(usePlayerStore.getState().hintsUsedCount).toBe(before);
    expect(usePlayerStore.getState().hintBreakdown.explain_technique).toBeUndefined();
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
        variantId: 'killer',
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
