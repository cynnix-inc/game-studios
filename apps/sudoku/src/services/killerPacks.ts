/**
 * Serves Killer boards from the bundled packs.
 *
 * Deliberately much smaller than `freeplayPacks.ts`. That service fetches updated packs over the
 * network, caches them with etags and falls back to the bundled copies; Killer has no remote packs
 * to fetch, so this reads the bundled files and nothing else. When remote Killer packs exist, this
 * is where that grows — the selection and validation seam is already the same shape.
 *
 * WHY PACKS AT ALL: Killer cannot generate on the device fast enough (the hardest tier measured
 * ~13s per board). See `killerPacksValidation.ts` in the engine.
 *
 * Selection is random per call rather than sequential: with twelve boards per tier, "the next one"
 * would make the order predictable across a reinstall, and there is no per-puzzle completion index
 * for this variant yet to do better than that honestly.
 */

import {
  assertKillerPack,
  cageOfCell,
  type Difficulty,
  type KillerCage,
  type KillerPackV1,
} from '@cynnix-studios/sudoku-core';

import bundledNovice from '../killerPacks/bundled/novice.json';
import bundledSkilled from '../killerPacks/bundled/skilled.json';
import bundledAdvanced from '../killerPacks/bundled/advanced.json';
import bundledExpert from '../killerPacks/bundled/expert.json';
import bundledFiendish from '../killerPacks/bundled/fiendish.json';
import bundledUltimate from '../killerPacks/bundled/ultimate.json';

export type KillerSelection = {
  puzzleId: string;
  /** All zeros: a Killer board has no given digits. */
  puzzle: number[];
  solution: number[];
  cages: KillerCage[];
  cageOf: number[];
  /** Length 81, all false. Kept so the shape matches every other puzzle source. */
  givensMask: boolean[];
};

const RAW_PACKS: Record<Difficulty, unknown> = {
  novice: bundledNovice,
  skilled: bundledSkilled,
  advanced: bundledAdvanced,
  expert: bundledExpert,
  fiendish: bundledFiendish,
  ultimate: bundledUltimate,
};

/**
 * Parsed once, lazily, and cached. `assertKillerPack` is the same validator the build-time gate
 * uses, so a pack that somehow shipped malformed fails here loudly rather than rendering a broken
 * board.
 */
const parsed = new Map<Difficulty, KillerPackV1>();

function packFor(difficulty: Difficulty): KillerPackV1 {
  const hit = parsed.get(difficulty);
  if (hit) return hit;
  const pack = assertKillerPack(RAW_PACKS[difficulty]);
  parsed.set(difficulty, pack);
  return pack;
}

/** How many boards a tier ships. Exposed for tests and diagnostics. */
export function killerPackSize(difficulty: Difficulty): number {
  return packFor(difficulty).puzzles.length;
}

/**
 * Picks a board for a tier.
 *
 * `pick` is injectable so tests can be deterministic without stubbing global randomness.
 */
export function getKillerPuzzle(
  difficulty: Difficulty,
  pick: (count: number) => number = (count) => Math.floor(Math.random() * count),
): KillerSelection {
  const pack = packFor(difficulty);
  const index = Math.max(0, Math.min(pack.puzzles.length - 1, Math.floor(pick(pack.puzzles.length))));
  const chosen = pack.puzzles[index]!;

  const cages: KillerCage[] = chosen.cages.map((c) => ({ cells: [...c.cells], sum: c.sum }));
  return {
    puzzleId: chosen.puzzle_id,
    puzzle: Array.from({ length: 81 }, () => 0),
    solution: [...chosen.solution],
    cages,
    cageOf: cageOfCell(cages),
    givensMask: Array.from({ length: 81 }, () => false),
  };
}
