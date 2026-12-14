import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createHash } from 'node:crypto';

import {
  KILLER_DIFFICULTIES,
  assertKillerPack,
  assertKillerPuzzleContract,
  cageSizeHistogram,
  generateKillerPuzzle,
  givensForKillerDifficulty,
  maxCageSizeForDifficulty,
  minCageSizeForDifficulty,
  type Difficulty,
  type KillerPackV1,
} from '../packages/sudoku-core/src/index';

/**
 * Builds the bundled Killer packs.
 *
 * Run from the repo root (corepack is broken on this machine — see CLAUDE.md):
 *
 *   ./node_modules/.bin/tsx scripts/generate-killer-packs.ts
 *   ./node_modules/.bin/tsx scripts/generate-killer-packs.ts --refill=killer-v1
 *
 * Web refills use a new version for each release. The app pins the verified
 * file hashes, so a broken download never forces a cage search on the UI thread.
 *
 * Killer uses prepared packs like Classic. Harder cages can take seconds per board because
 * many random layouts have multiple solutions and have to be discarded.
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
 * Each candidate uses the seed `<namespace>:<difficulty>:<n>` starting at zero.
 * IDs follow accepted puzzles in order, so increasing the count preserves existing boards.
 */

type Args = {
  count: number;
  outDir: string;
  version: string;
  seedNamespace: string;
  tiers: readonly Difficulty[];
  refill: boolean;
};

function parseArgs(argv: readonly string[]): Args {
  const get = (name: string): string | undefined => {
    const hit = argv.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : undefined;
  };
  const tiersRaw = get('tiers');
  const refill = get('refill');
  if (refill !== undefined && (!/^[a-z0-9][a-z0-9_-]*$/.test(refill) || tiersRaw)) {
    throw new Error('Use --refill=<version> with all six difficulties');
  }
  const count = Number(get('count') ?? (refill ? 20 : 40));
  if (!Number.isSafeInteger(count) || count < 1 || count > 500)
    throw new Error('Invalid puzzle count');
  const tiers = tiersRaw
    ? (tiersRaw
        .split(',')
        .filter((t) => (KILLER_DIFFICULTIES as readonly string[]).includes(t)) as Difficulty[])
    : KILLER_DIFFICULTIES;
  return {
    count,
    outDir: refill
      ? 'apps/sudoku/public/puzzles/killer/' + refill
      : (get('out') ?? 'apps/sudoku/src/killerPacks/bundled'),
    version: refill ?? get('version') ?? 'bundled-v4',
    seedNamespace: refill ?? get('seedNamespace') ?? 'killer-pack',
    refill: !!refill,
    tiers,
  };
}

/** Only publish the index once every level has passed the same quality gate. */
export async function publishKillerRefill(packs: KillerPackV1[], version: string, count: number) {
  const root = path.resolve(__dirname, '../apps/sudoku');
  const output = path.join(root, 'public/puzzles/killer', version);
  const hashes: Record<string, string> = {};
  const seen = new Set<string>();
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(version)) throw new Error('Invalid refill version');
  await fs.mkdir(output, { recursive: true });
  for (const d of KILLER_DIFFICULTIES) {
    const starter = assertKillerPack(
      JSON.parse(
        await fs.readFile(path.join(root, 'src/killerPacks/bundled', d + '.json'), 'utf8'),
      ),
    );
    for (const p of starter.puzzles) seen.add(p.solution.join(''));
  }
  for (const d of KILLER_DIFFICULTIES) {
    const file = d + '.json';
    const pack = assertKillerPack(packs.find((p) => p.difficulty === d));
    if (pack.difficulty !== d || pack.version !== version || pack.puzzles.length !== count) {
      throw new Error('Incomplete or incorrect Killer pack: ' + file);
    }
    for (const [i, p] of pack.puzzles.entries()) {
      const key = p.solution.join('');
      if (seen.has(key) || p.puzzle.filter(Boolean).length !== givensForKillerDifficulty(d)) {
        throw new Error('Duplicate or incorrect Killer puzzle: ' + p.puzzle_id);
      }
      assertKillerPuzzleContract(p.solution, p.cages, p.puzzle);
      seen.add(key);
      p.puzzle_id = 'killer:' + version + ':' + d + ':' + (i + 1);
    }
    const body = JSON.stringify(pack);
    const target = path.join(output, file);
    try {
      await fs.writeFile(target, body, { flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if ((await fs.readFile(target, 'utf8')) !== body)
        throw new Error('Choose a new Killer refill version');
    }
    hashes[d] = createHash('sha256').update(body).digest('hex');
  }
  await fs.writeFile(
    path.join(root, 'src/killerPacks/refills.json'),
    JSON.stringify({ version, hashes }, null, 2) + '\n',
  );
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const repoRoot = path.resolve(__dirname, '..');
  const outDir = path.resolve(repoRoot, args.outDir);
  const refills: KillerPackV1[] = [];
  await fs.mkdir(outDir, { recursive: true });

  for (const difficulty of args.tiers) {
    const started = Date.now();
    const puzzles: KillerPackV1['puzzles'] = [];
    const solutions = new Set<string>();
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

      // Ultimate starts with no given digits. Compare the unique solutions instead.
      const solutionKey = generated.solution.join('');
      if (solutions.has(solutionKey)) {
        rejected += 1;
        continue;
      }
      solutions.add(solutionKey);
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

    if (args.refill) refills.push(pack);
    else
      await fs.writeFile(
        path.join(outDir, difficulty + '.json'),
        JSON.stringify(pack) + '\n',
        'utf8',
      );

    const givenCounts = puzzles.map((p) => p.puzzle.filter((v) => v !== 0).length);
    const cageCounts = puzzles.map((p) => p.cages.length);
    const meanSize =
      puzzles.reduce((acc, p) => {
        const hist = cageSizeHistogram(p.cages);
        const total = hist.reduce((a, b) => a + b, 0);
        return acc + hist.reduce((s, cnt, size) => s + cnt * size, 0) / total;
      }, 0) / puzzles.length;

    console.log(
      `${difficulty.padEnd(9)} ${puzzles.length} puzzles  cages ${Math.min(...cageCounts)}-${Math.max(...cageCounts)}  ` +
        `mean cage ${meanSize.toFixed(2)}  sizes ${minCageSizeForDifficulty(difficulty)}-${maxCageSizeForDifficulty(difficulty)}  ` +
        `givens ${Math.min(...givenCounts)}-${Math.max(...givenCounts)}  ` +
        `rejected ${rejected}  ${Math.round((Date.now() - started) / 1000)}s`,
    );
  }
  if (args.refill) await publishKillerRefill(refills, args.version, args.count);
}

if (require.main === module)
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
