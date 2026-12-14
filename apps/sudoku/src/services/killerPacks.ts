/** Verified starter and web packs are shared. Deals and generated stock belong to each player. */
import { createSaveService, fetchWithTimeout } from '@cynnix-studios/game-foundation';
import {
  assertKillerPack,
  DIFFICULTIES,
  cageOfCell,
  type Difficulty,
  type KillerCage,
  type KillerPackV1,
} from '@cynnix-studios/sudoku-core';

import catalogue from '../killerPacks/refills.json';
import { includeSyncedWins, puzzleReserve, type PuzzleReserve } from './puzzleReserve';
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

// These hashes are pinned in the app after the pack builder proves every cage
// layout has a unique solution. A cache read is subject to the same check.
async function verifiedRefill(d: Difficulty, body: string) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  const hex = [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join('');
  if (hex !== catalogue.hashes[d]) throw new Error('Killer pack checksum mismatch');
  const pack = assertKillerPack(JSON.parse(body));
  if (pack.difficulty !== d || pack.version !== catalogue.version)
    throw new Error('Unexpected Killer pack');
  return pack;
}

export function createKillerPacksService(
  saveService = createSaveService(),
  reserve?: PuzzleReserve,
) {
  const history = createPlayHistory(saveService, 'killer');
  const refills = new Map<Difficulty, KillerPackV1>();
  const pending = new Map<Difficulty, Promise<void>>();
  const slot = (d: Difficulty) => 'killer:pack:' + d;
  const verifiedBoards = (d: Difficulty) => [
    ...killerPackFor(d).puzzles,
    ...(refills.get(d)?.puzzles ?? []),
  ];
  const inventory = (d: Difficulty) => {
    const puzzles = verifiedBoards(d);
    const ranks = history.ranks(d);
    includeSyncedWins('killer', puzzles, ranks);
    return { puzzles, ranks, unseen: puzzles.filter((p) => !ranks.has(p.puzzle_id)) };
  };

  async function download(d: Difficulty) {
    const url = '/puzzles/killer/' + catalogue.version + '/' + d + '.json';
    const response = await fetchWithTimeout(url, undefined, {
      timeoutMs: 10000,
      maxAttempts: 2,
      idempotent: true,
    });
    if (!response.ok) return;
    const body = await response.text();
    refills.set(d, await verifiedRefill(d, body));
    reserve?.updated('killer', d, inventory(d).unseen.length);
    await saveService.local.write({ gameKey: 'sudoku', slot: slot(d), data: { body } });
  }

  function refresh(d: Difficulty) {
    if (refills.has(d) || typeof window === 'undefined' || !globalThis.crypto?.subtle) return;
    if (!pending.has(d)) {
      pending.set(
        d,
        download(d)
          .catch(() => undefined)
          .finally(() => {
            pending.delete(d);
          }),
      );
    }
    return pending.get(d);
  }

  return {
    refresh,
    verifiedBoards,
    async initFromStorage() {
      await Promise.all([
        history.initFromStorage(),
        ...DIFFICULTIES.map(async (d) => {
          if (refills.has(d)) return;
          try {
            const cached = await saveService.local.read<{ body: string }>('sudoku', slot(d));
            if (cached?.data.body) refills.set(d, await verifiedRefill(d, cached.data.body));
          } catch {
            // Missing, corrupt and previously versioned web packs can be replaced on demand.
          }
        }),
      ]);
    },
    maintainSupply(d: Difficulty) {
      void refresh(d);
      reserve?.maintain('killer', d, inventory(d).unseen.length);
    },
    getPuzzleSync(
      difficulty: Difficulty,
      pick: (count: number) => number = (count) => Math.floor(Math.random() * count),
    ): KillerSelection {
      void refresh(difficulty);
      const { puzzles, ranks, unseen } = inventory(difficulty);
      const fresh = unseen.length ? undefined : reserve?.take('killer', difficulty, puzzles);
      const repeat = !fresh?.cages && unseen.length === 0;
      const chosen = fresh?.cages
        ? { ...fresh, cages: fresh.cages }
        : repeat
          ? puzzles.reduce((a, b) => (ranks.get(a.puzzle_id)! <= ranks.get(b.puzzle_id)! ? a : b))
          : unseen[Math.max(0, Math.min(unseen.length - 1, Math.floor(pick(unseen.length))))]!;
      if (!fresh?.cages) history.record(difficulty, chosen.puzzle_id);
      reserve?.maintain('killer', difficulty, Math.max(0, unseen.length - 1));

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

const killerPacksService = createKillerPacksService(createSaveService(), puzzleReserve);
export const verifiedKillerBoards = killerPacksService.verifiedBoards;
export const maintainKillerSupply = killerPacksService.maintainSupply;
export const getKillerPuzzle = killerPacksService.getPuzzleSync;
export const initKillerPacks = killerPacksService.initFromStorage;
