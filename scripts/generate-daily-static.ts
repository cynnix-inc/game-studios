import fs from 'node:fs/promises';
import path from 'node:path';

// Note: this is a repo build script; we import directly from the workspace source to avoid
// depending on package install/linking at the repo root.
import {
  assertPuzzleSolutionContract,
  generateContractGated,
  generateUnique,
  getDailyDifficultyForDateKey,
  seedForDateKey,
  type Difficulty,
  type GeneratedPuzzle,
} from '../packages/sudoku-core/src/index';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatUtcDateKey(d: Date): string {
  const y = d.getUTCFullYear();
  const m = pad2(d.getUTCMonth() + 1);
  const day = pad2(d.getUTCDate());
  return `${y}-${m}-${day}`;
}

function addUtcDays(d: Date, deltaDays: number): Date {
  const next = new Date(d.getTime());
  next.setUTCDate(next.getUTCDate() + deltaDays);
  return next;
}

function parseArgs(argv: string[]) {
  const out: { outDir: string | null; daysPast: number; daysFuture: number; policyVersion: string } = {
    outDir: null,
    daysPast: 30,
    daysFuture: 365,
    policyVersion: 'v1',
  };

  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' || a === '--outDir') {
      out.outDir = argv[++i] ?? null;
      continue;
    }
    if (a === '--daysPast') {
      out.daysPast = Number(argv[++i] ?? out.daysPast);
      continue;
    }
    if (a === '--daysFuture') {
      out.daysFuture = Number(argv[++i] ?? out.daysFuture);
      continue;
    }
    if (a === '--policyVersion') {
      out.policyVersion = String(argv[++i] ?? out.policyVersion);
      continue;
    }
  }
  return out;
}

function difficultyForDateKey(dateKey: string, policyVersion: string): Difficulty {
  return getDailyDifficultyForDateKey({ dateKey, policyVersion });
}

/**
 * Deterministic per-date puzzle: the seed is derived from policyVersion + dateKey,
 * so a given date always produces the same puzzle for all users and rebuilds.
 * Prefer the contract-gated generator (singles-solvable + unique solution); fall back
 * to the uniqueness-only generator on the rare deterministic dead-end.
 */
function generatePuzzleForDateKey(dateKey: string, difficulty: Difficulty, policyVersion: string): GeneratedPuzzle {
  const seed = seedForDateKey({ dateKey, policyVersion });
  try {
    return generateContractGated(difficulty, { seed, maxAttempts: 50 });
  } catch {
    return generateUnique(difficulty, { seed, maxAttempts: 200 });
  }
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.outDir) {
    // eslint-disable-next-line no-console
    console.error(
      'Usage: tsx scripts/generate-daily-static.ts --out <dir> [--daysPast N] [--daysFuture N] [--policyVersion v1]',
    );
    process.exit(2);
  }

  const outDir = path.resolve(process.cwd(), args.outDir);
  const dailyDir = path.join(outDir, 'daily');
  await fs.mkdir(dailyDir, { recursive: true });

  const today = new Date();
  const todayKey = formatUtcDateKey(today);

  const past = Math.max(0, Math.floor(args.daysPast));
  const future = Math.max(0, Math.floor(args.daysFuture));

  const keys: string[] = [];
  for (let i = past; i >= 1; i--) keys.push(formatUtcDateKey(addUtcDays(today, -i)));
  keys.push(todayKey);
  for (let i = 1; i <= future; i++) keys.push(formatUtcDateKey(addUtcDays(today, i)));

  // Payloads: one distinct, deterministic, unique-solution puzzle per date.
  const genStartMs = Date.now();
  const seenPuzzles = new Set<string>();
  for (const dateKey of keys) {
    const difficulty = difficultyForDateKey(dateKey, args.policyVersion);
    const generated = generatePuzzleForDateKey(dateKey, difficulty, args.policyVersion);
    const puzzle = Array.from(generated.puzzle);
    const solution = Array.from(generated.solution);

    // Quality gate before writing (matches the runtime assertDailyPayload contract).
    assertPuzzleSolutionContract(puzzle, solution);

    const puzzleId = puzzle.join('');
    if (seenPuzzles.has(puzzleId)) {
      throw new Error(`[daily-static] duplicate puzzle generated for ${dateKey}`);
    }
    seenPuzzles.add(puzzleId);

    const payload = {
      schema_version: 1,
      date_key: dateKey,
      difficulty,
      puzzle,
      solution,
    };
    await fs.writeFile(path.join(dailyDir, `${dateKey}.json`), JSON.stringify(payload));
  }
  const genElapsedMs = Date.now() - genStartMs;

  const manifest = {
    schema_version: 1,
    entries: keys.map((k) => ({ date_key: k, url: `daily/${k}.json` })),
  };
  await fs.writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest));

  // eslint-disable-next-line no-console
  console.log(
    `[daily-static] wrote ${keys.length} payloads + manifest to ${outDir} (policy=${args.policyVersion}, generation=${genElapsedMs}ms)`,
  );
}

void main();


