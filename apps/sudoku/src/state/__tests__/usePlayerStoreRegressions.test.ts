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

// Free-play pack loading touches AsyncStorage (no window in the node test env); the tests here only
// care that starting a free-play run installs a board.
jest.mock('../../services/freeplayPacks', () => ({
  freePlayPacksService: {
    getPuzzleSync: () => {
      const puzzle = Array.from({ length: 81 }, () => 0);
      puzzle[0] = 7;
      return { puzzle, solution: Array.from({ length: 81 }, () => 7) };
    },
  },
}));

import { generateRatedFreePlay, serializeGrid } from '@cynnix-studios/sudoku-core';

import { usePlayerStore } from '../usePlayerStore';
import { useSettingsStore } from '../useSettingsStore';
import { loadDailyByDateKey } from '../../services/daily';
import { recordRunAbandoned } from '../../services/stats';

function makeGrid(fill: number): number[] {
  return Array.from({ length: 81 }, () => fill);
}

function dailyOk(dateKey: string, firstCellValue: number) {
  const puzzle = makeGrid(0);
  puzzle[0] = firstCellValue;
  return {
    ok: true as const,
    source: 'remote' as const,
    payload: {
      schema_version: 1 as const,
      date_key: dateKey,
      difficulty: 'skilled' as const,
      puzzle,
      solution: makeGrid(firstCellValue),
    },
  };
}

function resetStoreForTest() {
  usePlayerStore.setState({
    profile: null,
    guestEnabled: false,
    deviceId: 'device_install',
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
    statsStartedCounted: false,
    completedAtMs: null,
    completionClientSubmissionId: null,
  } as never);
  useSettingsStore.setState({ settings: null } as never);
}

describe('Restart and hint accounting', () => {
  beforeEach(() => {
    resetStoreForTest();
    jest.clearAllMocks();
  });

  it('restarts a started board once with the same givens and no carry-over', () => {
    const s = usePlayerStore.getState();
    s.newPuzzle('skilled', {variantId: 'classic'});
    const before = usePlayerStore.getState();
    before.selectCell(2);
    before.hintRevealCellValue();
    expect(usePlayerStore.getState().hintsUsedCount).toBe(1);
    before.restartFreePlay();
    const fresh = usePlayerStore.getState();
    expect(fresh.runId).not.toBe(before.runId);
    expect(fresh.puzzle).toEqual(before.puzzle);
    expect(fresh.solution).toEqual(before.solution);
    expect(fresh.hintsUsedCount).toBe(0);
    expect(fresh.undoStack).toEqual([]);
    expect(fresh.statsStartedCounted).toBe(false);
    expect(recordRunAbandoned).toHaveBeenCalledTimes(1);
    fresh.restartFreePlay();
    expect(recordRunAbandoned).toHaveBeenCalledTimes(1);
  });

  it('only charges Assist when it adds information', () => {
    const s = usePlayerStore.getState();
    s.selectCell(1);
    useSettingsStore.setState({ settings: { toggles: {autoCandidates: true} } } as never);
    const free = s.hintShowCandidates();
    expect(free?.size).toBe(9);
    expect(usePlayerStore.getState().hintsUsedCount).toBe(0);
    expect(usePlayerStore.getState().moves).toHaveLength(0);
    useSettingsStore.setState({settings: null});
    expect(s.hintShowCandidates()).toEqual(free);
    expect(usePlayerStore.getState().hintBreakdown).toEqual({show_candidates: 1});
  });
});

describe('F5: a revealed digit takes part in undo/redo', () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  it('clears the redo stack so a stale redo cannot overwrite the paid hint', () => {
    const s = usePlayerStore.getState();
    s.selectCell(0);
    s.inputDigit(5);
    s.undo();
    expect(usePlayerStore.getState().puzzle[0]).toBe(0);
    expect(usePlayerStore.getState().redoStack).toHaveLength(1);

    usePlayerStore.getState().hintRevealCellValue();
    expect(usePlayerStore.getState().puzzle[0]).toBe(1);
    expect(usePlayerStore.getState().redoStack).toHaveLength(0);

    usePlayerStore.getState().redo();
    expect(usePlayerStore.getState().puzzle[0]).toBe(1);
  });

  it('undo removes the revealed digit itself instead of an older entry', () => {
    const s = usePlayerStore.getState();
    s.selectCell(0);
    s.inputDigit(5);
    usePlayerStore.getState().hintRevealCellValue();
    expect(usePlayerStore.getState().puzzle[0]).toBe(1);

    usePlayerStore.getState().undo();
    expect(usePlayerStore.getState().puzzle[0]).toBe(5);

    usePlayerStore.getState().undo();
    expect(usePlayerStore.getState().puzzle[0]).toBe(0);
  });

  it('redo re-applies a revealed digit that was undone', () => {
    const s = usePlayerStore.getState();
    s.selectCell(0);
    usePlayerStore.getState().hintRevealCellValue();
    usePlayerStore.getState().undo();
    expect(usePlayerStore.getState().puzzle[0]).toBe(0);

    usePlayerStore.getState().redo();
    expect(usePlayerStore.getState().puzzle[0]).toBe(1);
  });
});

describe('F6: the Logic hint teaches instead of naming the answer', () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  /** A real, uniquely-solvable board — the only kind the technique solver will reason about. */
  function installRealBoard() {
    const generated = generateRatedFreePlay('novice', { seedString: 'us3:store-logic-hint:1' });
    usePlayerStore.setState({
      puzzle: generated.puzzle as unknown as never,
      solution: generated.solution as unknown as never,
      givensMask: generated.givensMask,
      selectedIndex: null,
    } as never);
    return generated;
  }

  it('names a technique and never states the digit that goes in the square it points at', () => {
    const generated = installRealBoard();

    const res = usePlayerStore.getState().hintExplainTechnique();

    expect(res).not.toBeNull();
    if (res?.kind !== 'step') throw new Error('expected a teachable step');
    // The technique is named, and the square it is about is selected for the player.
    expect(res.title.length).toBeGreaterThan(0);
    expect(res.focusCell).not.toBeNull();
    expect(usePlayerStore.getState().selectedIndex).toBe(res.focusCell);

    // The explanation is priced as "explain_technique"; it must not sell the placement. A step that
    // places a digit carries no digits at all, so it cannot name the answer even by accident.
    const answer = generated.solution[res.focusCell as number] as number;
    expect(res.placesDigit).toBe(true);
    expect(res.digits).toEqual([]);
    expect(res.body).not.toMatch(/[0-9]/);
    expect(res.body).not.toContain(String(answer));

    // Still charged as a technique explanation (scoring parity with the server is unchanged).
    expect(usePlayerStore.getState().hintBreakdown.explain_technique).toBe(1);
    expect(usePlayerStore.getState().hintsUsedCount).toBe(1);
  });

  it('charges nothing when a wrong entry has made the board unsolvable', () => {
    const generated = installRealBoard();
    const puzzle = (generated.puzzle as unknown as number[]).slice();
    const empty = puzzle.findIndex((v) => v === 0);
    // Any digit but the true one leaves a board that cannot be finished.
    puzzle[empty] = (((generated.solution[empty] as number) % 9) + 1) as number;
    usePlayerStore.setState({ puzzle: puzzle as unknown as never } as never);

    const res = usePlayerStore.getState().hintExplainTechnique();

    expect(res?.kind).toBe('unavailable');
    if (res?.kind !== 'unavailable') throw new Error('expected an honest refusal');
    expect(res.body.length).toBeGreaterThan(20);
    // Nothing was taught, so nothing may be charged.
    expect(usePlayerStore.getState().hintsUsedCount).toBe(0);
    expect(usePlayerStore.getState().hintBreakdown.explain_technique).toBeUndefined();
  });
});

describe('F14: resuming the same daily must not book a phantom abandoned run', () => {
  beforeEach(() => {
    resetStoreForTest();
    (loadDailyByDateKey as jest.Mock).mockImplementation(async () => ({ ok: false, reason: 'offline' }));
  });

  it('does not record an abandoned run when reloading the daily already in the store', async () => {
    usePlayerStore.setState({
      mode: 'daily',
      dailyDateKey: '2026-08-04',
      statsStartedCounted: true,
      runStatus: 'paused',
    } as never);

    await usePlayerStore.getState().loadDaily('2026-08-04');

    expect(recordRunAbandoned).not.toHaveBeenCalled();
  });

  it('keeps a different Daily resumable without counting it as abandoned', async () => {
    usePlayerStore.setState({
      mode: 'daily',
      dailyDateKey: '2026-08-03',
      statsStartedCounted: true,
      runStatus: 'paused',
    } as never);

    (loadDailyByDateKey as jest.Mock).mockResolvedValueOnce(dailyOk('2026-08-04', 4));
    await usePlayerStore.getState().loadDaily('2026-08-04');
    expect(usePlayerStore.getState().dailyDateKey).toBe('2026-08-04');
    expect(recordRunAbandoned).not.toHaveBeenCalled();
  });

  it('keeps Free Play resumable when starting a Daily', async () => {
    usePlayerStore.setState({ mode: 'free', statsStartedCounted: true, runStatus: 'running' } as never);

    (loadDailyByDateKey as jest.Mock).mockResolvedValueOnce(dailyOk('2026-08-04', 4));
    await usePlayerStore.getState().loadDaily('2026-08-04');
    expect(usePlayerStore.getState().dailyLoad.status).toBe('ready');
    expect(recordRunAbandoned).not.toHaveBeenCalled();
  });
});

describe('F52: a stale daily response must not replace the live board', () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  it('drops a slow response once a newer daily load has started', async () => {
    let resolveSlow!: (v: unknown) => void;
    const slow = new Promise((resolve) => {
      resolveSlow = resolve;
    });

    (loadDailyByDateKey as jest.Mock)
      .mockImplementationOnce(() => slow)
      .mockImplementationOnce(async () => dailyOk('2026-08-02', 2));

    const slowLoad = usePlayerStore.getState().loadDaily('2026-08-01');
    const fastLoad = usePlayerStore.getState().loadDaily('2026-08-02');
    await fastLoad;

    expect(usePlayerStore.getState().dailyDateKey).toBe('2026-08-02');

    resolveSlow(dailyOk('2026-08-01', 1));
    await slowLoad;

    // The archive day's late response must not clobber the run the player is now in.
    expect(usePlayerStore.getState().dailyDateKey).toBe('2026-08-02');
    expect(usePlayerStore.getState().puzzle[0]).toBe(2);
    expect(usePlayerStore.getState().dailyLoad.status).toBe('ready');
  });

  it('drops a slow response once a free-play puzzle has been started', async () => {
    let resolveSlow!: (v: unknown) => void;
    const slow = new Promise((resolve) => {
      resolveSlow = resolve;
    });
    (loadDailyByDateKey as jest.Mock).mockImplementationOnce(() => slow);

    const slowLoad = usePlayerStore.getState().loadDaily('2026-08-01');
    usePlayerStore.getState().newPuzzle('skilled');
    const freePlayPuzzle = usePlayerStore.getState().puzzle.slice();

    resolveSlow(dailyOk('2026-08-01', 1));
    await slowLoad;

    expect(usePlayerStore.getState().mode).toBe('free');
    expect(usePlayerStore.getState().puzzle).toEqual(freePlayPuzzle);
  });
});

describe('F16: restoring a save must not adopt the save’s device id', () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  it('keeps this install’s device id when hydrating a save written on another device', () => {
    const serializedPuzzle = serializeGrid(makeGrid(0) as never);
    const serializedSolution = serializeGrid(makeGrid(1) as never);

    usePlayerStore.getState().hydrateFromSave(serializedPuzzle, serializedSolution, Array.from({ length: 81 }, () => false), {
      deviceId: 'device_from_another_install',
      revision: 4,
      runStatus: 'paused',
    });

    expect(usePlayerStore.getState().deviceId).toBe('device_install');
  });

  it('keeps the move log alive when hydrating a legacy save that carries no device id', () => {
    const serializedPuzzle = serializeGrid(makeGrid(0) as never);
    const serializedSolution = serializeGrid(makeGrid(1) as never);

    usePlayerStore.getState().hydrateFromSave(serializedPuzzle, serializedSolution, Array.from({ length: 81 }, () => false), {
      runStatus: 'running',
    });

    expect(usePlayerStore.getState().deviceId).toBe('device_install');

    const s = usePlayerStore.getState();
    s.selectCell(0);
    s.inputDigit(1);

    // revision advancing is what triggers the autosave subscription; a null deviceId froze it.
    expect(usePlayerStore.getState().revision).toBeGreaterThan(0);
    expect(usePlayerStore.getState().moves.length).toBeGreaterThan(0);
  });
});
