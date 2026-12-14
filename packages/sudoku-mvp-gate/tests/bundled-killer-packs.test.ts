import fs from 'node:fs/promises';
import path from 'node:path';

import { assertKillerPack, assertKillerPuzzleContract } from '@cynnix-studios/sudoku-core';

/**
 * The Killer equivalent of `bundled-packs-uniqueness.test.ts`.
 *
 * Starting a game should never require a search for a new layout. Both starter and
 * downloadable packs must have legal cages and exactly one solution from the cages alone.
 * Check the actual files even if someone has edited them since they were generated.
 */
describe('bundled Killer packs (quality gate)', () => {
  // Proving uniqueness on cage layouts is the expensive part; keep CI stable.
  jest.setTimeout(300_000);

  test.each(['bundled', 'downloadable'])(
    'every %s Killer puzzle is a legal, uniquely-solvable cage layout',
    async (source) => {
      const repoRoot = path.resolve(__dirname, '../../..');
      const app = path.join(repoRoot, 'apps/sudoku');
      const { version } = JSON.parse(
        await fs.readFile(path.join(app, 'src/killerPacks/refills.json'), 'utf8'),
      );
      const directory =
        source === 'bundled'
          ? path.join(app, 'src/killerPacks/bundled')
          : path.join(app, 'public/puzzles/killer', version);

      const entries = await fs.readdir(directory);
      const jsonFiles = entries.filter((f) => f.endsWith('.json'));
      expect(jsonFiles.sort()).toEqual([
        'advanced.json',
        'expert.json',
        'fiendish.json',
        'novice.json',
        'skilled.json',
        'ultimate.json',
      ]);

      const failures: string[] = [];
      let checked = 0;

      for (const file of jsonFiles) {
        const raw = await fs.readFile(path.join(directory, file), 'utf8');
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
        throw new Error(`${source} Killer pack violations:\n- ${failures.join('\n- ')}`);
      }
      expect(checked).toBeGreaterThan(0);
    },
  );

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
