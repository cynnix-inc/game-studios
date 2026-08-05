import fs from 'node:fs/promises';
import path from 'node:path';

// Note: this is a repo build script; we import directly from the workspace source to avoid
// depending on package install/linking at the repo root.
import {
  assertPuzzleSolutionContract,
  generateContractGated,
  generateRatedFreePlay,
  generateUnique,
  getDailyDifficultyForDateKey,
  rate,
  seedForDateKey,
  tierRank,
  TIER_SIGNATURE_TECHNIQUES,
  TIERS_WITH_CERTIFIABLE_SIGNATURE,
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
    // v2 is the shipping policy (honest, technique-certified difficulty). Pass
    // --policyVersion v1 to reproduce the retired singles-gated pipeline.
    policyVersion: 'v2',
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
 * v1 (RETIRED, kept reproducible): deterministic per-date puzzle from the
 * singles-only contract-gated generator. Its difficulty label came from the
 * schedule alone and was never verified against the puzzle, so a "expert" day
 * usually shipped a puzzle a beginner could finish with singles. Selected only
 * by an explicit `--policyVersion v1`.
 */
function generatePuzzleForDateKeyV1(dateKey: string, difficulty: Difficulty, policyVersion: string): GeneratedPuzzle {
  const seed = seedForDateKey({ dateKey, policyVersion });
  try {
    return generateContractGated(difficulty, { seed, maxAttempts: 50 });
  } catch {
    return generateUnique(difficulty, { seed, maxAttempts: 200 });
  }
}

/**
 * v2 attempt budgets — fresh solution grids the rated generator may dig per
 * round. These are pinned HERE, as fixed constants, rather than inherited from
 * `generatorRated`'s defaults, because the budget is part of what makes a date's
 * puzzle reproducible: change the budget and some dates land on a different
 * puzzle. They currently match the engine's measured defaults; if the engine
 * retunes its Free Play defaults, the daily pipeline deliberately does not move
 * with it.
 */
const V2_ATTEMPTS_PER_ROUND: Readonly<Record<Difficulty, number>> = {
  novice: 12,
  skilled: 32,
  advanced: 384,
  expert: 512,
  fiendish: 96,
  ultimate: 512,
};

/**
 * How many deterministic seed rounds a single date may burn before the build
 * fails. A round is a complete `generateRatedFreePlay` budget, so this is a very
 * generous ceiling: measured retry counts are 1 round for most dates and 2-3 for
 * the occasional stubborn Expert. Hitting 50 means the tier has become
 * uncertifiable, which must fail the build loudly rather than ship a lie.
 */
const V2_MAX_ROUNDS = 50;

/**
 * Independent honesty check, run on the PUZZLE ALONE.
 *
 * The generator already gates internally, but re-rating from the finished board
 * is what makes the shipped label a claim about the puzzle rather than a claim
 * about the process that produced it. Uncapped on purpose: a capped rating can
 * only tell us the puzzle is no harder than the cap, and we need to know it is
 * not harder than its label either.
 */
function certifiesAt(puzzle: ReadonlyArray<number>, difficulty: Difficulty): boolean {
  const rating = rate(puzzle, { checkUniqueness: true });

  if (TIERS_WITH_CERTIFIABLE_SIGNATURE.includes(difficulty)) {
    // Solved end to end inside the tier, AND the tier's signature technique was
    // actually required — otherwise it is an easier puzzle wearing the label.
    if (!rating.ok || rating.tier !== difficulty) return false;
    const signatures = TIER_SIGNATURE_TECHNIQUES[difficulty];
    return rating.techniquesUsed.some((id) => signatures.has(id));
  }

  // Tier whose signature this engine cannot certify: the honest claim is a
  // floor — "needs something at least this hard" — never an exact match.
  return rating.reason === 'beyond_implemented_techniques' && tierRank(rating.tierFloor) <= tierRank(difficulty);
}

export type DailyGenerationResult = {
  generated: GeneratedPuzzle;
  /** Deterministic seed rounds consumed; 1 means it certified first try. */
  rounds: number;
};

/**
 * v2 (SHIPPING): deterministic per-date puzzle that is CERTIFIED at the
 * difficulty the schedule assigned it.
 *
 * Determinism: the seed string is derived from `seedForDateKey(dateKey,
 * policyVersion)` — the same input the v1 pipeline used — plus the round index,
 * so a date always walks the same sequence of candidate puzzles on every machine
 * and every rebuild. Nothing here reads the clock, `Math.random`, or any
 * machine-dependent budget: the only knobs are the fixed constants above.
 *
 * Honesty: a round is accepted only when the generator's own gate passed AND an
 * independent uncapped re-rating of the finished puzzle agrees it is exactly
 * this tier. Otherwise we advance the round counter and dig again. If no round
 * certifies, the build fails; a mislabelled puzzle is never written.
 */
function generatePuzzleForDateKeyV2(
  dateKey: string,
  difficulty: Difficulty,
  policyVersion: string,
): DailyGenerationResult {
  const baseSeed = seedForDateKey({ dateKey, policyVersion });

  for (let round = 0; round < V2_MAX_ROUNDS; round++) {
    // Namespaced away from Free Play's seed space so a daily and a Free Play
    // pack puzzle can never collide on the same board.
    const seedString = `daily:${policyVersion}:${dateKey}:${(baseSeed >>> 0).toString(36)}:r${round}`;
    const candidate = generateRatedFreePlay(difficulty, {
      seedString,
      maxAttempts: V2_ATTEMPTS_PER_ROUND[difficulty],
    });

    if (candidate.tierGateSatisfied && certifiesAt(candidate.puzzle, difficulty)) {
      return { generated: candidate, rounds: round + 1 };
    }
  }

  throw new Error(
    `[daily-static] ${dateKey}: no ${difficulty} puzzle certified in ${V2_MAX_ROUNDS} deterministic rounds. ` +
      'Refusing to ship a puzzle that does not match its label.',
  );
}

function generatePuzzleForDateKey(
  dateKey: string,
  difficulty: Difficulty,
  policyVersion: string,
): DailyGenerationResult {
  if (policyVersion === 'v1') {
    return { generated: generatePuzzleForDateKeyV1(dateKey, difficulty, policyVersion), rounds: 1 };
  }
  return generatePuzzleForDateKeyV2(dateKey, difficulty, policyVersion);
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.outDir) {
    // eslint-disable-next-line no-console
    console.error(
      'Usage: tsx scripts/generate-daily-static.ts --out <dir> [--daysPast N] [--daysFuture N] [--policyVersion v2]',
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
  const tierCounts = new Map<Difficulty, number>();
  const tierMs = new Map<Difficulty, number>();
  const retried: Array<{ dateKey: string; difficulty: Difficulty; rounds: number }> = [];
  for (const dateKey of keys) {
    const difficulty = difficultyForDateKey(dateKey, args.policyVersion);
    const dateStartMs = Date.now();
    const { generated, rounds } = generatePuzzleForDateKey(dateKey, difficulty, args.policyVersion);
    const puzzle = Array.from(generated.puzzle);
    const solution = Array.from(generated.solution);

    tierCounts.set(difficulty, (tierCounts.get(difficulty) ?? 0) + 1);
    tierMs.set(difficulty, (tierMs.get(difficulty) ?? 0) + (Date.now() - dateStartMs));
    if (rounds > 1) retried.push({ dateKey, difficulty, rounds });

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

  /* eslint-disable no-console */
  console.log(
    `[daily-static] wrote ${keys.length} payloads + manifest to ${outDir} (policy=${args.policyVersion}, generation=${genElapsedMs}ms)`,
  );
  const tierSummary = Array.from(tierCounts.entries())
    .map(([tier, count]) => `${tier}=${count} (${tierMs.get(tier) ?? 0}ms)`)
    .join(', ');
  console.log(`[daily-static] tiers: ${tierSummary}`);
  if (args.policyVersion !== 'v1') {
    console.log(
      `[daily-static] certification: ${keys.length - retried.length}/${keys.length} dates certified on round 1` +
        (retried.length > 0
          ? `; retried: ${retried.map((r) => `${r.dateKey}/${r.difficulty}=${r.rounds}`).join(', ')}`
          : ''),
    );
  }
  /* eslint-enable no-console */
}

void main();


