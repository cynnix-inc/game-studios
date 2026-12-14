import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import {
  assertFreePlayPack,
  assertPuzzleSolutionContract,
  createRng,
  generateRatedFreePlay,
  rate,
  TIER_SIGNATURE_TECHNIQUES,
  type Difficulty,
  type FreePlayPackPuzzleV1,
  type FreePlayPackV1,
  type RateResult,
} from '../packages/sudoku-core/src/index';

/**
 * Builds the bundled Free Play packs, or a fresh set of same-origin web refills.
 *
 * Run: `pnpm gen:freeplay-packs`. On a machine where corepack is broken (see
 * CLAUDE.md), the equivalent from the repo root is:
 *
 *   ./node_modules/.bin/tsx scripts/generate-freeplay-packs.ts
 *
 * For the public refill packs, append `--refill mix-v3 --count 80`. Use a new
 * version for each new set. It determines the seeds, IDs and cacheable URLs.
 * The manifest is switched only after all six packs pass the same checks as
 * bundled puzzles, so an interrupted run leaves the previous set usable.
 *
 * To keep every old board and ID, pass --extend <old pack directory>.
 * The first balanced release used these two runs, in order:
 *   --extend apps/sudoku/src/freeplayPacks/bundled --version mix-v1 --prefix mix-v1 --count 40
 *   --extend apps/sudoku/public/puzzles/freeplay/refill-v1 --refill mix-v1 --count 80
 * Both use the same seed stream. Refills skip anything already in the starter set.
 * The ALS-XZ update reorders Ultimate only. Extend the existing starter and
 * mix-v1 refill at their existing sizes with --difficulty ultimate --version
 * mix-v2 --prefix mix-v1. Write the refill to a new version directory before
 * switching its manifest entry. No puzzle ID, grid or solution changes.
 *
 * Every puzzle written here is certified by the technique solver at the pack's
 * own difficulty. That is the whole point of this script: the pack file says
 * `"difficulty": "expert"`, and the app labels what it serves with that word, so
 * a puzzle inside it that the engine cannot solve *as an Expert puzzle* would be
 * a claim the code does not keep.
 *
 * A candidate is only written when ALL of the following hold:
 *
 *   1. `generateRatedFreePlay` reports `tierGateSatisfied: true` — it hit the
 *      tier's allowed technique set AND used one of the tier's signature
 *      techniques.
 *   2. Re-rating the puzzle ON ITS OWN, with no tier cap and with no knowledge
 *      of how it was made, reproduces exactly that tier and signature. This is
 *      the check that matters: it is the same computation a player's device can
 *      run, so the pack's claim is verifiable from the pack alone.
 *   3. `assertPuzzleSolutionContract` passes — exactly one solution, and every
 *      given equals the solution cell.
 *   4. Proving that uniqueness costs the plain backtracking solver no more than
 *      `--maxSearchNodes` search nodes. See the block comment on `searchNodes`:
 *      this is a cost bound on everyone who re-verifies a pack, not a quality
 *      judgement, and it is counted in nodes rather than milliseconds so the
 *      build stays reproducible across machines.
 *
 * Anything else is dropped and the seed counter moves on. A tier that cannot
 * fill its quota fails the build rather than shipping a short or mislabelled
 * pack.
 *
 * Determinism: each candidate uses the string seed
 * `<seedNamespace>:<difficulty>:<n>`, and the puzzle id records the same `n`.
 * Re-running with the same flags reproduces the same packs byte for byte, and
 * any single puzzle can be regenerated from its id.
 *
 * Cost: `generateRatedFreePlay` already caps its internal rating at the
 * requested tier (`RateOptions.maxTier`), which is where the affordability comes
 * from — there is no maxTier flag for this script to pass. What this script
 * controls is `maxAttempts` (fresh solution grids dug per candidate), left at
 * the engine's measured per-tier defaults unless `--maxAttempts` is given.
 */

type Args = {
  outDir: string;
  extend?: string;
  count: number;
  version: string;
  prefix: string;
  /** Fresh solution grids per candidate. Undefined = engine's per-tier default. */
  maxAttempts: number | undefined;
  /** First seed index. The puzzle id records the index that produced it. */
  seedBase: number;
  /** Namespace for the deterministic string seed. Defaults to `version`. */
  seedNamespace: string | null;
  /** Safety stop: candidates tried per tier before the build gives up. */
  maxCandidates: number;
  /** Brute-force search-tree budget per puzzle (see `searchNodes`). 0 disables. */
  maxSearchNodes: number;
  difficulties: Difficulty[] | null;
  refill: boolean;
};

const ALL_DIFFICULTIES: readonly Difficulty[] = [
  'novice',
  'skilled',
  'advanced',
  'expert',
  'fiendish',
  'ultimate',
];

function clampInt(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  const x = Math.floor(n);
  return Math.max(min, Math.min(max, x));
}

function isDifficulty(x: string): x is Difficulty {
  return (ALL_DIFFICULTIES as readonly string[]).includes(x);
}

function parseArgs(argv: string[]): Args {
  const out: Args = {
    outDir: 'apps/sudoku/src/freeplayPacks/bundled',
    count: 40,
    version: 'bundled-v3',
    prefix: 'bundled-v3',
    maxAttempts: undefined,
    seedBase: 1,
    seedNamespace: null,
    maxCandidates: 1000,
    maxSearchNodes: 2_000,
    difficulties: null,
    refill: false,
  };

  let refillVersion: string | undefined;
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--extend') {
      const source = argv[++i];
      if (!source || source.startsWith('--')) throw new Error('--extend requires a pack directory');
      out.extend = source;
      continue;
    }
    if (a === '--refill') {
      refillVersion = argv[++i];
      if (!refillVersion || !/^[a-z0-9][a-z0-9_-]*$/i.test(refillVersion)) {
        throw new Error('--refill requires a version, for example refill-v1');
      }
      continue;
    }
    if (a === '--out' || a === '--outDir') {
      out.outDir = argv[++i] ?? out.outDir;
      continue;
    }
    if (a === '--count') {
      out.count = clampInt(Number(argv[++i]), 1, 500);
      continue;
    }
    if (a === '--version') {
      out.version = argv[++i] ?? out.version;
      continue;
    }
    if (a === '--prefix') {
      out.prefix = argv[++i] ?? out.prefix;
      continue;
    }
    if (a === '--maxAttempts') {
      out.maxAttempts = clampInt(Number(argv[++i]), 1, 512);
      continue;
    }
    if (a === '--seedBase') {
      out.seedBase = clampInt(Number(argv[++i]), 0, 0xffffffff);
      continue;
    }
    if (a === '--seedNamespace') {
      out.seedNamespace = argv[++i] ?? out.seedNamespace;
      continue;
    }
    if (a === '--maxCandidates') {
      out.maxCandidates = clampInt(Number(argv[++i]), 1, 100_000);
      continue;
    }
    if (a === '--maxSearchNodes') {
      out.maxSearchNodes = clampInt(Number(argv[++i]), 0, 10_000_000);
      continue;
    }
    if (a === '--difficulty') {
      const raw = argv[++i];
      if (raw) {
        if (!isDifficulty(raw)) throw new Error(`unknown difficulty: ${raw}`);
        out.difficulties = [...(out.difficulties ?? []), raw];
      }
      continue;
    }
  }

  if (refillVersion) {
    if (out.difficulties) throw new Error('A web refill must include all six difficulties.');
    out.refill = true;
    out.version = out.prefix = refillVersion;
    out.seedNamespace = refillVersion;
    out.outDir = path.join('apps/sudoku/public/puzzles/freeplay', refillVersion);
  }
  return out;
}

function puzzleId(prefix: string, difficulty: Difficulty, seedIndex: number): string {
  // Short and stable for storage/telemetry/debugging, and it names the seed
  // index that reproduces the puzzle.
  return `${prefix}:${difficulty}:${String(seedIndex).padStart(4, '0')}`;
}

function seedStringFor(namespace: string, difficulty: Difficulty, seedIndex: number): string {
  return `${namespace}:${difficulty}:${seedIndex}`;
}

/**
 * Re-derives the tier from the puzzle alone: no cap, no generator context.
 * Returns the full rating, or null when the puzzle does not certify at
 * `difficulty`.
 */
function certifyFromPuzzleAlone(puzzle: readonly number[], difficulty: Difficulty): RateResult | null {
  const r = rate(puzzle, { checkUniqueness: false });
  if (!r.ok || r.tier !== difficulty) return null;
  const signatures = TIER_SIGNATURE_TECHNIQUES[difficulty];
  if (!r.techniquesUsed.some((id) => signatures.has(id))) return null;
  return r;
}

// Count every board that uses an alternating chain, including the rare case
// where a unique rectangle ranks higher. A longer chain is still a chain.
function varietyGroup(r: RateResult): string {
  return r.techniquesUsed.includes('AIC') ? 'AIC' : r.highestTechnique!;
}

// New players see the pack in file order. Vary the gaps rather than always
// alternating two techniques. Keep enough separators for the remaining boards.
function dealOrder(queues: FreePlayPackPuzzleV1[][], rng: ReturnType<typeof createRng>) {
  const result: FreePlayPackPuzzleV1[] = [];
  let last: FreePlayPackPuzzleV1[] | undefined;
  let streak = 0;
  let left = queues.reduce((sum, q) => sum + q.length, 0);
  while (left > 0) {
    // A group with n other boards left can fit twice between them and once
    // at the end. When close to that limit, take one now to avoid a long tail.
    const largest = queues.reduce((a, b) => a.length >= b.length ? a : b);
    const urgent = largest.length >= 2 * (left - largest.length);
    const choices = queues.filter(q => q.length && (q !== last || (streak < 2 && result.length > 1)));
    const next = urgent || !choices.length ? largest : choices[rng.int(0, choices.length - 1)]!;
    result.push(next.shift()!);
    streak = next === last ? streak + 1 : 1;
    last = next;
    left--;
  }
  return result;
}

function interleave(groups: Map<string, FreePlayPackPuzzleV1[]>, seed: string, prefix: string) {
  const rng = createRng(seed);
  const additions = new Map<string, string>();
  const queues = [...groups.keys()].sort().map(key => {
    const group = groups.get(key)!;
    const isNew = (p: FreePlayPackPuzzleV1) => p.puzzle_id.startsWith(prefix + ':');
    for (const p of group.filter(isNew)) additions.set(p.puzzle_id, key);
    // Space new puzzles evenly among the old ones for this technique.
    return [group.filter(isNew), group.filter(p => !isNew(p))]
      .flatMap(batch => batch.map((p, i) => ({ p, position: (i + 0.5) / batch.length })))
      .sort((a, b) => a.position - b.position)
      .map(item => item.p);
  });

  // Someone who exhausted the previous release only sees the additions.
  // Prefer an order with short runs for that player as well as a new player.
  let best: FreePlayPackPuzzleV1[] = [];
  let shortest = Infinity;
  for (let trial = 0; trial < 64; trial++) {
    const order = dealOrder(queues.map(q => q.slice()), rng);
    const fresh = order.map(p => additions.get(p.puzzle_id)).filter(Boolean);
    let longest = 0;
    let streak = 0;
    for (let i = 0; i < fresh.length; i++) {
      streak = fresh[i] === fresh[i - 1] ? streak + 1 : 1;
      longest = Math.max(longest, streak);
    }
    if (longest < shortest) {
      best = order;
      shortest = longest;
    }
    if (shortest <= 2 || groups.size === 1) break;
  }
  return best;
}

async function readPack(directory: string, d: Difficulty): Promise<FreePlayPackV1> {
  const file = path.join(directory, d + '.json');
  const pack = assertFreePlayPack(JSON.parse(await fs.readFile(file, 'utf8')));
  if (pack.difficulty !== d) throw new Error(`Wrong difficulty in ${file}`);
  return pack;
}

function observedTierLabel(difficulty: Difficulty, puzzle: readonly number[]): string {
  const r = rate(puzzle, { checkUniqueness: false });
  if (r.ok && r.tier) {
    const signatures = TIER_SIGNATURE_TECHNIQUES[difficulty];
    const hasSig = r.techniquesUsed.some((id) => signatures.has(id));
    return r.tier === difficulty && !hasSig ? `${r.tier}(no-signature)` : r.tier;
  }
  return `unsolved(>=${r.tierFloor})`;
}

/* ------------------------------------------------------------------------- *
 * Brute-force verification cost
 *
 * `assertPuzzleSolutionContract` — the check the CI quality gate and anything
 * else that re-validates a pack runs — proves uniqueness with a plain
 * minimum-remaining-values backtracker. Its cost is the size of the search tree,
 * and on genuinely hard puzzles that is wildly skewed: measured on a first cut
 * of these packs, the median Ultimate puzzle verified in 152ms while two
 * outliers took 2.2s and 3.1s and accounted for 59% of the tier's total.
 *
 * So the build gives each puzzle a search-tree budget. Puzzles beyond it are
 * dropped and a different seed is used instead. This is a COST filter, not a
 * quality one: every accepted puzzle is still certified at its tier by the
 * technique solver, which is what difficulty means here. What it does change is
 * that the packs are a slightly biased sample — puzzles that are pathological
 * for naive backtracking are excluded, roughly 15-30% of otherwise-valid
 * candidates at the top two tiers.
 *
 * The budget is counted in search nodes rather than milliseconds so that a
 * rebuild on a different machine produces identical packs.
 *
 * The functions below mirror `packages/sudoku-core/src/engine/uniqueness.ts`
 * exactly so the node count describes that solver's work. They are used ONLY to
 * estimate cost — correctness still comes from `assertPuzzleSolutionContract`
 * itself, so if the two ever drift the only consequence is a less accurate
 * budget.
 * ------------------------------------------------------------------------- */

function allowed(grid: number[], i: number, v: number): boolean {
  const r = (i / 9) | 0;
  const c = i % 9;
  const b = ((r / 3) | 0) * 3 + ((c / 3) | 0);
  for (let j = 0; j < 81; j++) {
    const vv = grid[j]!;
    if (vv === 0 || j === i) continue;
    const jr = (j / 9) | 0;
    const jc = j % 9;
    if (jr === r && vv === v) return false;
    if (jc === c && vv === v) return false;
    if (((jr / 3) | 0) * 3 + ((jc / 3) | 0) === b && vv === v) return false;
  }
  return true;
}

function candidatesForCell(grid: number[], i: number): number[] {
  const out: number[] = [];
  for (let v = 1; v <= 9; v++) if (allowed(grid, i, v)) out.push(v);
  return out;
}

function pickNextCell(grid: number[]): { idx: number; candidates?: number[] } {
  let bestIdx = -1;
  let bestCandidates: number[] | undefined;
  for (let i = 0; i < 81; i++) {
    if (grid[i]! !== 0) continue;
    const cands = candidatesForCell(grid, i);
    if (cands.length === 0) return { idx: -2 };
    if (bestCandidates == null || cands.length < bestCandidates.length) {
      bestIdx = i;
      bestCandidates = cands;
      if (bestCandidates.length === 1) break;
    }
  }
  if (bestIdx === -1) return { idx: -1 };
  return { idx: bestIdx, candidates: bestCandidates };
}

/** Nodes the core uniqueness backtracker visits proving this puzzle unique. */
function searchNodes(puzzle: readonly number[], budget: number): number {
  const grid = puzzle.slice();
  for (let i = 0; i < 81; i++) {
    const v = grid[i]!;
    if (v === 0) continue;
    if (!allowed(grid, i, v)) return 0;
  }

  let count = 0;
  let nodes = 0;
  const backtrack = (): void => {
    nodes++;
    if (nodes > budget) return;
    if (count >= 2) return;
    const next = pickNextCell(grid);
    if (next.idx === -2) return;
    if (next.idx === -1) {
      count = count === 0 ? 1 : 2;
      return;
    }
    const i = next.idx;
    for (const v of next.candidates ?? candidatesForCell(grid, i)) {
      grid[i] = v;
      backtrack();
      grid[i] = 0;
      if (nodes > budget || count >= 2) return;
    }
  };
  backtrack();
  return nodes;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[idx]!;
}

type TierReport = {
  difficulty: Difficulty;
  accepted: number;
  candidates: number;
  rejections: Map<string, number>;
  msPerAccepted: number[];
  totalMs: number;
  clueMin: number;
  clueMax: number;
  bytes: number;
};

async function writePackFile(args: { outDirAbs: string; pack: FreePlayPackV1; refill: boolean }): Promise<number> {
  const p = path.join(args.outDirAbs, `${args.pack.difficulty}.json`);
  const body = JSON.stringify(args.pack);
  // A device holding this version will never ask for its contents again.
  // Allow identical reruns, but require a new URL for any changed refill.
  try {
    await fs.writeFile(p, body, { flag: args.refill ? 'wx' : 'w' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    if ((await fs.readFile(p, 'utf8')) !== body) {
      throw new Error(`Refusing to replace ${p}. Choose a new --refill version.`);
    }
  }
  return Buffer.byteLength(body);
}

async function existingBytes(outDirAbs: string, difficulty: Difficulty): Promise<number | null> {
  try {
    const st = await fs.stat(path.join(outDirAbs, `${difficulty}.json`));
    return st.size;
  } catch {
    return null;
  }
}

function log(line: string): void {
  console.log(line);
}

async function main() {
  const args = parseArgs(process.argv);
  const outDirAbs = path.resolve(process.cwd(), args.outDir);
  await fs.mkdir(outDirAbs, { recursive: true });

  const namespace = args.seedNamespace ?? args.version;
  const diffs = args.difficulties ?? [...ALL_DIFFICULTIES];

  const reports: TierReport[] = [];
  const beforeBytes = new Map<Difficulty, number | null>();
  for (const d of diffs) beforeBytes.set(d, await existingBytes(outDirAbs, d));

  const runStart = Date.now();

  for (const d of diffs) {
    const groups = new Map<string, FreePlayPackPuzzleV1[]>();
    const groupLimit = d === 'novice' ? args.count : Math.ceil(args.count * 0.6);
    const ids = new Set<string>();
    const solutions = new Set<string>();
    if (args.refill) {
      const starter = await readPack('apps/sudoku/src/freeplayPacks/bundled', d);
      for (const p of starter.puzzles) {
        ids.add(p.puzzle_id);
        solutions.add(p.solution.join(''));
      }
    }
    const previous = args.extend ? (await readPack(args.extend, d)).puzzles : [];
    if (previous.length > args.count) throw new Error(`Refusing to shorten the existing ${d} pack`);
    const rejections = new Map<string, number>();
    const msPerAccepted: number[] = [];
    const nodeCounts: number[] = [];
    let candidates = 0;
    let seedIndex = args.seedBase;
    let clueMin = 81;
    let clueMax = 0;
    const tierStart = Date.now();

    const reject = (key: string) => rejections.set(key, (rejections.get(key) ?? 0) + 1);

    let accepted = 0;
    while (accepted < args.count) {
      if (candidates >= args.maxCandidates) {
        throw new Error(
          `[freeplay-packs] ${d}: gave up after ${candidates} candidates with only ${accepted}/${args.count} certified. ` +
            `Raise --maxCandidates or --maxAttempts; a short or uncertified pack is not written.`,
        );
      }

      const t0 = Date.now();
      let candidate = previous[accepted];
      if (!candidate) {
        const index = seedIndex++;
        const id = puzzleId(args.prefix, d, index);
        if (ids.has(id)) continue;
        const gen = generateRatedFreePlay(d, {
          seedString: seedStringFor(namespace, d, index),
          ...(args.maxAttempts !== undefined ? { maxAttempts: args.maxAttempts } : {}),
        });
        candidates++;
        if (!gen.tierGateSatisfied) {
          reject(`gate_missed:${observedTierLabel(d, gen.puzzle)}`);
          continue;
        }
        candidate = { puzzle_id: id, puzzle: [...gen.puzzle], solution: [...gen.solution] };
      }
      const { puzzle, solution, puzzle_id } = candidate;
      const elapsed = Date.now() - t0;
      const skip = (reason: string) => {
        if (accepted < previous.length) throw new Error(`Cannot retain ${puzzle_id}: ${reason}`);
        reject(reason);
      };

      // Independent re-derivation: uncapped rating, from the puzzle alone.
      const rating = certifyFromPuzzleAlone(puzzle, d);
      if (!rating) {
        skip(`recheck_failed:${observedTierLabel(d, puzzle)}`);
        continue;
      }
      const key = varietyGroup(rating);
      const group = groups.get(key) ?? [];
      if (group.length >= groupLimit) {
        skip(`too_many:${key}`);
        continue;
      }
      const solutionKey = solution.join('');
      if (ids.has(puzzle_id) || solutions.has(solutionKey)) {
        skip('duplicate');
        continue;
      }

      const nodes = args.maxSearchNodes > 0 ? searchNodes(puzzle, args.maxSearchNodes) : 0;
      if (args.maxSearchNodes > 0 && nodes > args.maxSearchNodes) {
        skip('over_search_budget');
        continue;
      }

      try {
        assertPuzzleSolutionContract(puzzle, solution);
      } catch (e) {
        skip(`contract:${e instanceof Error ? e.message : String(e)}`);
        continue;
      }

      ids.add(puzzle_id);
      solutions.add(solutionKey);

      const clues = puzzle.reduce((n, v) => (v !== 0 ? n + 1 : n), 0);
      clueMin = Math.min(clueMin, clues);
      clueMax = Math.max(clueMax, clues);
      msPerAccepted.push(elapsed);
      nodeCounts.push(nodes);

      group.push(candidate);
      groups.set(key, group);
      accepted++;
    }

    const puzzles = interleave(groups, `${namespace}:${d}:${args.count}`, args.prefix);
    candidates += previous.length;
    const pack: FreePlayPackV1 = {
      schema_version: 1,
      difficulty: d,
      version: args.version,
      puzzles,
    };
    const bytes = await writePackFile({ outDirAbs, pack, refill: args.refill });

    reports.push({
      difficulty: d,
      accepted: puzzles.length,
      candidates,
      rejections,
      msPerAccepted,
      totalMs: Date.now() - tierStart,
      clueMin,
      clueMax,
      bytes,
    });

    const sorted = [...msPerAccepted].sort((a, b) => a - b);
    const sortedNodes = [...nodeCounts].sort((a, b) => a - b);
    log(
      `[freeplay-packs] ${d.padEnd(9)} certified ${puzzles.length}/${candidates} candidates ` +
        `(${((puzzles.length / candidates) * 100).toFixed(0)}%)  clues ${clueMin}-${clueMax}  ` +
        `gen median ${quantile(sorted, 0.5)}ms p90 ${quantile(sorted, 0.9)}ms max ${quantile(sorted, 1)}ms  ` +
        `verify nodes median ${quantile(sortedNodes, 0.5)} max ${quantile(sortedNodes, 1)}  ` +
        `tier total ${(reports[reports.length - 1]!.totalMs / 1000).toFixed(1)}s`,
    );
  }

  if (args.refill) {
    const packs = Object.fromEntries(diffs.map((d) => [d, { version: args.version, url: `${args.version}/${d}.json` }]));
    await fs.writeFile(path.join(outDirAbs, '..', 'manifest.json'), JSON.stringify({ schema_version: 1, packs }, null, 2) + '\n');
  }
  log('');
  log(`[freeplay-packs] wrote ${diffs.length} pack(s) to ${outDirAbs} (version=${args.version}, seeds=${namespace}:<tier>:<n>)`);
  log('');
  log('tier       puzzles  certified  bytes (was)          rejections');
  let totalBytes = 0;
  let totalBefore = 0;
  for (const r of reports) {
    totalBytes += r.bytes;
    const was = beforeBytes.get(r.difficulty);
    totalBefore += was ?? 0;
    const rej =
      r.rejections.size === 0
        ? '-'
        : [...r.rejections.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([k, v]) => `${k} x${v}`)
            .join(', ');
    log(
      `${r.difficulty.padEnd(10)} ${String(r.accepted).padStart(7)}  ` +
        `${`${r.accepted}/${r.candidates}`.padStart(9)}  ` +
        `${String(r.bytes).padStart(6)} (${was ?? '-'})`.padEnd(20) + `  ${rej}`,
    );
  }
  log(
    `TOTAL      ${String(reports.reduce((n, r) => n + r.accepted, 0)).padStart(7)}             ` +
      `${totalBytes} bytes (was ${totalBefore})  ` +
      `${totalBefore > 0 ? `${(((totalBytes - totalBefore) / totalBefore) * 100).toFixed(1)}%` : ''}`,
  );
  log(`[freeplay-packs] total wall time ${((Date.now() - runStart) / 1000).toFixed(1)}s`);
}

void main();
