import { createSaveService } from '@cynnix-studios/game-foundation';
import {
  DIFFICULTIES,
  cageOfCell,
  generateEvenOddPuzzle,
  generateWindokuPuzzle,
  generateXPuzzle,
  serializeGrid,
  type Difficulty,
} from '@cynnix-studios/sudoku-core';

import novice from '../../freeplayPacks/bundled/novice.json';
import skilled from '../../freeplayPacks/bundled/skilled.json';
import advanced from '../../freeplayPacks/bundled/advanced.json';
import expert from '../../freeplayPacks/bundled/expert.json';
import fiendish from '../../freeplayPacks/bundled/fiendish.json';
import ultimate from '../../freeplayPacks/bundled/ultimate.json';
import { GAME_KEY, usePlayerStore } from '../../state/usePlayerStore';
import { saveBoard } from '../boardSlots';
import { killerPackFor } from '../killerPacks';
import {
  loadLocalSave,
  readLocalInProgressSave,
  saveService,
  writeLocalSave,
  type InProgressSaveV1,
} from '../saves';

jest.mock('../telemetry', () => ({ trackEvent: jest.fn() }));

type FreeSave = Extract<InProgressSaveV1, { mode: 'free' }>;
const packs = { novice, skilled, advanced, expert, fiendish, ultimate };
const values = new Map<string, string>();

beforeEach(() => {
  values.clear();
  usePlayerStore.setState(usePlayerStore.getInitialState());
  const memory = createSaveService({
    storage: {
      getItem: async (key) => values.get(key) ?? null,
      setItem: async (key, value) => {
        values.set(key, value);
      },
      removeItem: async (key) => {
        values.delete(key);
      },
    },
  });
  jest.replaceProperty(saveService, 'local', memory.local);
});

/** The original production format. In particular it had no Killer cage field. */
function oldSave(
  variantId: string,
  difficulty: Difficulty,
  { puzzle, solution }: { puzzle: readonly number[]; solution: readonly number[] },
): FreeSave {
  const board = [...puzzle];
  const i = board.indexOf(0);
  board[i] = solution[i]!;
  return {
    v: 1,
    runId: 'saved-game',
    mode: 'free',
    variantId,
    difficulty,
    serializedPuzzle: serializeGrid(board),
    serializedSolution: serializeGrid(solution),
    givensMask: puzzle.map((n) => n !== 0),
    mistakes: 0,
    hintsUsedCount: 0,
    hintBreakdown: {},
    runTimer: { startedAtMs: 123, totalPausedMs: 12, pausedAtMs: 1000 },
    runStatus: 'paused',
  };
}

async function openLegacyGame(data: FreeSave) {
  values.clear();
  await saveService.local.write({ gameKey: GAME_KEY, slot: 'main', data });
  await expect(loadLocalSave(data.variantId)).resolves.toBe(true);
  const restored = usePlayerStore.getState();
  expect(restored.runId).toBe(data.runId);
  expect(restored.variantId).toBe(data.variantId ?? 'classic');
  expect(restored.runTimer).toEqual(data.runTimer);
  expect(serializeGrid(restored.puzzle)).toBe(data.serializedPuzzle);
  expect(serializeGrid(restored.solution)).toBe(data.serializedSolution);
  return restored;
}

describe.each(DIFFICULTIES)('%s Free Play restore', (difficulty) => {
  test('every Killer board recovers its own cages and persists them on the next save', async () => {
    for (const board of killerPackFor(difficulty).puzzles) {
      const saved = oldSave('killer', difficulty, board);
      const game = await openLegacyGame(saved);
      expect(game.killerCages).toEqual(board.cages);
      expect(game.killerCageOf).toEqual(cageOfCell(board.cages));
      expect(game.getSavePayload()).toMatchObject({ killerCages: board.cages });
    }
  });

  test('every bundled Classic board resumes without inheriting cages', async () => {
    const cages = killerPackFor(difficulty).puzzles[0]!.cages;
    usePlayerStore.setState({ killerCages: cages, killerCageOf: cageOfCell(cages) });
    for (const board of packs[difficulty].puzzles) {
      const game = await openLegacyGame(oldSave('classic', difficulty, board));
      expect(game.killerCages).toBeNull();
      expect(game.killerCageOf).toBeNull();
    }
  });

  test.each([
    ['sudoku-x', generateXPuzzle],
    ['windoku', generateWindokuPuzzle],
    ['even-odd', generateEvenOddPuzzle],
  ] as const)('checks %s uniqueness under its own rules', async (variant, generate) => {
    for (let seed = 1; seed <= 5; seed++) {
      await openLegacyGame(oldSave(variant, difficulty, generate(difficulty, { seed })));
    }
  });
});

test('all five games can be resumed by name with a Daily open, then put aside again', async () => {
  const killer = killerPackFor('ultimate').puzzles[0]!;
  const games = [
    oldSave('killer', 'ultimate', killer),
    oldSave('classic', 'novice', novice.puzzles[0]!),
    oldSave('even-odd', 'skilled', generateEvenOddPuzzle('skilled', { seed: 9 })),
    oldSave('sudoku-x', 'expert', generateXPuzzle('expert', { seed: 9 })),
    oldSave('windoku', 'advanced', generateWindokuPuzzle('advanced', { seed: 9 })),
  ];
  for (const game of games) await saveBoard(saveService.local, game);
  const daily = { ...games[1], mode: 'daily', dailyDateKey: '2026-12-12', runId: 'daily' };
  await saveBoard(saveService.local, daily);
  for (const game of games) {
    await expect(loadLocalSave(game.variantId)).resolves.toBe(true);
    const restored = usePlayerStore.getState();
    expect(serializeGrid(restored.puzzle)).toBe(game.serializedPuzzle);
    expect(restored.killerCages).toEqual(game.variantId === 'killer' ? killer.cages : null);
    await writeLocalSave();
  }
  expect((await readLocalInProgressSave('daily', daily.dailyDateKey))?.runId).toBe('daily');
});

test('new saves survive writes and reloads with the same cages, incorrect guesses and pencil marks', async () => {
  const board = killerPackFor('novice').puzzles[0]!;
  const data = oldSave('killer', 'novice', board);
  const given = data.givensMask.indexOf(true);
  const cell = data.givensMask.indexOf(false);
  const noteCell = data.givensMask.indexOf(false, cell + 1);
  const wrong = (board.solution[cell]! % 9) + 1;
  data.serializedPuzzle = serializeGrid(board.puzzle.map((n, i) => (i === cell ? wrong : n)));
  const move = { schemaVersion: 1, device_id: 'first-device', ts: 200 } as const;
  data.moves = [
    { ...move, rev: 1, kind: 'set', cell, value: wrong },
    { ...move, rev: 2, kind: 'note_add', cell: noteCell, value: 6 },
    { ...move, rev: 3, kind: 'clear', cell: given }, // a corrupt move must never clear a clue
  ];
  await openLegacyGame(data);
  await writeLocalSave();
  usePlayerStore.setState(usePlayerStore.getInitialState());
  await expect(loadLocalSave('killer')).resolves.toBe(true);
  const game = usePlayerStore.getState();
  expect(game.killerCages).toEqual(board.cages);
  expect(game.killerCageOf).toEqual(cageOfCell(board.cages));
  expect(game.notes[noteCell]).toEqual(new Set([6]));
  expect(serializeGrid(game.puzzle)).toBe(data.serializedPuzzle);
});

test('grouped note erasure survives saving before undo and again before redo', async () => {
  const saved = oldSave('classic', 'novice', novice.puzzles[0]!);
  const game = await openLegacyGame(saved);
  const cell = game.puzzle.indexOf(0);
  usePlayerStore.setState({ deviceId: 'device-1' });
  game.resumeRun();
  game.selectCell(cell);
  game.toggleNotesMode();
  game.inputDigit(8);
  game.inputDigit(3);
  game.clearCell();

  async function reopen() {
    await writeLocalSave();
    usePlayerStore.setState({ ...usePlayerStore.getInitialState(), deviceId: 'device-1' });
    await expect(loadLocalSave('classic')).resolves.toBe(true);
    usePlayerStore.getState().resumeRun();
  }

  await reopen();
  expect(usePlayerStore.getState().notes[cell]).toEqual(new Set());
  game.undo();
  expect(usePlayerStore.getState().notes[cell]).toEqual(new Set([8, 3]));
  await reopen();
  expect(usePlayerStore.getState().notes[cell]).toEqual(new Set([8, 3]));
  game.redo();
  expect(usePlayerStore.getState().notes[cell]).toEqual(new Set());
});

test('malformed grouped note actions never reach undo or redo', async () => {
  const saved = oldSave('classic', 'novice', novice.puzzles[0]!);
  const action = { kind: 'note', cell: 2, digit: 1, prevHad: true, nextHad: false };
  for (const otherDigits of [[0], [10], [1], [2, 2], [1.5], '23']) {
    const data = { ...saved, undoStack: [{ ...action, otherDigits }] };
    await saveService.local.write({ gameKey: GAME_KEY, slot: 'main', data });
    await expect(readLocalInProgressSave('free', 'classic')).resolves.toBeNull();
  }
});

test('a saved layout remains playable after its original pack is no longer installed', async () => {
  const board = killerPackFor('novice').puzzles[0]!;
  const saved = oldSave('killer', 'novice', board);
  // A different, self-contained layout with a trivial uniqueness proof.
  saved.killerCages = board.solution.map((sum, cell) => ({ cells: [cell], sum }));
  const game = await openLegacyGame(saved);
  expect(game.killerCages).toEqual(saved.killerCages);
});

test('invalid saves are preserved for recovery, with no replacement game dealt', async () => {
  const board = killerPackFor('novice').puzzles[0]!;
  const data = oldSave('killer', 'novice', board);
  const classic = oldSave('classic', 'novice', novice.puzzles[0]!);
  const before = usePlayerStore.getState();
  for (const saved of [
    { ...data, killerCages: [{ cells: [0], sum: 9 }] },
    { ...data, killerCages: killerPackFor('novice').puzzles[1]!.cages },
    { ...data, difficulty: 'ultimate' }, // no exact match for this legacy board
    { ...data, serializedSolution: '1'.repeat(81) },
    { ...classic, givensMask: Array(81).fill(false) },
    { ...classic, givensMask: [true] },
    { ...classic, serializedPuzzle: '.'.repeat(81) },
    { ...classic, variantId: 'sudoku-x' },
    { ...classic, variantId: 'windoku' },
  ]) {
    values.clear();
    await saveService.local.write({ gameKey: GAME_KEY, slot: 'main', data: saved });
    await expect(loadLocalSave(saved.variantId)).resolves.toBe(false);
    expect(usePlayerStore.getState()).toBe(before);
    expect([...values.values()].some((raw) => raw.includes(saved.serializedSolution))).toBe(true);
  }
});
