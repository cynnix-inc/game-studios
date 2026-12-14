import { createSaveService } from '@cynnix-studios/game-foundation';
import {
  assertFreePlayPack,
  generateRatedFreePlay,
  generateKillerPuzzle,
  puzzleSignature,
} from '@cynnix-studios/sudoku-core';
import novice from '../../freeplayPacks/bundled/novice.json';
import skilled from '../../freeplayPacks/bundled/skilled.json';
import { setAccountOwner } from '../accountScope';
import { createFreePlayPacksService } from '../freeplayPacks';
import { createKillerPacksService, killerPackFor } from '../killerPacks';
import * as progression from '../progression';
import { createPuzzleReserve } from '../puzzleReserve';

const published = novice.puzzles.map((p) => puzzleSignature(p.puzzle));
function candidate(n: number) {
  const { puzzle, solution } = generateRatedFreePlay('novice', { seedString: 'refill-test-' + n });
  return { puzzle, solution, group: 'NAKED_SINGLE' };
}

async function setup(index = true) {
  const values = new Map<string, string>();
  const saveService = createSaveService({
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
  if (index)
    await saveService.local.write({
      gameKey: 'sudoku',
      slot: 'freeplay:published-signatures:v1',
      data: published,
    });
  const worker = {
    postMessage: jest.fn(),
    terminate: jest.fn(),
    onmessage: undefined as undefined | ((e: { data: unknown }) => void),
  };
  const makeWorker = jest.fn(() => worker as unknown as Worker);
  const reserve = createPuzzleReserve({ saveService, makeWorker, delayMs: 1 });
  await reserve.init();
  const reply = async (data: unknown) => {
    await jest.advanceTimersByTimeAsync(1);
    expect(worker.postMessage).toHaveBeenCalled();
    worker.postMessage.mockClear();
    worker.onmessage!({ data });
  };
  return { reserve, saveService, worker, makeWorker, reply };
}

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  setAccountOwner(null);
});

test('Classic starts below 15, rejects repeats, stops at 40 and deals the saved reserve before replays', async () => {
  const { reserve, saveService, worker, makeWorker, reply } = await setup();
  const service = createFreePlayPacksService({ saveService, reserve });
  const size = novice.puzzles.length;
  for (let i = 0; i < size - 15; i++) expect(service.getPuzzleSync('novice').repeat).toBe(false);
  await jest.advanceTimersByTimeAsync(20);
  expect(makeWorker).not.toHaveBeenCalled();
  service.getPuzzleSync('novice');
  expect(makeWorker).not.toHaveBeenCalled();
  await reply(null);
  const swap = (v: number) => (v === 0 ? 0 : 10 - v);
  const prior = novice.puzzles[0]!;
  await reply({
    puzzle: prior.puzzle.map(swap),
    solution: prior.solution.map(swap),
    group: 'NAKED_SINGLE',
  });
  const first = candidate(0);
  await reply(first);
  await reply(first);
  for (let i = 1; i < 26; i++) await reply(candidate(i));
  await jest.advanceTimersByTimeAsync(5);
  expect(makeWorker).toHaveBeenCalledTimes(1);
  expect(worker.terminate).toHaveBeenCalledTimes(1);
  expect(worker.postMessage).not.toHaveBeenCalled();
  const restored = createPuzzleReserve({ saveService });
  await restored.init();
  const next = createFreePlayPacksService({ saveService, reserve: restored });
  await next.initFromStorage();
  for (let i = 0; i < 14; i++) expect(next.getPuzzleSync('novice').source).toBe('bundled_pack');
  const generated = Array.from({ length: 26 }, () => next.getPuzzleSync('novice'));
  expect(generated[0]!.puzzle).toEqual(first.puzzle);
  expect(generated.every((b) => b.source === 'background' && !b.repeat && b.tierCertified)).toBe(
    true,
  );
  expect(new Set(generated.map((b) => b.puzzle_id)).size).toBe(26);
  expect(next.getPuzzleSync('novice').repeat).toBe(true);
});

test('a wrong-tier cached puzzle never blocks the reserve behind a replay', async () => {
  const { reserve, saveService, reply } = await setup();
  const bundled = assertFreePlayPack({ ...novice, puzzles: novice.puzzles.slice(0, 1) });
  await saveService.local.write({
    gameKey: 'sudoku',
    slot: 'freeplay:pack:novice',
    data: { ...novice, version: 'legacy', puzzles: skilled.puzzles.slice(0, 1) },
  });
  const service = createFreePlayPacksService({
    saveService,
    reserve,
    bundledPacks: { novice: bundled },
  });
  await service.initFromStorage();
  expect(service.getPuzzleSync('novice').source).toBe('bundled_pack');
  await reply(candidate(0));
  expect(service.getPuzzleSync('novice')).toMatchObject({ source: 'background', repeat: false });
  reserve.stop();
});

test('pausing, signing out or receiving a pack stops generation and ignores late results', async () => {
  const { reserve, worker } = await setup();
  const globals = globalThis as unknown as Record<string, unknown>;
  const oldDocument = globals.document;
  try {
    globals.document = { hidden: false };
    reserve.maintain('classic', 'novice', 1);
    await jest.advanceTimersByTimeAsync(1);
    const late = worker.onmessage!;
    globals.document = { hidden: true };
    reserve.visibilityChanged();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    late({ data: candidate(0) });
    expect(reserve.take('classic', 'novice')).toBeUndefined();
    globals.document = { hidden: false };
    reserve.visibilityChanged();
    await jest.advanceTimersByTimeAsync(1);
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
    reserve.updated('classic', 'novice', 55);
    expect(worker.terminate).toHaveBeenCalledTimes(2);
    reserve.maintain('classic', 'novice', 1);
    await jest.advanceTimersByTimeAsync(1);
    setAccountOwner('other');
    await reserve.init();
    worker.onmessage!({ data: candidate(1) });
    expect(reserve.take('classic', 'novice')).toBeUndefined();
    setAccountOwner(null);
    expect(reserve.take('classic', 'novice')).toBeUndefined();
  } finally {
    globals.document = oldDocument;
  }
});

test('a temporary signature outage retries once for concurrent requests and never generates unchecked', async () => {
  const { reserve, makeWorker } = await setup(false);
  const globals = globalThis as unknown as Record<string, unknown>;
  const previous = globals.window;
  const web = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(new Response(JSON.stringify(published)));
  try {
    globals.window = {};
    reserve.maintain('classic', 'novice', 5);
    reserve.refreshIndex();
    await jest.advanceTimersByTimeAsync(4999);
    expect(web).toHaveBeenCalledTimes(1);
    expect(makeWorker).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(10);
    expect(web).toHaveBeenCalledTimes(2);
    expect(makeWorker).toHaveBeenCalledTimes(1);
  } finally {
    reserve.stop();
    globals.window = previous;
  }
});

test('when every board was solved elsewhere, consecutive fallback replays rotate in both modes', async () => {
  const { saveService } = await setup();
  jest.spyOn(progression, 'hasSolvedFreePlay').mockReturnValue(true);
  const classic = createFreePlayPacksService({ saveService });
  const killer = createKillerPacksService(saveService);
  const a = classic.getPuzzleSync('novice');
  const b = killer.getPuzzleSync('novice');
  expect(a.repeat && b.repeat).toBe(true);
  expect(classic.getPuzzleSync('novice').puzzle_id).not.toBe(a.puzzle_id);
  expect(killer.getPuzzleSync('novice').puzzleId).not.toBe(b.puzzleId);
});

test('Killer ignores a generated board duplicated by a prepared pack, even on reload', async () => {
  const { reserve, saveService, reply } = await setup(false);
  const prepared = killerPackFor('novice').puzzles;
  const { puzzle, solution, cages } = prepared[0]!;
  reserve.maintain('killer', 'novice', 0);
  await reply({ puzzle, solution, cages, group: 'killer' });
  const fresh = generateKillerPuzzle('novice', { seed: 'late-arrival' });
  await reply({
    puzzle: fresh.puzzle,
    solution: fresh.solution,
    cages: fresh.cages,
    group: 'killer',
  });
  reserve.stop();
  await jest.advanceTimersByTimeAsync(1);
  const restored = createPuzzleReserve({ saveService });
  await restored.init();
  expect(restored.take('killer', 'novice', prepared)?.cages).toEqual(fresh.cages);
  expect(restored.take('killer', 'novice', prepared)).toBeUndefined();
});
