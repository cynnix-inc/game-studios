/// <reference types="node" />

import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { createSaveService } from '@cynnix-studios/game-foundation';
import {
  assertKillerPack,
  DIFFICULTIES,
  generateKillerPuzzle,
  givensForKillerDifficulty,
  isKillerSolved,
  type Difficulty,
} from '@cynnix-studios/sudoku-core';

import catalogue from '../../killerPacks/refills.json';
import { createKillerPacksService, killerPackFor, killerPackSize } from '../killerPacks';
import { createPuzzleReserve } from '../puzzleReserve';

function memorySave() {
  const values = new Map<string, string>();
  return createSaveService({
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
}

const url = (d: Difficulty) => `/puzzles/killer/${catalogue.version}/${d}.json`;
const contents = (file: string) =>
  readFileSync(path.join(__dirname, '../../../public', file), 'utf8');
const web = jest.fn(async (input: RequestInfo | URL) => new Response(contents(String(input))));
const globals = ['window', 'crypto', 'fetch'] as const;
const original = globals.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));

beforeEach(() => {
  Object.defineProperties(globalThis, {
    window: { configurable: true, value: {} },
    crypto: { configurable: true, value: webcrypto },
    fetch: { configurable: true, value: web },
  });
});

afterEach(() => {
  globals.forEach((key, i) => {
    const descriptor = original[i];
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  });
});

test('all six Killer refills match their pinned hashes and add distinct boards across levels', () => {
  const ids = new Set<string>();
  const solutions = new Set<string>();
  const layouts = new Set<string>();
  let count = 0;
  for (const d of DIFFICULTIES) {
    const body = contents(url(d));
    expect(createHash('sha256').update(body).digest('hex')).toBe(catalogue.hashes[d]);
    const refill = assertKillerPack(JSON.parse(body));
    expect(refill).toMatchObject({ difficulty: d, version: catalogue.version });
    expect(refill.puzzles).toHaveLength(20);
    for (const p of [...killerPackFor(d).puzzles, ...refill.puzzles]) {
      count++;
      ids.add(p.puzzle_id);
      solutions.add(p.solution.join(''));
      layouts.add(
        p.cages
          .map((c) => [...c.cells].sort((a, b) => a - b).join(',') + ':' + c.sum)
          .sort()
          .join('|'),
      );
      expect(isKillerSolved(p.solution, p.cages)).toBe(true);
      expect(p.puzzle.filter(Boolean)).toHaveLength(givensForKillerDifficulty(d));
      expect(p.puzzle.every((v, i) => !v || v === p.solution[i])).toBe(true);
    }
  }
  expect([ids.size, solutions.size, layouts.size]).toEqual([count, count, count]);
});

test.each(DIFFICULTIES)(
  'Killer %s starts immediately, shares one download and resumes offline',
  async (d) => {
    const save = memorySave();
    const online = createKillerPacksService(save);
    const first = online.getPuzzleSync(d, () => 0);
    expect(first.puzzleId).toBe(killerPackFor(d).puzzles[0]!.puzzle_id);
    await Promise.all([online.refresh(d), online.refresh(d)]);
    expect(web).toHaveBeenCalledTimes(1);
    expect(web.mock.calls[0]![0]).toBe(url(d));

    const offline = createKillerPacksService(save);
    await offline.initFromStorage();
    const total = killerPackSize(d) + 20;
    expect(offline.verifiedBoards(d)).toHaveLength(total);
    const games = [
      first,
      ...Array.from({ length: total - 1 }, () => offline.getPuzzleSync(d, () => 0)),
    ];
    expect(games.every((game) => !game.repeat)).toBe(true);
    expect(new Set(games.map((game) => game.puzzleId)).size).toBe(total);
    const refill = assertKillerPack(JSON.parse(contents(url(d))));
    expect(games.slice(-20).map((game) => game.puzzleId)).toEqual(
      refill.puzzles.map((p) => p.puzzle_id),
    );
    expect(offline.getPuzzleSync(d)).toMatchObject({ repeat: true, puzzleId: first.puzzleId });
    expect(web).toHaveBeenCalledTimes(1);
  },
);

test('a late Killer pack counts only new boards and takes priority over the reserve', async () => {
  const save = memorySave();
  const reserve = createPuzzleReserve({ saveService: save });
  const generated = generateKillerPuzzle('novice', { seed: 'killer-refill-test' });
  const take = jest.spyOn(reserve, 'take').mockReturnValueOnce({
    puzzle_id: 'generated',
    group: 'killer',
    puzzle: [...generated.puzzle],
    solution: [...generated.solution],
    cages: [...generated.cages],
  });
  const updated = jest.spyOn(reserve, 'updated');
  const service = createKillerPacksService(save, reserve);
  // Finish the starters before the first request returns.
  for (let i = 0; i < killerPackSize('novice'); i++) {
    expect(service.getPuzzleSync('novice', () => 0).repeat).toBe(false);
  }
  expect(take).not.toHaveBeenCalled();
  expect(service.getPuzzleSync('novice')).toMatchObject({
    puzzleId: 'generated',
    repeat: false,
    cages: generated.cages,
  });
  await service.refresh('novice');
  expect(updated).toHaveBeenCalledWith('killer', 'novice', 20);
  expect(service.getPuzzleSync('novice').repeat).toBe(false);
  expect(take).toHaveBeenCalledTimes(1);
  expect(web).toHaveBeenCalledTimes(1);
});

test.each(['cache', 'download'])(
  'Killer rejects a modified %s and recovers on the next valid download',
  async (source) => {
    const save = memorySave();
    const pack = assertKillerPack(JSON.parse(contents(url('novice'))));
    const firstRefillId = pack.puzzles[0]!.puzzle_id;
    // Change only an ID so a shape check alone would accept the file.
    pack.puzzles[0]!.puzzle_id = 'tampered';
    const body = JSON.stringify(pack);
    const service = createKillerPacksService(save);
    if (source === 'cache') {
      await save.local.write({ gameKey: 'sudoku', slot: 'killer:pack:novice', data: { body } });
      await service.initFromStorage();
    } else {
      web.mockResolvedValueOnce(new Response(body));
      await service.refresh('novice');
      expect(await save.local.read('sudoku', 'killer:pack:novice')).toBeNull();
    }

    Reflect.deleteProperty(globalThis, 'window');
    for (let i = 0; i < killerPackSize('novice'); i++) {
      expect(service.getPuzzleSync('novice', () => 0).repeat).toBe(false);
    }
    expect(service.getPuzzleSync('novice').repeat).toBe(true);
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
    await service.refresh('novice');
    expect(service.getPuzzleSync('novice', () => 0)).toMatchObject({
      repeat: false,
      puzzleId: firstRefillId,
    });
  },
);
