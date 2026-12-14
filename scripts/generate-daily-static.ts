import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { loadClassicIndex, writeClassicSignatures } from './check-puzzle-equivalence';
import { PuzzleEquivalenceIndex } from '../packages/sudoku-core/src/engine/puzzleEquivalence';

// Note: this is a repo build script; we import directly from the workspace source to avoid
// depending on package install/linking at the repo root.
import { EARLIEST_DAILY_UTC_DATE, getArchiveDateKeys, shiftUtcDateKey } from '../apps/sudoku/src/services/dailyCalendarModel';
import {
  assertDailyManifest,
  assertDailyPayload,
  assertPuzzleSolutionContract,
  generateContractGated,
  generateRatedFreePlay,
  generateUnique,
  getDailyDifficultyForDateKey,
  nowUtcDateKey,
  rate,
  seedForDateKey,
  tierRank,
  TIER_SIGNATURE_TECHNIQUES,
  TIERS_WITH_CERTIFIABLE_SIGNATURE,
  type Difficulty,
  type DailyManifestEntry,
  type GeneratedPuzzle,
} from '../packages/sudoku-core/src/index';

export function parseDailyArgs(argv: string[]) {
  const out: { outDir: string | null; daysPast: number | null; daysFuture: number; policyVersion: string } = {
    outDir: null,
    daysPast: null,
    daysFuture: 370,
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
      out.daysPast = Number(argv[++i]);
      continue;
    }
    if (a === '--daysFuture') {
      out.daysFuture = Number(argv[++i]);
      continue;
    }
    if (a === '--policyVersion') {
      out.policyVersion = String(argv[++i] ?? out.policyVersion);
      continue;
    }
  }
  for (const value of [out.daysPast, out.daysFuture]) {
    if (value != null && (!Number.isSafeInteger(value) || value < 0)) throw new Error('Expected a non-negative day count');
  }
  if (out.policyVersion !== 'v1' && out.policyVersion !== 'v2') throw new Error('Unknown daily policy');
  return out;
}

// Release exports use the full calendar. The offline cache has a separate 30-day window.
// Keep --daysPast for small diagnostic runs in a separate directory and the retired v1 pipeline.
export function dailyPublicationKeys(
  todayKey: string,
  args: ReturnType<typeof parseDailyArgs>,
  previous: readonly string[] = [],
): string[] {
  const past = args.daysPast ?? 30;
  const keys =
    args.daysPast == null && args.policyVersion === 'v2'
      ? getArchiveDateKeys(shiftUtcDateKey(todayKey, args.daysFuture)).reverse()
      : Array.from({ length: past + 1 + args.daysFuture }, (_, i) => shiftUtcDateKey(todayKey, i - past));

  const next = new Set(keys);
  const missing = previous.find((key) => !next.has(key));
  if (missing) throw new Error(`[daily-static] Refusing to drop an indexed date: ${missing}`);
  return keys;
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
    // Separate seeds help avoid collisions. Only comparing the finished boards
    // can rule out repeats, including those disguised by symmetry.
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

// Concatenated JSON bytes in UTC order, verified against all 408 public files,
// including July 6–12 which the old rolling manifest accidentally dropped.
const publishedThrough = '2027-08-17';
const publishedHash = '87b1c92579425f6fea4782292fcdda9a74464f03d4cb195c98b2472d2dae2446';

/** Upgrade the index of an existing v2 export without writing any puzzle files. */
export async function refreshDailyLevels(outDir: string) {
  const manifestPath = path.join(outDir, 'manifest.json');
  const manifest = assertDailyManifest(JSON.parse(await fs.readFile(manifestPath, 'utf8')));
  const archiveHash = createHash('sha256');
  const { index } = await loadClassicIndex();
  let expected = EARLIEST_DAILY_UTC_DATE;
  for (const entry of manifest.entries) {
    if (entry.date_key !== expected || entry.url !== `daily/${expected}.json`) {
      throw new Error(`[daily-static] Expected a complete v2 archive at ${expected}`);
    }
    const bytes = await fs.readFile(path.join(outDir, entry.url));
    if (expected <= publishedThrough) archiveHash.update(bytes);
    if (entry.sha256 != null && createHash('sha256').update(bytes).digest('hex') !== entry.sha256) {
      throw new Error(`[daily-static] Puzzle hash mismatch for ${expected}`);
    }
    const payload = assertDailyPayload(JSON.parse(bytes.toString('utf8')));
    if (payload.date_key !== expected ||
      payload.difficulty !== difficultyForDateKey(expected, 'v2') || !certifiesAt(payload.puzzle, payload.difficulty)) {
      throw new Error(`[daily-static] Puzzle failed verification for ${expected}`);
    }
    index.add(`Daily ${expected}`, payload.puzzle);
    entry.difficulty = payload.difficulty;
    expected = shiftUtcDateKey(expected, 1);
  }
  if (expected <= publishedThrough || archiveHash.digest('hex') !== publishedHash) {
    throw new Error(`[daily-static] Existing puzzles differ from the published archive through ${publishedThrough}`);
  }
  await writeClassicSignatures(index, outDir);
  await fs.writeFile(manifestPath, JSON.stringify(manifest));
  console.log(`[daily-static] verified and indexed ${manifest.entries.length} existing levels in ${outDir}`);
}

async function main() {
  const args = parseDailyArgs(process.argv);
  if (!args.outDir) {
    console.error(
      'Usage: tsx scripts/generate-daily-static.ts --out <dir> [--refreshLevels | --daysPast N --daysFuture N --policyVersion v2]',
    );
    process.exit(2);
  }

  const outDir = path.resolve(process.cwd(), args.outDir);
  if (process.argv.includes('--refreshLevels')) return refreshDailyLevels(outDir);
  const dailyDir = path.join(outDir, 'daily');
  await fs.mkdir(dailyDir, { recursive: true });

  const manifestPath = path.join(outDir, 'manifest.json');
  const previous = (await fs.readdir(outDir)).includes('manifest.json')
    ? assertDailyManifest(JSON.parse(await fs.readFile(manifestPath, 'utf8'))).entries.map((e) => e.date_key)
    : [];
  const keys = dailyPublicationKeys(nowUtcDateKey(), args, previous);
  const fullArchive = args.daysPast == null && args.policyVersion === 'v2';

  const archiveHash = createHash('sha256');
  const additions = new Map<string, string>();
  const existing = new Set(await fs.readdir(dailyDir));
  const entries: DailyManifestEntry[] = [];

  // Payloads: one distinct, deterministic, unique-solution puzzle per date.
  const genStartMs = Date.now();
  const index = fullArchive ? (await loadClassicIndex()).index : new PuzzleEquivalenceIndex();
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

    index.add(`Daily ${dateKey}`, puzzle);

    const payload = {
      schema_version: 1,
      date_key: dateKey,
      difficulty,
      puzzle,
      solution,
    };
    const bytes = JSON.stringify(payload);
    if (dateKey <= publishedThrough) archiveHash.update(bytes);
    const filename = `${dateKey}.json`;
    const filepath = path.join(dailyDir, filename);
    if (existing.has(filename)) {
      if ((await fs.readFile(filepath, 'utf8')) !== bytes) {
        throw new Error(`[daily-static] Refusing to replace a different puzzle for ${dateKey}`);
      }
    } else {
      additions.set(filepath, bytes);
    }
    entries.push({ date_key: dateKey, url: `daily/${filename}`, difficulty: payload.difficulty });
  }
  if (fullArchive && keys.includes(publishedThrough) && archiveHash.digest('hex') !== publishedHash) {
    throw new Error(`[daily-static] Generated puzzles differ from the published archive through ${publishedThrough}`);
  }
  if (fullArchive) await writeClassicSignatures(index, outDir);
  for (const [filepath, bytes] of additions) await fs.writeFile(filepath, bytes, { flag: 'wx' });
  const genElapsedMs = Date.now() - genStartMs;

  const manifest = {
    schema_version: 1,
    entries,
  };
  await fs.writeFile(manifestPath, JSON.stringify(manifest));

  console.log(
    `[daily-static] indexed ${keys.length} payloads (${additions.size} new) in ${outDir} (policy=${args.policyVersion}, generation=${genElapsedMs}ms)`,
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
}

if (require.main === module) void main();


