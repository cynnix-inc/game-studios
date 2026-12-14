import { readFileSync } from 'node:fs';
import path from 'node:path';

import { createSaveService, type SaveStorage } from '@cynnix-studios/game-foundation';
import {
  DIFFICULTIES,
  givensForKillerDifficulty,
  type Difficulty,
} from '@cynnix-studios/sudoku-core';

import { createFreePlayPacksService } from '../freeplayPacks';
import { createKillerPacksService, killerPackFor } from '../killerPacks';
import { setAccountOwner } from '../accountScope';
import { createPlayHistory } from '../freeplayPlayed';

function memoryStorage(): SaveStorage {
  const map = new Map<string, string>();
  return {
    getItem: async (key) => map.get(key) ?? null,
    setItem: async (key, value) => {
      map.set(key, value);
    },
    removeItem: async (key) => {
      map.delete(key);
    },
  };
}

test('web refills and bundled Classic games are distinct and certified across offline reloads', async () => {
  const storage = memoryStorage();
  const open = () => createFreePlayPacksService({ saveService: createSaveService({ storage }) });
  const online = open();
  const base = 'https://stage.sudoku.cynnix.com/puzzles/freeplay/';
  const priorEnv = process.env;
  const priorFetch = globalThis.fetch;
  const globals = globalThis as unknown as Record<string, unknown>;
  const { window, document } = globals;
  const refills = new Map<Difficulty, number>();
  const web = jest.fn(async (url: RequestInfo | URL) => {
    const name = String(url).slice(base.length);
    const body = readFileSync(
      path.resolve(__dirname, '../../../public/puzzles/freeplay', name),
      'utf8',
    );
    const data = JSON.parse(body);
    if (data.puzzles) refills.set(data.difficulty, data.puzzles.length);
    return new Response(body);
  });

  try {
    process.env = { ...priorEnv };
    delete process.env.EXPO_PUBLIC_SUDOKU_FREEPLAY_BASE_URL;
    globals.window = { location: { origin: 'https://stage.sudoku.cynnix.com' } };
    globals.document = {};
    globalThis.fetch = web;
    expect(await online.refresh()).toEqual({
      ok: true,
      updated: [...DIFFICULTIES],
      manifestSource: 'remote',
    });
    expect(web.mock.calls[0]![0]).toBe(base + 'manifest.json');
    expect(web).toHaveBeenCalledTimes(7);
    expect(web.mock.calls.every(([url]) => String(url).startsWith(base))).toBe(true);
    expect(await online.refresh()).toMatchObject({ ok: true, updated: [] });
    expect(web).toHaveBeenCalledTimes(8);
    const offline = open();
    await offline.initFromStorage();

    for (const difficulty of DIFFICULTIES) {
      const starterPath = path.resolve(
        __dirname,
        '../../freeplayPacks/bundled',
        `${difficulty}.json`,
      );
      const starters = JSON.parse(readFileSync(starterPath, 'utf8')).puzzles.length;
      const refill = refills.get(difficulty)!;
      expect(starters).toBeGreaterThanOrEqual(20);
      expect(refill).toBeGreaterThanOrEqual(40);
      const length = starters + refill;
      const games = Array.from({ length }, () => offline.getPuzzleSync(difficulty));
      expect(games.every((p) => p.tierCertified && !p.repeat && p.difficulty === difficulty)).toBe(
        true,
      );
      expect(games.filter((p) => p.source === 'cached_pack')).toHaveLength(refill);
      expect(new Set(games.map((p) => p.puzzle_id)).size).toBe(length);
      expect(new Set(games.map((p) => p.puzzle.join(''))).size).toBe(length);
      expect(offline.getPuzzleSync(difficulty)).toMatchObject({
        repeat: true,
        puzzle_id: games[0]!.puzzle_id,
      });

      // A reload must continue through both sources, without pinning the first refill.
      const reloaded = open();
      await reloaded.initFromStorage();
      expect(reloaded.getPuzzleSync(difficulty)).toMatchObject({
        repeat: true,
        puzzle_id: games[1]!.puzzle_id,
      });
    }
    expect(web).toHaveBeenCalledTimes(8);
  } finally {
    process.env = priorEnv;
    globalThis.fetch = priorFetch;
    globals.window = window;
    globals.document = document;
  }
}, 120_000);

test.each(DIFFICULTIES)(
  'Killer %s deals every board before repeating, including across reloads',
  async (d) => {
    const storage = memoryStorage();
    const open = () => createKillerPacksService(createSaveService({ storage }));
    const size = killerPackFor(d).puzzles.length;
    expect(size).toBeGreaterThanOrEqual(24);
    const firstSession = open();
    const first = firstSession.getPuzzleSync(d, () => 0);
    const nextSession = open();
    await nextSession.initFromStorage();
    const games = [
      first,
      ...Array.from({ length: size - 1 }, () => nextSession.getPuzzleSync(d, () => 0)),
    ];
    expect(
      games.every(
        (g) => !g.repeat && g.givensMask.filter(Boolean).length === givensForKillerDifficulty(d),
      ),
    ).toBe(true);
    expect(new Set(games.map((g) => g.puzzleId)).size).toBe(size);
    expect(new Set(games.map((g) => JSON.stringify(g.cages))).size).toBe(size);
    expect(nextSession.getPuzzleSync(d)).toMatchObject({ repeat: true, puzzleId: first.puzzleId });
    const reloaded = open();
    await reloaded.initFromStorage();
    expect(reloaded.getPuzzleSync(d)).toMatchObject({ repeat: true, puzzleId: games[1]!.puzzleId });
  },
);

test('Classic and Killer rotate independently for each account and keep the old device queues for guests', async () => {
  const storage = memoryStorage();
  function open() {
    const saveService = createSaveService({ storage });
    const classic = createFreePlayPacksService({ saveService });
    const killer = createKillerPacksService(saveService);
    return {
      load: () => Promise.all([classic.initPlayHistory(), killer.initFromStorage()]),
      deal: () => [classic.getPuzzleSync('novice'), killer.getPuzzleSync('novice', () => 0)] as const,
    };
  }
  const service = open();
  const size = killerPackFor('novice').puzzles.length;
  try {
    const guest = service.deal();
    setAccountOwner('a');
    await service.load();
    const first = service.deal();
    expect(first).toEqual(guest);
    for (let i = 1; i < size; i++) service.deal();
    setAccountOwner('b');
    await service.load();
    expect(service.deal()).toEqual(first);
    expect(first.every(board => !board.repeat)).toBe(true);
    const second = service.deal();
    setAccountOwner('a');
    const reloaded = open();
    await reloaded.load();
    expect(reloaded.deal()[1]).toMatchObject({ repeat: true, puzzleId: first[1].puzzleId });
    setAccountOwner(null);
    await reloaded.load();
    expect(reloaded.deal()).toEqual(second);
    setAccountOwner('b');
    await reloaded.load();
    expect(reloaded.deal()).toEqual(service.deal());
  } finally {
    setAccountOwner(null);
  }
});

test('a deal while account A loads is preserved without moving any games to account B', async () => {
  const service = createSaveService({ storage: memoryStorage() });
  const queue = createPlayHistory(service, 'killer');
  try {
    setAccountOwner('a');
    await service.local.write({
      gameKey: 'sudoku', slot: 'freeplay:killer:started:v1:account:a',
      data: { schemaVersion: 1, kind: 'sudoku_freeplay_started', byDifficulty: { novice: ['one', 'two'] } },
    });
    const pending = queue.initFromStorage();
    queue.record('novice', 'one');
    queue.record('novice', 'three');
    setAccountOwner('b');
    queue.record('novice', 'other');
    await pending;
    expect([...queue.ranks('novice').keys()]).toEqual(['other']);
    setAccountOwner('a');
    const reloaded = createPlayHistory(service, 'killer');
    await reloaded.initFromStorage();
    expect([...reloaded.ranks('novice').keys()]).toEqual(['two', 'one', 'three']);
  } finally {
    setAccountOwner(null);
  }
});

test('blocked storage leaves both queues playable and avoids immediate repeats', async () => {
  const storage = memoryStorage();
  storage.setItem = async () => {
    throw new Error('Quota exceeded');
  };
  const saveService = createSaveService({ storage });
  const classic = createFreePlayPacksService({ saveService });
  const killer = createKillerPacksService(saveService);
  const a = classic.getPuzzleSync('novice');
  const b = killer.getPuzzleSync('novice', () => 0);
  expect(classic.getPuzzleSync('novice').puzzle_id).not.toBe(a.puzzle_id);
  expect(killer.getPuzzleSync('novice', () => 0).puzzleId).not.toBe(b.puzzleId);
  await new Promise<void>((resolve) => setImmediate(resolve));
});
