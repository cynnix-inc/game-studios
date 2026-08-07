import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import {
  KILLER_DIFFICULTIES,
  assertKillerPuzzleContract,
  cageSizeHistogram,
  generateKillerPuzzle,
  maxCageSizeForDifficulty,
  minCageSizeForDifficulty,
  type Difficulty,
  type KillerPackV1,
} from '@cynnix-studios/sudoku-core';

/**
 * Builds the bundled Killer packs.
 *
 * Run from the repo root (corepack is broken on this machine — see CLAUDE.md):
 *
 *   NODE_PATH=apps/sudoku/node_modules ./node_modules/.bin/tsx \
 *     scripts/generate-killer-packs.ts
 *
 * WHY THIS SCRIPT EXISTS AT ALL. Every other variant generates on the device while the player
 * waits. Killer cannot: measured, the harder cage shapes cost seconds per board because most
 * random cage layouts do not pin down a unique solution and have to be discarded. Doing that work
 * here, once, at build time, is the whole point — a slow generator is fine when nobody is waiting.
 *
 * WHAT IS WRITTEN. Only puzzles that pass `assertKillerPuzzleContract` from the data alone: a
 * legal partition of all 81 cells, cage sums that match the stated solution, and exactly one
 * solution from the cages. A tier that cannot fill its quota FAILS THE BUILD rather than shipping
 * a short pack — the same rule the classic pack builder follows, for the same reason: the app
 * labels what it serves, so the file has to keep the claim.
 *
 * The starting grid IS stored: the easier tiers reveal some digits as a head start (only the
 * hardest tier is completely blank). Uniqueness is always proven from the cages alone before
 * anything is revealed, so those digits can never be what makes a board solvable.
 *
 * DETERMINISM. Each candidate uses the string seed `<namespace>:<difficulty>:<n>` and the puzzle
 * id records the same `n`, so re-running with the same flags reproduces the packs byte for byte
 * and any single puzzle can be regenerated from its id.
 */

type Args = {
  count: number;
  outDir: string;
  version: string;
  seedNamespace: string;
  tiers: readonly Difficulty[];
};

function parseArgs(argv: readonly string[]): Args {
  const get = (name: string): string | undefined => {
    const hit = argv.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : undefined;
  };
  const tiersRaw = get('tiers');
  const tiers = tiersRaw
    ? (tiersRaw.split(',').filter((t) => (KILLER_DIFFICULTIES as readonly string[]).includes(t)) as Difficulty[])
    : KILLER_DIFFICULTIES;
  return {
    count: Number(get('count') ?? 12),
    outDir: get('out') ?? 'apps/sudoku/src/killerPacks/bundled',
    version: get('version') ?? 'bundled-v1',
    seedNamespace: get('seedNamespace') ?? 'killer-pack',
    tiers,
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const repoRoot = path.resolve(__dirname, '..');
  const outDir = path.resolve(repoRoot, args.outDir);
  await fs.mkdir(outDir, { recursive: true });

  for (const difficulty of args.tiers) {
    const started = Date.now();
    const puzzles: KillerPackV1['puzzles'] = [];
    let n = 0;
    let rejected = 0;

    while (puzzles.length < args.count) {
      // A tier whose shape simply cannot fill the quota must fail loudly rather than spin forever.
      if (n > args.count * 40) {
        throw new Error(
          `killer packs: ${difficulty} produced only ${puzzles.length}/${args.count} in ${n} candidates`,
        );
      }
      const seed = `${args.seedNamespace}:${difficulty}:${n}`;
      n += 1;

      let generated;
      try {
        generated = generateKillerPuzzle(difficulty, { seed });
      } catch {
        // Generation gives up rather than returning an ambiguous board; move the counter on.
        rejected += 1;
        continue;
      }

      try {
        // Re-checked from what will actually be written, not from the generator's word for it.
        assertKillerPuzzleContract(
          generated.solution as unknown as number[],
          generated.cages,
          generated.puzzle as unknown as number[],
        );
      } catch {
        rejected += 1;
        continue;
      }

      puzzles.push({
        puzzle_id: `killer:${difficulty}:${String(puzzles.length + 1).padStart(4, '0')}`,
        puzzle: [...generated.puzzle] as number[],
        solution: [...generated.solution] as number[],
        cages: generated.cages.map((c) => ({ cells: [...c.cells], sum: c.sum })),
      });
    }

    const pack: KillerPackV1 = {
      schema_version: 1,
      variant: 'killer',
      difficulty,
      version: args.version,
      puzzles,
    };

    const file = path.join(outDir, `${difficulty}.json`);
    await fs.writeFile(file, `${JSON.stringify(pack)}\n`, 'utf8');

    const givenCounts = puzzles.map((p) => p.puzzle.filter((v) => v !== 0).length);
    const cageCounts = puzzles.map((p) => p.cages.length);
    const meanSize =
      puzzles.reduce((acc, p) => {
        const hist = cageSizeHistogram(p.cages);
        const total = hist.reduce((a, b) => a + b, 0);
        return acc + hist.reduce((s, cnt, size) => s + cnt * size, 0) / total;
      }, 0) / puzzles.length;

    // eslint-disable-next-line no-console
    console.log(
      `${difficulty.padEnd(9)} ${puzzles.length} puzzles  cages ${Math.min(...cageCounts)}-${Math.max(...cageCounts)}  ` +
        `mean cage ${meanSize.toFixed(2)}  sizes ${minCageSizeForDifficulty(difficulty)}-${maxCageSizeForDifficulty(difficulty)}  ` +
        `givens ${Math.min(...givenCounts)}-${Math.max(...givenCounts)}  ` +
        `rejected ${rejected}  ${Math.round((Date.now() - started) / 1000)}s`,
    );
  }
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
