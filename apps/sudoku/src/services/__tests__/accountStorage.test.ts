import { createSaveService } from '@cynnix-studios/game-foundation';
import { serializeGrid } from '@cynnix-studios/sudoku-core';
import novice from '../../freeplayPacks/bundled/novice.json';

import { accountSlot, setAccountOwner } from '../accountScope';
import { accountBoards, readBoards, saveBoard } from '../boardSlots';
import { loadLocalSave, readLocalInProgressSave, saveService } from '../saves';
import { usePlayerStore } from '../../state/usePlayerStore';

const owner = 'synthetic-A';
const key = 'cynnix.save.sudoku.' + accountSlot('boards_v2', owner);
const rows = new Map<string, string>();
const fixture = {
  getItem: jest.fn(async (k: string) => rows.get(k) ?? null),
  setItem: jest.fn(async (k: string, v: string) => { rows.set(k, v); }),
  removeItem: jest.fn(async (k: string) => { rows.delete(k); }),
};
const { local } = createSaveService({ storage: fixture });
const strict = createSaveService({ storage: fixture, strictReads: true }).local;

function board(variantId = 'classic') {
  const fixture = novice.puzzles[0]!;
  return {
    v: 1, mode: 'free', runId: 'run-' + variantId, variantId, runStatus: 'paused', difficulty: 'novice',
    serializedPuzzle: serializeGrid(fixture.puzzle), serializedSolution: serializeGrid(fixture.solution),
    givensMask: fixture.puzzle.map((digit) => digit !== 0),
    runTimer: { startedAtMs: 10, pausedAtMs: 120, totalPausedMs: 0 },
    mistakes: 0, hintsUsedCount: 0, hintBreakdown: {},
  };
}

beforeEach(() => {
  rows.clear();
  setAccountOwner(owner);
  jest.replaceProperty(saveService, 'local', strict);
});
afterEach(() => setAccountOwner(null));

test('a failed account read cannot erase previously stored boards by writing an empty collection', async () => {
  await saveBoard(local, board());
  await saveBoard(local, board('windoku'));
  const original = rows.get(key);
  fixture.setItem.mockClear();
  fixture.getItem.mockRejectedValueOnce(new Error('Storage blocked'));
  await expect(saveBoard(local, board('even-odd'))).rejects.toThrow('Storage blocked');
  expect(rows.get(key)).toBe(original);
  expect(fixture.setItem).not.toHaveBeenCalled();
  expect(fixture.removeItem).not.toHaveBeenCalled();
  expect(await readBoards(local)).toHaveLength(2);
  await saveBoard(local, board('even-odd'));
  expect(await readBoards(local)).toHaveLength(3);
});

test.each(['{', '', 'null', '{"data":{}}', '[]'])('invalid serialized data is preserved for recovery: %p', async (raw) => {
  rows.set(key, raw);
  await expect(readLocalInProgressSave('free', 'classic')).rejects.toThrow();
  await expect(saveBoard(local, board())).rejects.toThrow();
  expect(rows.get(key)).toBe(raw);
  expect(fixture.removeItem).not.toHaveBeenCalled();
  expect(fixture.setItem).not.toHaveBeenCalled();
});

test.each([[], { 'free:classic': {} }, { 'free:classic': {
  revision: 0, dirty: true, document: { version: 'bad', head: { mode: 'free', variantId: 'classic' } },
} }])('a malformed account map cannot be repaired by discarding an old board: %p', async (data) => {
  await strict.write({ gameKey: 'sudoku', slot: accountSlot('boards_v2'), data });
  const previous = rows.get(key);
  await expect(accountBoards(local, owner)).rejects.toThrow();
  await expect(saveBoard(local, board())).rejects.toThrow();
  expect(rows.get(key)).toBe(previous);
});

test('a guest read failure on either slot cannot destroy a parked board during a switch', async () => {
  setAccountOwner(null);
  await saveBoard(local, board());
  const original = new Map(rows);
  fixture.getItem.mockResolvedValueOnce(rows.get('cynnix.save.sudoku.main')!).mockRejectedValueOnce(new Error('Parked blocked'));
  await expect(saveBoard(local, board('windoku'))).rejects.toThrow('Parked blocked');
  expect(rows).toEqual(original);
  fixture.getItem.mockRejectedValueOnce(new Error('Main blocked'));
  await expect(readLocalInProgressSave('free', 'classic')).rejects.toThrow('Main blocked');
  expect(rows).toEqual(original);
});

test('a switched player cannot hydrate the previous owner’s board during an awaited read', async () => {
  await saveBoard(local, board());
  const hydrate = jest.spyOn(usePlayerStore.getState(), 'hydrateFromSave');
  fixture.getItem.mockImplementationOnce(async (k) => {
    setAccountOwner('synthetic-B');
    return rows.get(k) ?? null;
  });
  expect(await loadLocalSave('classic')).toBe(false);
  expect(hydrate).not.toHaveBeenCalled();
  setAccountOwner(owner);
  expect(await loadLocalSave('classic')).toBe(true);
  expect(hydrate).toHaveBeenCalledTimes(1);
});

test('a damaged new payload cannot displace a valid stored board', async () => {
  await saveBoard(local, board());
  const valid = rows.get(key);
  await expect(saveBoard(local, { ...board(), serializedPuzzle: 'broken' })).rejects.toThrow('verify');
  expect(rows.get(key)).toBe(valid);
});

test('only absent data counts as an empty slot in strict mode and ordinary caches retain fail-soft behavior', async () => {
  expect(await strict.read('sudoku', 'main')).toBeNull();
  fixture.getItem.mockRejectedValueOnce(new Error('Blocked'));
  await expect(strict.read('sudoku', 'main')).rejects.toThrow('Blocked');
  fixture.getItem.mockRejectedValueOnce(new Error('Blocked'));
  expect(await local.read('other-app', 'cache')).toBeNull();
  rows.set('cynnix.save.other-app.cache', '{');
  expect(await local.read('other-app', 'cache')).toBeNull();
  expect(rows.has('cynnix.save.other-app.cache')).toBe(false);
});
