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
 * Randomize unseen boards, then replay the least recently served one. Persist the order across
 * sessions independently of the active game save.
 */

import { createSaveService } from '@cynnix-studios/game-foundation';
import {
  assertKillerPack,
  cageOfCell,
  type Difficulty,
  type KillerCage,
  type KillerPackV1,
} from '@cynnix-studios/sudoku-core';

import { createPlayHistory } from './freeplayPlayed';

import bundledNovice from '../killerPacks/bundled/novice.json';
import bundledSkilled from '../killerPacks/bundled/skilled.json';
import bundledAdvanced from '../killerPacks/bundled/advanced.json';
import bundledExpert from '../killerPacks/bundled/expert.json';
import bundledFiendish from '../killerPacks/bundled/fiendish.json';
import bundledUltimate from '../killerPacks/bundled/ultimate.json';

export type KillerSelection = {
  puzzleId: string;
  /** Used for deal rotation only. A previously dealt board may be unfinished. */
  repeat: boolean;
  /** Starting grid: 0 where the player works it out, a revealed digit where the tier gives one. */
  puzzle: number[];
  solution: number[];
  cages: KillerCage[];
  cageOf: number[];
  /** Length 81, true where the pack revealed a digit. */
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

export function killerPackFor(difficulty: Difficulty): KillerPackV1 {
  const hit = parsed.get(difficulty);
  if (hit) return hit;
  const pack = assertKillerPack(RAW_PACKS[difficulty]);
  if (pack.difficulty !== difficulty) throw new Error('Killer pack difficulty mismatch');
  parsed.set(difficulty, pack);
  return pack;
}

/** How many boards a tier ships. Exposed for tests and diagnostics. */
export function killerPackSize(difficulty: Difficulty): number {
  return killerPackFor(difficulty).puzzles.length;
}

export function createKillerPacksService(saveService = createSaveService()) {
  const history = createPlayHistory(saveService, 'killer');
  return {
    initFromStorage: history.initFromStorage,
    getPuzzleSync(
      difficulty: Difficulty,
      pick: (count: number) => number = (count) => Math.floor(Math.random() * count),
    ): KillerSelection {
      const { puzzles } = killerPackFor(difficulty);
      const ranks = history.ranks(difficulty);
      const unseen = puzzles.filter((p) => !ranks.has(p.puzzle_id));
      const repeat = unseen.length === 0;
      const chosen = repeat
        ? puzzles.reduce((a, b) => (ranks.get(a.puzzle_id)! < ranks.get(b.puzzle_id)! ? a : b))
        : unseen[Math.max(0, Math.min(unseen.length - 1, Math.floor(pick(unseen.length))))]!;
      history.record(difficulty, chosen.puzzle_id);

      const cages: KillerCage[] = chosen.cages.map((c) => ({ cells: [...c.cells], sum: c.sum }));
      return {
        puzzleId: chosen.puzzle_id,
        repeat,
        puzzle: [...chosen.puzzle],
        solution: [...chosen.solution],
        cages,
        cageOf: cageOfCell(cages),
        givensMask: chosen.puzzle.map((v) => v !== 0),
      };
    },
  };
}

const killerPacksService = createKillerPacksService();
export const getKillerPuzzle = killerPacksService.getPuzzleSync;
export const initKillerPacks = killerPacksService.initFromStorage;
