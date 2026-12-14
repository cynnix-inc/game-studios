import {
  assertKillerPuzzleContract,
  countEvenOddSolutionsUpTo2,
  countSolutionsUpTo2Fast,
  countWindokuSolutionsUpTo2,
  countXSolutionsUpTo2,
  isKillerSolved,
  isWindokuSolved,
  isXSolved,
  marksFromSolution,
  parseGrid,
  validateCages,
  type KillerCages,
} from '@cynnix-studios/sudoku-core';

import { verifiedKillerBoards } from './killerPacks';
import type { InProgressSaveV1 } from './saves';

type FreeSave = Extract<InProgressSaveV1, { mode: 'free' }>;

export function isSavedCageList(raw: unknown): raw is KillerCages {
  return (
    Array.isArray(raw) &&
    raw.length > 0 &&
    raw.length <= 81 &&
    raw.every(
      (c) => Number.isInteger(c?.sum) && Array.isArray(c.cells) && c.cells.every(Number.isInteger),
    ) &&
    validateCages(raw).ok
  );
}

function sameLayout(a: KillerCages, b: KillerCages): boolean {
  return (
    a.length === b.length &&
    a.every((cage, i) => {
      const other = b[i]!;
      return (
        cage.sum === other.sum &&
        cage.cells.length === other.cells.length &&
        cage.cells.every((cell, j) => cell === other.cells[j])
      );
    })
  );
}

function restoreKiller(
  saved: FreeSave,
  givens: number[],
  solution: readonly number[],
): KillerCages {
  // Older saves omitted cages. A partial board alone cannot identify a puzzle,
  // especially on Ultimate where all 81 cells start empty.
  const matches = verifiedKillerBoards(saved.difficulty).filter(
    (p) =>
      p.solution.every((d, i) => d === solution[i]) && p.puzzle.every((d, i) => d === givens[i]),
  );
  const cages = saved.killerCages ?? (matches.length === 1 ? matches[0]!.cages : undefined);
  if (!cages || !isKillerSolved(solution, cages))
    throw new Error('Missing or inconsistent Killer cages');

  // The pack quality gate proves uniqueness for each shipped layout. Re-proving it
  // on the phone can take seconds. Verify unknown layouts, including retired and locally generated games.
  if (!matches.some((p) => sameLayout(p.cages, cages))) {
    assertKillerPuzzleContract(solution, cages, givens);
  }
  return cages;
}

/** Validate the original puzzle, preserving every player entry, even an incorrect guess. */
export function checkedFreePlayRules(saved: FreeSave): { killerCages?: KillerCages } {
  const board = parseGrid(saved.serializedPuzzle);
  const solution = parseGrid(saved.serializedSolution);
  const mask = saved.givensMask;
  if (mask.length !== 81 || mask.some((v) => typeof v !== 'boolean'))
    throw new Error('Invalid clue mask');
  if (solution.includes(0) || countSolutionsUpTo2Fast(solution) !== 1)
    throw new Error('Invalid solution');
  if (board.some((d, i) => mask[i] && d !== solution[i]))
    throw new Error('Clue does not match solution');
  const givens = board.map((d, i) => (mask[i] ? d : 0));

  switch (saved.variantId ?? 'classic') {
    case 'classic':
      if (countSolutionsUpTo2Fast(givens) === 1) return {};
      break;
    case 'sudoku-x':
      if (isXSolved(solution) && countXSolutionsUpTo2(givens) === 1) return {};
      break;
    case 'windoku':
      if (isWindokuSolved(solution) && countWindokuSolutionsUpTo2(givens) === 1) return {};
      break;
    case 'even-odd':
      if (countEvenOddSolutionsUpTo2(givens, marksFromSolution(solution)) === 1) return {};
      break;
    case 'killer':
      return { killerCages: restoreKiller(saved, givens, solution) };
  }
  throw new Error('Cannot verify saved puzzle under its original rules');
}
