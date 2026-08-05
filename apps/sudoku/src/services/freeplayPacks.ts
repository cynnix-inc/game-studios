import { createSaveService, fetchWithTimeout } from '@cynnix-studios/game-foundation';
import { fetchJsonWithEtagCache, type EtagJsonCache } from '@cynnix-studios/game-foundation/http';
import {
  assertFreePlayManifest,
  assertFreePlayPack,
  countSolutionsUpTo2Fast,
  generateContractGated,
  generateUnique,
  rate,
  TIER_SIGNATURE_TECHNIQUES,
  type Difficulty,
  type FreePlayManifestV1,
  type FreePlayPackV1,
  type FreePlayPackPuzzleV1,
} from '@cynnix-studios/sudoku-core';

import { loadFreePlayStarted, markFreePlayStartedInMemory, persistFreePlayStarted } from './freeplayPlayed';

import bundledNovice from '../freeplayPacks/bundled/novice.json';
import bundledSkilled from '../freeplayPacks/bundled/skilled.json';
import bundledAdvanced from '../freeplayPacks/bundled/advanced.json';
import bundledExpert from '../freeplayPacks/bundled/expert.json';
import bundledFiendish from '../freeplayPacks/bundled/fiendish.json';
import bundledUltimate from '../freeplayPacks/bundled/ultimate.json';

const GAME_KEY = 'sudoku';
const MANIFEST_SLOT = 'freeplay:manifest';
const PACK_SLOT_PREFIX = 'freeplay:pack:';

const DIFFICULTY_ORDER: readonly Difficulty[] = [
  'novice',
  'skilled',
  'advanced',
  'expert',
  'fiendish',
  'ultimate',
];

function packSlot(difficulty: Difficulty) {
  return `${PACK_SLOT_PREFIX}${difficulty}`;
}

/**
 * O(81) check that a filled grid is a legal solved sudoku.
 *
 * Together with "every given equals the solution cell" and "the puzzle has
 * exactly one solution", this proves the shipped solution IS that one solution
 * — the same guarantee `assertPuzzleSolutionContract` gives, without its
 * backtracking `solve()` call.
 */
function isSolvedGrid(solution: readonly number[]): boolean {
  if (solution.length !== 81) return false;
  const rows = new Array<number>(9).fill(0);
  const cols = new Array<number>(9).fill(0);
  const boxes = new Array<number>(9).fill(0);
  for (let i = 0; i < 81; i++) {
    const v = solution[i]!;
    if (!Number.isInteger(v) || v < 1 || v > 9) return false;
    const bit = 1 << v;
    const r = (i / 9) | 0;
    const c = i % 9;
    const b = ((r / 3) | 0) * 3 + ((c / 3) | 0);
    if ((rows[r]! & bit) !== 0 || (cols[c]! & bit) !== 0 || (boxes[b]! & bit) !== 0) return false;
    rows[r]! |= bit;
    cols[c]! |= bit;
    boxes[b]! |= bit;
  }
  return true;
}

/**
 * Same guarantee as `assertPuzzleSolutionContract`, but built on the bitboard
 * solver instead of the backtracking one.
 *
 * This matters because the packs now contain genuinely hard puzzles. Measured on
 * the shipped bundled packs (2026-era Windows laptop): the old contract check
 * costs ~124ms per puzzle, this costs ~0.4-5ms. Same conclusion, ~70x cheaper —
 * and it runs on the main thread every time a player starts a game.
 */
function puzzleIsSound(puzzle: readonly number[], solution: readonly number[]): boolean {
  if (puzzle.length !== 81) return false;
  if (!isSolvedGrid(solution)) return false;
  for (let i = 0; i < 81; i++) {
    const p = puzzle[i]!;
    if (!Number.isInteger(p) || p < 0 || p > 9) return false;
    if (p !== 0 && p !== solution[i]!) return false;
  }
  return countSolutionsUpTo2Fast(puzzle) === 1;
}

/**
 * Re-derives the tier from the puzzle alone and asks whether it is the tier we
 * are about to call it.
 *
 * The app labels every Free Play puzzle with the difficulty the player chose. A
 * pack entry that the technique solver does not rate at that tier is a puzzle we
 * would be mislabelling, so selection prefers content that certifies and, when
 * it has to serve something that does not, says so via `tierCertified: false`.
 *
 * Measured cost on the shipped bundled packs: ~1.3ms mean, 17ms worst case.
 */
function certifiesTier(puzzle: readonly number[], difficulty: Difficulty): boolean {
  const r = rate(puzzle, { checkUniqueness: false });
  if (!r.ok || r.tier !== difficulty) return false;
  const signatures = TIER_SIGNATURE_TECHNIQUES[difficulty];
  return r.techniquesUsed.some((id) => signatures.has(id));
}

function freePlayBaseUrl(): string | null {
  const base = process.env.EXPO_PUBLIC_SUDOKU_FREEPLAY_BASE_URL;
  if (!base) return null;
  return base.endsWith('/') ? base.slice(0, -1) : base;
}

function resolveUrl(base: string, url: string): string {
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  return `${base}/${url.replace(/^\//, '')}`;
}

function packForDifficulty(raw: unknown, difficulty: Difficulty): FreePlayPackV1 | undefined {
  // Shape validation only. Puzzle soundness is a build-time gate for bundled
  // content (`scripts/generate-freeplay-packs.ts` plus the bundled-packs
  // uniqueness test in `packages/sudoku-mvp-gate`), and it is re-checked per
  // selection below. Sweeping all 120 bundled puzzles here used to cost ~8s of
  // blocking work at app start with the old easy packs, and ~15s with the
  // certified ones — for data that cannot change after the build.
  const pack = assertFreePlayPack(raw);
  return pack.difficulty === difficulty ? pack : undefined;
}

function buildBundledPacks(): Partial<Record<Difficulty, FreePlayPackV1>> {
  return {
    novice: packForDifficulty(bundledNovice as unknown, 'novice'),
    skilled: packForDifficulty(bundledSkilled as unknown, 'skilled'),
    advanced: packForDifficulty(bundledAdvanced as unknown, 'advanced'),
    expert: packForDifficulty(bundledExpert as unknown, 'expert'),
    fiendish: packForDifficulty(bundledFiendish as unknown, 'fiendish'),
    ultimate: packForDifficulty(bundledUltimate as unknown, 'ultimate'),
  };
}

const DEFAULT_BUNDLED_PACKS: Partial<Record<Difficulty, FreePlayPackV1>> = buildBundledPacks();

export type FreePlayPuzzleSource = 'cached_pack' | 'bundled_pack' | 'generator_fallback';

export type FreePlayPuzzleSelection = {
  ok: true;
  source: FreePlayPuzzleSource;
  difficulty: Difficulty;
  puzzle_id: string;
  puzzle: number[];
  solution: number[];
  /**
   * True only when the technique solver re-derived exactly this difficulty from
   * the puzzle alone, including one of the tier's signature techniques. False
   * means the puzzle is a valid, uniquely-solvable sudoku whose difficulty this
   * engine did NOT certify — callers must not present it as a certified tier.
   */
  tierCertified: boolean;
  /** True when this player has already been served this puzzle before. */
  repeat: boolean;
};

export type FreePlayPacksRefreshResult =
  | { ok: true; updated: Difficulty[]; manifestSource: 'remote' | 'cache' }
  | { ok: false; reason: 'missing_base_url' | 'offline' | 'invalid_remote_payload' };

export type FreePlayPacksService = {
  initFromStorage(): Promise<void>;
  refresh(): Promise<FreePlayPacksRefreshResult>;
  refreshInBackground(): void;
  getPuzzleSync(difficulty: Difficulty): FreePlayPuzzleSelection;
};

type ManifestCacheValue = { etag: string | null; json: unknown };

function makeManifestCache(saveService: ReturnType<typeof createSaveService>): EtagJsonCache {
  return {
    get: async (key) => {
      const saved = await saveService.local.read<ManifestCacheValue>(GAME_KEY, key);
      if (!saved) return null;
      const raw = saved.data;
      if (!raw || typeof raw !== 'object') return null;
      const obj = raw as Record<string, unknown>;
      const etag = obj.etag;
      const json = obj.json;
      if (etag != null && typeof etag !== 'string') return null;
      return { etag: (etag as string | null) ?? null, json };
    },
    set: async (key, value) => {
      await saveService.local.write({
        gameKey: GAME_KEY,
        slot: key,
        data: value,
      });
    },
  };
}

/**
 * Selection ladder, best first.
 *
 * The ordering encodes one product rule: the tier label the app shows must be
 * true. A certified puzzle the player has already seen keeps that promise; a
 * fresh puzzle of unknown difficulty does not. So a certified repeat outranks an
 * uncertified new board. With the packs this repo builds, only the first row is
 * ever reached — the rest exist so that third-party or future pack content
 * cannot quietly downgrade the claim.
 */
const SELECTION_PASSES: readonly { allowStarted: boolean; requireCertified: boolean }[] = [
  { allowStarted: false, requireCertified: true },
  { allowStarted: true, requireCertified: true },
  { allowStarted: false, requireCertified: false },
  { allowStarted: true, requireCertified: false },
];

export function createFreePlayPacksService(
  deps: { saveService?: ReturnType<typeof createSaveService>; bundledPacks?: Partial<Record<Difficulty, FreePlayPackV1>> } = {},
): FreePlayPacksService {
  const saveService = deps.saveService ?? createSaveService();
  const cache = makeManifestCache(saveService);

  const packs: Partial<Record<Difficulty, FreePlayPackV1>> = {};
  const bundled: Partial<Record<Difficulty, FreePlayPackV1>> = deps.bundledPacks ?? DEFAULT_BUNDLED_PACKS;
  const nextIndex: Partial<Record<Difficulty, number>> = {};
  let startedByDifficulty: Partial<Record<Difficulty, string[]>> = {};
  const startedSetByDifficulty: Partial<Record<Difficulty, Set<string>>> = {};

  // Verification is deterministic per (difficulty, puzzle) and packs are
  // immutable once loaded, so each entry is checked at most once per session.
  type Verdict = { sound: boolean; certified: boolean };
  const verdicts = new Map<string, Verdict>();

  const verify = (difficulty: Difficulty, source: FreePlayPuzzleSource, p: FreePlayPackPuzzleV1): Verdict => {
    const key = `${source}|${difficulty}|${p.puzzle_id}`;
    const cached = verdicts.get(key);
    if (cached) return cached;
    const sound = puzzleIsSound(p.puzzle, p.solution);
    const verdict: Verdict = { sound, certified: sound && certifiesTier(p.puzzle, difficulty) };
    verdicts.set(key, verdict);
    return verdict;
  };

  // Round-robin cursor per difficulty. It advances only when a puzzle is
  // actually handed out, so the ladder below can probe several passes without
  // stepping over unplayed content.
  const startIndexFor = (difficulty: Difficulty, len: number): number => {
    if (len <= 0) return 0;
    return (nextIndex[difficulty] ?? 0) % len;
  };
  const advanceCursor = (difficulty: Difficulty): void => {
    nextIndex[difficulty] = (nextIndex[difficulty] ?? 0) + 1;
  };

  const isStarted = (difficulty: Difficulty, puzzleId: string): boolean => {
    const set = startedSetByDifficulty[difficulty];
    return set ? set.has(puzzleId) : false;
  };

  const markStarted = (difficulty: Difficulty, puzzleId: string): void => {
    // Update in-memory sets first (sync), then persist in the background.
    if (!startedSetByDifficulty[difficulty]) startedSetByDifficulty[difficulty] = new Set<string>();
    startedSetByDifficulty[difficulty]!.add(puzzleId);
    startedByDifficulty = markFreePlayStartedInMemory(startedByDifficulty, { difficulty, puzzleId });
    void persistFreePlayStarted(saveService, startedByDifficulty);
  };

  const pickFromPack = (args: {
    source: Exclude<FreePlayPuzzleSource, 'generator_fallback'>;
    difficulty: Difficulty;
    pack: FreePlayPackV1;
    allowStarted: boolean;
    requireCertified: boolean;
  }): FreePlayPuzzleSelection | null => {
    const { difficulty, pack, allowStarted, requireCertified } = args;
    if (!pack.puzzles.length) return null;

    const startIdx = startIndexFor(difficulty, pack.puzzles.length);
    for (let offset = 0; offset < pack.puzzles.length; offset++) {
      const idx = (startIdx + offset) % pack.puzzles.length;
      const p = pack.puzzles[idx]!;
      const started = isStarted(difficulty, p.puzzle_id);
      if (started && !allowStarted) continue;

      const verdict = verify(difficulty, args.source, p);
      if (!verdict.sound) continue;
      if (requireCertified && !verdict.certified) continue;

      if (!started) markStarted(difficulty, p.puzzle_id);
      advanceCursor(difficulty);
      return {
        ok: true,
        source: args.source,
        difficulty,
        puzzle_id: p.puzzle_id,
        puzzle: p.puzzle,
        solution: p.solution,
        tierCertified: verdict.certified,
        repeat: started,
      };
    }

    return null;
  };

  const readCachedPack = async (difficulty: Difficulty): Promise<FreePlayPackV1 | null> => {
    const saved = await saveService.local.read<Record<string, unknown>>(GAME_KEY, packSlot(difficulty));
    if (!saved) return null;
    try {
      const pack = assertFreePlayPack(saved.data);
      if (pack.difficulty !== difficulty) return null;
      return pack;
    } catch {
      return null;
    }
  };

  const writeCachedPack = async (pack: FreePlayPackV1): Promise<void> => {
    await saveService.local.write({
      gameKey: GAME_KEY,
      slot: packSlot(pack.difficulty),
      data: pack,
    });
  };

  return {
    async initFromStorage() {
      startedByDifficulty = await loadFreePlayStarted(saveService);
      for (const d of DIFFICULTY_ORDER) {
        startedSetByDifficulty[d] = new Set(startedByDifficulty[d] ?? []);
      }
      for (const d of DIFFICULTY_ORDER) {
        const pack = await readCachedPack(d);
        if (pack) packs[d] = pack;
      }
    },

    refreshInBackground() {
      void this.refresh();
    },

    async refresh(): Promise<FreePlayPacksRefreshResult> {
      const base = freePlayBaseUrl();
      if (!base) return { ok: false, reason: 'missing_base_url' };

      const manifestRes = await fetchJsonWithEtagCache<FreePlayManifestV1>({
        cache,
        cacheKey: MANIFEST_SLOT,
        input: `${base}/manifest.json`,
        init: undefined,
        policy: { timeoutMs: 10_000, maxAttempts: 3, idempotent: true },
        parse: assertFreePlayManifest,
      });

      if (!manifestRes.ok) {
        // Keep error surface stable for callers (no low-level codes).
        return { ok: false, reason: 'offline' };
      }

      const manifest = manifestRes.json;
      const updated: Difficulty[] = [];

      for (const d of DIFFICULTY_ORDER) {
        const entry = manifest.packs[d];
        if (!entry) continue;
        const existingVersion = packs[d]?.version ?? null;
        if (existingVersion === entry.version) continue;

        const url = resolveUrl(base, entry.url);
        try {
          const res = await fetchWithTimeout(url, undefined, { timeoutMs: 10_000, maxAttempts: 3, idempotent: true });
          if (!res.ok) return { ok: false, reason: 'invalid_remote_payload' };
          const json = (await res.json()) as unknown;
          const pack = assertFreePlayPack(json);
          if (pack.difficulty !== d) return { ok: false, reason: 'invalid_remote_payload' };
          if (pack.version !== entry.version) return { ok: false, reason: 'invalid_remote_payload' };
          // Every downloaded puzzle must be a real, uniquely-solvable sudoku
          // before it is stored. Difficulty is not gated here: an honest pack
          // that this engine cannot certify is still playable, and selection
          // reports it as uncertified rather than dropping it.
          for (const p of pack.puzzles) {
            if (!puzzleIsSound(p.puzzle, p.solution)) return { ok: false, reason: 'invalid_remote_payload' };
          }

          await writeCachedPack(pack);
          packs[d] = pack;
          // A replaced pack may reuse puzzle ids for different content.
          for (const key of [...verdicts.keys()]) {
            if (key.startsWith(`cached_pack|${d}|`)) verdicts.delete(key);
          }
          updated.push(d);
        } catch {
          return { ok: false, reason: 'offline' };
        }
      }

      return { ok: true, updated, manifestSource: manifestRes.source };
    },

    getPuzzleSync(difficulty: Difficulty): FreePlayPuzzleSelection {
      for (const pass of SELECTION_PASSES) {
        const cachedPack = packs[difficulty];
        if (cachedPack) {
          const picked = pickFromPack({ source: 'cached_pack', difficulty, pack: cachedPack, ...pass });
          if (picked) return picked;
        }
        const bundledPack = bundled[difficulty];
        if (bundledPack) {
          const picked = pickFromPack({ source: 'bundled_pack', difficulty, pack: bundledPack, ...pass });
          if (picked) return picked;
        }
      }

      // Last resort: no pack for this difficulty has a usable puzzle at all.
      // Unreachable in shipping builds, where all six bundled packs are present
      // and non-empty.
      //
      // What this path guarantees: exactly one solution, and givens that match
      // the solution. What it does NOT guarantee: the difficulty. These are the
      // legacy generators, which gate on clue count and singles-solvability, not
      // on the technique contract — so `tierCertified` is whatever the rating
      // engine actually says, and it will usually be false for the hard tiers.
      //
      // Deliberately NOT `generateRatedFreePlay`: that measures 1-2.5s median
      // and up to ~4.4s at Expert on a laptop, which on the main thread is a
      // multi-second freeze at the exact moment the player pressed "play".
      // A cheap honest puzzle beats a frozen phone.
      const generated = (() => {
        try {
          return generateContractGated(difficulty, { maxAttempts: 10 });
        } catch {
          return generateUnique(difficulty, { maxAttempts: 50 });
        }
      })();
      const puzzle = generated.puzzle as unknown as number[];
      const solution = generated.solution as unknown as number[];
      const puzzleId = `gen:${difficulty}:${Date.now()}`;
      markStarted(difficulty, puzzleId);
      return {
        ok: true,
        source: 'generator_fallback',
        difficulty,
        puzzle_id: puzzleId,
        puzzle,
        solution,
        tierCertified: certifiesTier(puzzle, difficulty),
        repeat: false,
      };
    },
  };
}

export const freePlayPacksService = createFreePlayPacksService();

export async function initFreePlayPacks(): Promise<void> {
  await freePlayPacksService.initFromStorage();
  freePlayPacksService.refreshInBackground();
}
