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

import { createPlayHistory } from './freeplayPlayed';
import { initKillerPacks, maintainKillerSupply } from './killerPacks';
import { activeAccountId, onAccountChanged } from './accountScope';
import { readProgressData } from './progression';
import { readLastFreePlaySetup } from './lastFreePlaySetup';
import { includeSyncedWins, puzzleReserve, type PuzzleReserve } from './puzzleReserve';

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
  if (base) return base.endsWith('/') ? base.slice(0, -1) : base;
  // On the web, the same Pages upload carries the versioned refill packs. Native clients
  // without an explicit host continue to use the bundled starter set.
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    return `${window.location.origin}/puzzles/freeplay`;
  }
  return null;
}

function resolveUrl(base: string, url: string): string {
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  return `${base}/${url.replace(/^\//, '')}`;
}

function packForDifficulty(raw: unknown, difficulty: Difficulty): FreePlayPackV1 | undefined {
  // Shape validation only. Puzzle soundness is a build-time gate for bundled
  // content (`scripts/generate-freeplay-packs.ts` plus the bundled-packs
  // uniqueness test in `packages/sudoku-mvp-gate`), and it is re-checked per
  // selection below. Sweeping all bundled puzzles here used to cost ~8s of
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

export type FreePlayPuzzleSource =
  | 'cached_pack'
  | 'bundled_pack'
  | 'background'
  | 'generator_fallback';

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
  initPlayHistory(): Promise<void>;
  initFromStorage(): Promise<void>;
  maintainSupply(difficulty: Difficulty): void;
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

export function createFreePlayPacksService(
  deps: {
    saveService?: ReturnType<typeof createSaveService>;
    bundledPacks?: Partial<Record<Difficulty, FreePlayPackV1>>;
    reserve?: PuzzleReserve;
  } = {},
): FreePlayPacksService {
  const saveService = deps.saveService ?? createSaveService();
  const cache = makeManifestCache(saveService);

  const packs: Partial<Record<Difficulty, FreePlayPackV1>> = {};
  const bundled: Partial<Record<Difficulty, FreePlayPackV1>> =
    deps.bundledPacks ?? DEFAULT_BUNDLED_PACKS;
  const history = createPlayHistory(saveService, 'classic');
  const reserve = deps.reserve;

  // Remember failed checks so an unusable cached board cannot inflate the count.
  type Verdict = { sound: boolean; certified: boolean };
  const verdicts = new Map<string, Verdict>();

  const supply = (d: Difficulty) => {
    const ranks = history.ranks(d);
    const entries = [
      ...(packs[d]?.puzzles ?? []).map((p) => ({ p, source: 'cached_pack' as const })),
      ...(bundled[d]?.puzzles ?? []).map((p) => ({ p, source: 'bundled_pack' as const })),
    ];
    includeSyncedWins(
      'classic',
      entries.map((e) => e.p),
      ranks,
    );
    const unseen = entries.filter(
      ({ p, source }) =>
        !ranks.has(p.puzzle_id) &&
        verdicts.get(`${source}|${d}|${p.puzzle_id}`)?.certified !== false,
    ).length;
    return { ranks, entries, unseen };
  };

  // Verification is deterministic per (difficulty, puzzle) and packs are
  // immutable once loaded, so each entry is checked at most once per session.
  const verify = (
    difficulty: Difficulty,
    source: FreePlayPuzzleSource,
    p: FreePlayPackPuzzleV1,
  ): Verdict => {
    const key = `${source}|${difficulty}|${p.puzzle_id}`;
    const cached = verdicts.get(key);
    if (cached) return cached;
    const sound = puzzleIsSound(p.puzzle, p.solution);
    const verdict: Verdict = { sound, certified: sound && certifiesTier(p.puzzle, difficulty) };
    verdicts.set(key, verdict);
    return verdict;
  };

  const readCachedPack = async (difficulty: Difficulty): Promise<FreePlayPackV1 | null> => {
    const saved = await saveService.local.read<Record<string, unknown>>(
      GAME_KEY,
      packSlot(difficulty),
    );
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
    initPlayHistory: history.initFromStorage,
    maintainSupply(d) {
      reserve?.maintain('classic', d, supply(d).unseen);
    },
    async initFromStorage() {
      await history.initFromStorage();
      for (const d of DIFFICULTY_ORDER) {
        const pack = await readCachedPack(d);
        if (pack) packs[d] = pack;
      }
    },

    refreshInBackground() {
      void this.refresh().catch(() => undefined);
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
          const res = await fetchWithTimeout(url, undefined, {
            timeoutMs: 10_000,
            maxAttempts: 3,
            idempotent: true,
          });
          if (!res.ok) return { ok: false, reason: 'invalid_remote_payload' };
          const json = (await res.json()) as unknown;
          const pack = assertFreePlayPack(json);
          if (pack.difficulty !== d) return { ok: false, reason: 'invalid_remote_payload' };
          if (pack.version !== entry.version)
            return { ok: false, reason: 'invalid_remote_payload' };
          // Every downloaded puzzle must be a real, uniquely-solvable sudoku
          // before it is stored. Difficulty is not gated here: an honest pack
          // that this engine cannot certify is still playable, and selection
          // reports it as uncertified rather than dropping it.
          let sliceStarted = Date.now();
          for (const p of pack.puzzles) {
            if (!puzzleIsSound(p.puzzle, p.solution))
              return { ok: false, reason: 'invalid_remote_payload' };
            // Give the UI a turn between batches on slower devices.
            if (Date.now() - sliceStarted >= 8) {
              await new Promise<void>((resolve) => setTimeout(resolve, 0));
              sliceStarted = Date.now();
            }
          }

          await writeCachedPack(pack).catch(() => undefined);
          packs[d] = pack;
          // A replaced pack may reuse puzzle ids for different content.
          for (const key of [...verdicts.keys()]) {
            if (key.startsWith(`cached_pack|${d}|`)) verdicts.delete(key);
          }
          reserve?.updated('classic', d, supply(d).unseen);
          updated.push(d);
        } catch {
          return { ok: false, reason: 'offline' };
        }
      }

      return { ok: true, updated, manifestSource: manifestRes.source };
    },

    getPuzzleSync(difficulty: Difficulty): FreePlayPuzzleSelection {
      // One queue across the refill and starter packs. Stable sorting puts unseen refills
      // first, then unseen starters, then replays in least-recently-played order. A fresh
      // pack arriving mid-cycle never forces the player to repeat or abandon a board.
      const { ranks, entries, unseen } = supply(difficulty);
      let remaining = unseen;
      const ordered = entries.sort(
        (a, b) => (ranks.get(a.p.puzzle_id) ?? -2) - (ranks.get(b.p.puzzle_id) ?? -2),
      );
      let fallback: (typeof entries)[number] | undefined;
      for (const entry of ordered) {
        const { p, source } = entry;
        const repeat = ranks.has(p.puzzle_id);
        const knownBad =
          verdicts.get(`${source}|${difficulty}|${p.puzzle_id}`)?.certified === false;
        const verdict = verify(difficulty, source, p);
        if (!verdict.certified) {
          if (!repeat && !knownBad) remaining--;
          if (verdict.sound) fallback ??= entry;
          continue;
        }
        if (repeat) {
          fallback = entry;
          break;
        }
        history.record(difficulty, p.puzzle_id);
        reserve?.maintain('classic', difficulty, remaining - 1);
        return {
          ok: true,
          source,
          difficulty,
          puzzle_id: p.puzzle_id,
          puzzle: [...p.puzzle],
          solution: [...p.solution],
          tierCertified: true,
          repeat: false,
        };
      }

      // No certified unseen board remains. An invalid cache entry must never
      // keep a fresh background puzzle behind a replay.
      if (reserve) {
        let next;
        while ((next = reserve.take('classic', difficulty))) {
          if (!puzzleIsSound(next.puzzle, next.solution) || !certifiesTier(next.puzzle, difficulty))
            continue;
          reserve.maintain('classic', difficulty, 0);
          return {
            ok: true,
            source: 'background',
            difficulty,
            puzzle_id: next.puzzle_id,
            puzzle: next.puzzle,
            solution: next.solution,
            tierCertified: true,
            repeat: false,
          };
        }
        reserve.maintain('classic', difficulty, 0);
      }
      // Prefer a certified replay over an unverified difficulty.
      if (fallback) {
        const { p, source } = fallback;
        history.record(difficulty, p.puzzle_id);
        return {
          ok: true,
          source,
          difficulty,
          puzzle_id: p.puzzle_id,
          puzzle: [...p.puzzle],
          solution: [...p.solution],
          tierCertified: verify(difficulty, source, p).certified,
          repeat: ranks.has(p.puzzle_id),
        };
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
      history.record(difficulty, puzzleId);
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

export const freePlayPacksService = createFreePlayPacksService({ reserve: puzzleReserve });

async function loadSupply(initial: boolean) {
  const owner = activeAccountId();
  await Promise.all([
    initial ? freePlayPacksService.initFromStorage() : freePlayPacksService.initPlayHistory(),
    initKillerPacks(),
    puzzleReserve.init(),
    readProgressData(owner).catch(() => undefined),
  ]);
  const last = await readLastFreePlaySetup().catch(() => null);
  if (!last || owner !== activeAccountId()) return;
  if (last.variantId === 'classic') freePlayPacksService.maintainSupply(last.difficulty);
  if (last.variantId === 'killer') maintainKillerSupply(last.difficulty);
}

function refreshOnlineSupply() {
  freePlayPacksService.refreshInBackground();
  puzzleReserve.refreshIndex();
}

let started = false;
export async function initFreePlayPacks(): Promise<void> {
  if (!started) {
    started = true;
    onAccountChanged(() => {
      void loadSupply(false).catch(() => undefined);
    });
    if (typeof document !== 'undefined')
      document.addEventListener('visibilitychange', puzzleReserve.visibilityChanged);
    if (typeof window !== 'undefined') window.addEventListener('online', refreshOnlineSupply);
  }
  await loadSupply(true);
  refreshOnlineSupply();
}
