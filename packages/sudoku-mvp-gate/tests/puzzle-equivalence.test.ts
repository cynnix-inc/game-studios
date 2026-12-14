import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { DIFFICULTIES, type FreePlayPackV1 } from '@cynnix-studios/sudoku-core';
import { checkExistingPuzzles, loadClassicIndex } from '../../../scripts/check-puzzle-equivalence';

// Use real boards but no generated Daily files, so these run on a clean checkout.
const src = resolve(__dirname, '../../../apps/sudoku/src/freeplayPacks/bundled');
const pack = (d: string): FreePlayPackV1 =>
  JSON.parse(readFileSync(join(src, d + '.json'), 'utf8'));
const novice = pack('novice');
const rotate = (grid: number[]) =>
  grid
    .slice()
    .reverse()
    .map((v) => (v ? 10 - v : 0));
const current = novice.puzzles[1]!;
const retired = novice.puzzles[2]!;
const daily = novice.puzzles[3]!;

let root: string;
const publicDir = 'public/puzzles';
function write(file: string, value: unknown) {
  const fullPath = join(root, file);
  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, JSON.stringify(value));
}

function writeDaily(boards: typeof novice.puzzles) {
  const entries = boards.map(({ puzzle, solution }, i) => {
    const date_key = '2026-07-0' + (6 + i);
    const url = `daily/${date_key}.json`;
    write(`${publicDir}/daily/${url}`, {
      schema_version: 1,
      date_key,
      difficulty: 'novice',
      puzzle,
      solution,
    });
    return { date_key, url };
  });
  write(`${publicDir}/daily/manifest.json`, { schema_version: 1, entries });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sudoku-equivalence-'));
  const packs = Object.fromEntries(
    DIFFICULTIES.map((d) => {
      const source = pack(d);
      const url = `current/${d}.json`;
      write(`src/freeplayPacks/bundled/${d}.json`, {
        ...source,
        puzzles: source.puzzles.slice(0, 1),
      });
      write(`${publicDir}/freeplay/${url}`, {
        ...source,
        version: 'current',
        puzzles: source.puzzles.slice(1, 2),
      });
      return [d, { version: 'current', url }];
    }),
  );
  write(`${publicDir}/freeplay/manifest.json`, { schema_version: 1, packs });
  write(`${publicDir}/freeplay/old/novice.json`, {
    ...novice,
    version: 'old',
    puzzles: [current, retired],
  });
  writeDaily([daily]);
});

afterEach(() => {
  if (dirname(root) !== resolve(tmpdir())) throw new Error('Unexpected fixture directory');
  rmSync(root, { recursive: true });
});

test('retained IDs count once and retired boards stay reserved', async () => {
  const result = await checkExistingPuzzles(root, true);
  expect(result).toEqual({ daily: 1, classic: 13, signatures: 14 });
  const file = join(root, publicDir, 'classic-signatures.json');
  const original = readFileSync(file, 'utf8');
  expect(JSON.parse(original)).toHaveLength(14);
  writeDaily([{ ...retired, puzzle: rotate(retired.puzzle), solution: rotate(retired.solution) }]);
  await expect(checkExistingPuzzles(root, true)).rejects.toThrow(/Daily 2026-07-06.*old/);
  expect(readFileSync(file, 'utf8')).toBe(original);
});

test('rejects Daily copies of another date and of current Classic boards', async () => {
  writeDaily([daily, { ...daily, puzzle: rotate(daily.puzzle), solution: rotate(daily.solution) }]);
  await expect(checkExistingPuzzles(root)).rejects.toThrow(/Daily 2026-07-07.*Daily 2026-07-06/);
  writeDaily([current]);
  await expect(checkExistingPuzzles(root)).rejects.toThrow(/Daily 2026-07-06.*current/);
});

test('rejects changed IDs, duplicate active IDs, and disguised boards under new IDs', async () => {
  write(`${publicDir}/freeplay/old/novice.json`, {
    ...novice,
    version: 'old',
    puzzles: [{ ...retired, puzzle_id: current.puzzle_id }],
  });
  await expect(loadClassicIndex(root)).rejects.toThrow(/changed Classic ID/);
  write(`${publicDir}/freeplay/current/novice.json`, {
    ...novice,
    version: 'current',
    puzzles: [current, current],
  });
  await expect(loadClassicIndex(root)).rejects.toThrow(/Duplicate or changed Classic ID/);
  write(`${publicDir}/freeplay/current/novice.json`, {
    ...novice,
    version: 'current',
    puzzles: [
      current,
      { puzzle_id: 'copy', puzzle: rotate(current.puzzle), solution: rotate(current.solution) },
    ],
  });
  await expect(loadClassicIndex(root)).rejects.toThrow(/Duplicate puzzle.*copy/);
});
