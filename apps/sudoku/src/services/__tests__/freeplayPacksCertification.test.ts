import { createSaveService, type SaveStorage } from '@cynnix-studios/game-foundation';

import {
  assertFreePlayPack,
  assertPuzzleSolutionContract,
  countSolutionsUpTo2Fast,
  rate,
  TIER_SIGNATURE_TECHNIQUES,
  type Difficulty,
  type FreePlayPackV1,
} from '@cynnix-studios/sudoku-core';

import { createFreePlayPacksService } from '../freeplayPacks';

import bundledNovice from '../../freeplayPacks/bundled/novice.json';
import bundledSkilled from '../../freeplayPacks/bundled/skilled.json';
import bundledAdvanced from '../../freeplayPacks/bundled/advanced.json';
import bundledExpert from '../../freeplayPacks/bundled/expert.json';
import bundledFiendish from '../../freeplayPacks/bundled/fiendish.json';
import bundledUltimate from '../../freeplayPacks/bundled/ultimate.json';

const DIFFICULTIES: readonly Difficulty[] = [
  'novice',
  'skilled',
  'advanced',
  'expert',
  'fiendish',
  'ultimate',
];

const RAW_BUNDLED: Record<Difficulty, unknown> = {
  novice: bundledNovice,
  skilled: bundledSkilled,
  advanced: bundledAdvanced,
  expert: bundledExpert,
  fiendish: bundledFiendish,
  ultimate: bundledUltimate,
};

/**
 * A pack in the pre-certification (`bundled-v1`) format: a real, uniquely
 * solvable puzzle produced by the old singles-only gate and filed under
 * "ultimate". Devices that already have one of these cached must keep working —
 * it just must not be presented as a certified Ultimate puzzle.
 */
const LEGACY_ULTIMATE_PUZZLE = [
  1, 0, 0, 8, 0, 0, 0, 7, 0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 9, 0, 0, 0, 4, 6, 0, 0, 3, 0, 8, 7,
  0, 5, 0, 9, 2, 0, 0, 0, 0, 0, 0, 0, 0, 8, 0, 0, 0, 3, 0, 0, 2, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 6, 0, 8, 2, 7, 5, 6, 0, 0, 0, 0, 9, 0, 0,
];
const LEGACY_ULTIMATE_SOLUTION = [
  1, 3, 9, 8, 4, 6, 2, 7, 5, 6, 7, 4, 5, 3, 2, 1, 9, 8, 2, 5, 8, 9, 7, 1, 3, 4, 6, 4, 1, 3, 2, 8, 7,
  6, 5, 9, 9, 2, 6, 1, 5, 4, 7, 8, 3, 7, 8, 5, 6, 9, 3, 4, 1, 2, 8, 4, 7, 3, 2, 9, 5, 6, 1, 3, 9, 1,
  4, 6, 5, 8, 2, 7, 5, 6, 2, 7, 1, 8, 9, 3, 4,
];

function makeMemoryStorage(): SaveStorage {
  const map = new Map<string, string>();
  return {
    async getItem(key: string) {
      return map.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      map.set(key, value);
    },
    async removeItem(key: string) {
      map.delete(key);
    },
  };
}

/** Legal filled sudoku: each row, column and box holds 1..9 exactly once. */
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

function certifiedTierOf(puzzle: readonly number[], difficulty: Difficulty): boolean {
  const r = rate(puzzle, { checkUniqueness: false });
  if (!r.ok || r.tier !== difficulty) return false;
  return r.techniquesUsed.some((id) => TIER_SIGNATURE_TECHNIQUES[difficulty].has(id));
}

describe('bundled free play packs are certified at the difficulty they claim', () => {
  jest.setTimeout(120_000);

  test.each(DIFFICULTIES)('%s pack: every puzzle re-rates at its own tier, from the puzzle alone', (d) => {
    const pack: FreePlayPackV1 = assertFreePlayPack(RAW_BUNDLED[d]);
    expect(pack.difficulty).toBe(d);
    expect(pack.puzzles.length).toBeGreaterThan(0);

    const wrong: string[] = [];
    for (const p of pack.puzzles) {
      const r = rate(p.puzzle, { checkUniqueness: false });
      const observed = r.ok && r.tier ? r.tier : `unsolved(>=${r.tierFloor})`;
      const hasSignature =
        r.ok && r.tier === d && r.techniquesUsed.some((id) => TIER_SIGNATURE_TECHNIQUES[d].has(id));
      if (!hasSignature) wrong.push(`${p.puzzle_id} rated ${observed}`);
    }

    // The pack file says `"difficulty": "<d>"` and the app labels what it serves
    // with that word. A puzzle in here that does not rate at <d> would be a
    // claim the code does not keep.
    expect(wrong).toEqual([]);
  });

  test.each(DIFFICULTIES)('%s pack: every puzzle has exactly one solution matching its givens', (d) => {
    const pack: FreePlayPackV1 = assertFreePlayPack(RAW_BUNDLED[d]);
    for (const p of pack.puzzles) {
      // Same guarantee as `assertPuzzleSolutionContract`, via the bitboard
      // solver: the solution is a legal filled grid, every given agrees with
      // it, and the puzzle admits exactly one completion. The backtracking
      // version costs ~4s per puzzle on these (genuinely hard) boards under
      // ts-jest, so the exhaustive run lives in the mvp-gate package's
      // bundled-packs-uniqueness test and this one stays fast.
      expect(isSolvedGrid(p.solution)).toBe(true);
      expect(p.puzzle.every((v, i) => v === 0 || v === p.solution[i])).toBe(true);
      expect(countSolutionsUpTo2Fast(p.puzzle)).toBe(1);
    }
  });

  test('the fast uniqueness check agrees with the backtracking contract check', () => {
    // Cross-check on a small sample so the shortcut above cannot silently drift
    // from the guarantee it stands in for.
    for (const d of DIFFICULTIES) {
      const pack: FreePlayPackV1 = assertFreePlayPack(RAW_BUNDLED[d]);
      const p = pack.puzzles[0]!;
      expect(() => assertPuzzleSolutionContract(p.puzzle, p.solution)).not.toThrow();
      expect(countSolutionsUpTo2Fast(p.puzzle)).toBe(1);
    }
  });

  test('bundled puzzle ids are unique within a pack and the puzzles are distinct', () => {
    for (const d of DIFFICULTIES) {
      const pack: FreePlayPackV1 = assertFreePlayPack(RAW_BUNDLED[d]);
      const ids = new Set(pack.puzzles.map((p) => p.puzzle_id));
      const grids = new Set(pack.puzzles.map((p) => p.puzzle.join('')));
      expect(ids.size).toBe(pack.puzzles.length);
      expect(grids.size).toBe(pack.puzzles.length);
    }
  });
});

describe('selection reports difficulty honestly', () => {
  jest.setTimeout(120_000);

  const origEnv = process.env;
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    process.env = { ...origEnv, EXPO_PUBLIC_SUDOKU_FREEPLAY_BASE_URL: 'https://example.test/freeplay' };
  });

  afterEach(() => {
    process.env = origEnv;
    globalThis.fetch = origFetch;
    jest.restoreAllMocks();
  });

  test.each(DIFFICULTIES)('getPuzzleSync(%s) serves a puzzle the engine certifies at that tier', (d) => {
    const svc = createFreePlayPacksService({ saveService: createSaveService({ storage: makeMemoryStorage() }) });
    const pick = svc.getPuzzleSync(d);
    expect(pick.source).toBe('bundled_pack');
    expect(pick.difficulty).toBe(d);
    expect(pick.tierCertified).toBe(true);
    expect(certifiedTierOf(pick.puzzle, d)).toBe(true);
  });

  test('a pre-certification cached pack still loads, and certified bundled content is preferred over it', async () => {
    const storage = makeMemoryStorage();

    // Install an old-format pack the way a real device would have got it.
    const fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ schema_version: 1, packs: { ultimate: { version: 'bundled-v1', url: '/ultimate/v1.json' } } }),
        { status: 200, headers: { ETag: '"m1"' } },
      ),
    );
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          schema_version: 1,
          difficulty: 'ultimate',
          version: 'bundled-v1',
          puzzles: [
            {
              puzzle_id: 'legacy:ultimate:0001',
              puzzle: LEGACY_ULTIMATE_PUZZLE,
              solution: LEGACY_ULTIMATE_SOLUTION,
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const installer = createFreePlayPacksService({ saveService: createSaveService({ storage }) });
    const r = await installer.refresh();
    expect(r.ok).toBe(true);

    // A fresh session reads that cached pack back without error.
    const svc = createFreePlayPacksService({ saveService: createSaveService({ storage }) });
    await svc.initFromStorage();

    // The legacy puzzle is a valid sudoku but is not an Ultimate puzzle, so the
    // certified bundled content wins even though the cached pack is "newer".
    const pick = svc.getPuzzleSync('ultimate');
    expect(pick.tierCertified).toBe(true);
    expect(pick.source).toBe('bundled_pack');
    expect(pick.puzzle_id).not.toBe('legacy:ultimate:0001');
  });

  test('uncertified pack content is still served when nothing certified is left, and is flagged', async () => {
    const storage = makeMemoryStorage();
    const legacyPack: FreePlayPackV1 = {
      schema_version: 1,
      difficulty: 'ultimate',
      version: 'legacy-only',
      puzzles: [
        {
          puzzle_id: 'legacy-only:1',
          puzzle: LEGACY_ULTIMATE_PUZZLE,
          solution: LEGACY_ULTIMATE_SOLUTION,
        },
      ],
    };

    const svc = createFreePlayPacksService({
      saveService: createSaveService({ storage }),
      bundledPacks: { ultimate: legacyPack },
    });

    const pick = svc.getPuzzleSync('ultimate');
    expect(pick.source).toBe('bundled_pack');
    expect(pick.puzzle_id).toBe('legacy-only:1');
    // Playable, uniquely solvable — and honestly NOT certified as Ultimate.
    expect(pick.tierCertified).toBe(false);
  });

  test('packs carrying the optional per-puzzle rating field round-trip unchanged', () => {
    const withRating = {
      schema_version: 1,
      difficulty: 'ultimate',
      version: 'rating-field',
      puzzles: [
        {
          puzzle_id: 'rated:1',
          puzzle: LEGACY_ULTIMATE_PUZZLE,
          solution: LEGACY_ULTIMATE_SOLUTION,
          rating: 4.5,
        },
      ],
    };
    const parsed = assertFreePlayPack(withRating);
    expect(parsed.puzzles[0]!.rating).toBe(4.5);

    // ...and a pack without it parses too (bundled packs do not carry it).
    const bundled = assertFreePlayPack(RAW_BUNDLED.ultimate);
    expect(bundled.puzzles[0]!.rating).toBeUndefined();

    const svc = createFreePlayPacksService({
      saveService: createSaveService({ storage: makeMemoryStorage() }),
      bundledPacks: { ultimate: parsed },
    });
    expect(svc.getPuzzleSync('ultimate').puzzle_id).toBe('rated:1');
  });

  test('a pack puzzle with more than one solution is skipped, not served', () => {
    const brokenThenGood: FreePlayPackV1 = {
      schema_version: 1,
      difficulty: 'novice',
      version: 'broken',
      puzzles: [
        { puzzle_id: 'broken:1', puzzle: Array.from({ length: 81 }, () => 0), solution: LEGACY_ULTIMATE_SOLUTION },
        { puzzle_id: 'ok:1', puzzle: LEGACY_ULTIMATE_PUZZLE, solution: LEGACY_ULTIMATE_SOLUTION },
      ],
    };

    const svc = createFreePlayPacksService({
      saveService: createSaveService({ storage: makeMemoryStorage() }),
      bundledPacks: { novice: brokenThenGood },
    });

    const pick = svc.getPuzzleSync('novice');
    expect(pick.puzzle_id).toBe('ok:1');
  });
});
