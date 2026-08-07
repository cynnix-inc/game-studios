import fs from 'node:fs/promises';
import path from 'node:path';

import { assertKillerPack, assertKillerPuzzleContract } from '@cynnix-studios/sudoku-core';

/**
 * The Killer equivalent of `bundled-packs-uniqueness.test.ts`.
 *
 * Killer ships as pre-generated packs because it cannot generate on the device fast enough (see
 * `killerPacksValidation.ts`). That trade makes this gate load-bearing in a way it is not for a
 * variant that generates live: the shipped JSON is the only thing standing between a player and
 * the puzzle, and a data file can be hand-edited, truncated, or rewritten by a future change to
 * the generator. So every claim is re-derived from the bytes — legal cage partition, sums that
 * match the stated solution, and exactly one solution from the cages alone.
 */
describe('bundled Killer packs (quality gate)', () => {
  // Proving uniqueness on cage layouts is the expensive part; keep CI stable.
  jest.setTimeout(300_000);

  test('every bundled Killer puzzle is a legal, uniquely-solvable cage layout', async () => {
    const repoRoot = path.resolve(__dirname, '../../..');
    const bundledDir = path.join(repoRoot, 'apps/sudoku/src/killerPacks/bundled');

    const entries = await fs.readdir(bundledDir);
    const jsonFiles = entries.filter((f) => f.endsWith('.json'));
    expect(jsonFiles.length).toBeGreaterThan(0);

    const failures: string[] = [];
    let checked = 0;

    for (const file of jsonFiles) {
      const raw = await fs.readFile(path.join(bundledDir, file), 'utf8');
      const pack = assertKillerPack(JSON.parse(raw) as unknown);

      // The filename has to agree with the tier inside, or the app would serve a pack under a
      // label the file does not carry.
      expect(`${pack.difficulty}.json`).toBe(file);

      for (const p of pack.puzzles) {
        checked += 1;
        try {
          assertKillerPuzzleContract(p.solution, p.cages, p.puzzle);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          failures.push(`${file} :: ${p.puzzle_id} :: ${msg}`);
        }
      }
    }

    if (failures.length) {
      throw new Error(`Bundled Killer pack violations:\n- ${failures.join('\n- ')}`);
    }
    expect(checked).toBeGreaterThan(0);
  });

  test('every tier ships a pack, and puzzle ids are unique within it', async () => {
    const repoRoot = path.resolve(__dirname, '../../..');
    const bundledDir = path.join(repoRoot, 'apps/sudoku/src/killerPacks/bundled');
    const entries = (await fs.readdir(bundledDir)).filter((f) => f.endsWith('.json'));

    // A missing tier would mean the app offering a difficulty it cannot serve.
    for (const tier of ['novice', 'skilled', 'advanced', 'expert', 'fiendish', 'ultimate']) {
      expect(entries).toContain(`${tier}.json`);
    }

    for (const file of entries) {
      const raw = await fs.readFile(path.join(bundledDir, file), 'utf8');
      const pack = assertKillerPack(JSON.parse(raw) as unknown);
      const ids = pack.puzzles.map((p) => p.puzzle_id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
