import {
  assertGrid,
  boxOf,
  cageOfCell,
  candidatesForCell,
  colOf,
  COMBINATIONS,
  isEvenOddSolved,
  isKillerSolved,
  rowOf,
  solveEvenOddWithSingles,
  solveKillerWithSingles,
  validateCages,
  type EvenOddSinglesStep,
  type KillerCages,
} from '@cynnix-studios/sudoku-core';

import type { LogicHintStep, LogicHintUnavailableReason } from './logicHint';
import type { VariantContext } from './variantRules';

function placement(
  technique: LogicHintStep['technique'],
  cell: number,
  title: string,
  prompt: string,
  explanation: string,
  cells: readonly number[] = [cell],
): LogicHintStep {
  return {
    kind: 'step', technique, prompt, title, body: `${title} — ${explanation}`,
    focusCell: cell, cells: [...cells], placesDigit: true, digits: [], elimCells: [], chainLinks: null,
  };
}

// Both variant solvers log the unit that forced a hidden single. Only consume
// their *first* step. Later steps depend on placements the player has yet to make.
function hiddenSingle(step: EvenOddSinglesStep, rule: string): LogicHintStep {
  const unit = step.unit!.kind === 'col' ? 'column' : step.unit!.kind;
  const clue = placement(
    'HIDDEN_SINGLE', step.cell, 'Hidden single',
    `Which missing digit fits only here in this ${unit}?`,
    `Check each empty square in this ${unit}. ${rule} One missing digit fits only in the selected square.`,
  );
  const group = units.find((u) => u.name === unit && u.cells.includes(step.cell));
  return { ...clue, support: group?.cells };
}

function parityHint(puzzle: readonly number[], marks: readonly boolean[]): LogicHintStep | LogicHintUnavailableReason {
  const result = solveEvenOddWithSingles(puzzle, marks);
  if (result.contradiction) return 'board_broken';
  const step = result.steps[0];
  if (!step) return 'beyond_engine';
  if (step.rule === 'hidden-single') {
    return hiddenSingle(step, 'Check for repeats and remember that circled squares take even digits and the rest take odd digits.');
  }
  const even = marks[step.cell];
  return placement(
    'NAKED_SINGLE', step.cell, 'Parity single',
    `Which ${even ? 'even' : 'odd'} digit still fits here?`,
    `This square ${even ? 'has a circle, so it needs an even digit' : 'has no circle, so it needs an odd digit'}. Cross out the digits in its row, column and box. Only one remains.`,
  );
}

const units = [
  { name: 'row', index: rowOf },
  { name: 'column', index: colOf },
  { name: 'box', index: (cell: number) => boxOf(rowOf(cell), colOf(cell)) },
].flatMap(({ name, index }) => {
  const groups = Array.from({ length: 9 }, () => [] as number[]);
  for (let cell = 0; cell < 81; cell++) groups[index(cell)]!.push(cell);
  return groups.map((cells) => ({ name, cells }));
});

// Each unit totals forty-five. Count each fully enclosed cage exactly once.
// If one empty square remains outside those cages, its value is forced.
function ruleOf45(puzzle: readonly number[], cages: KillerCages, cageOf: readonly number[]): LogicHintStep | null {
  for (const { name, cells } of units) {
    const enclosed = new Set(cells.map((cell) => cageOf[cell]!));
    for (const id of enclosed) {
      if (!cages[id]!.cells.every((cell) => cells.includes(cell))) enclosed.delete(id);
    }
    // At least one enclosed cage must still have work to do. Otherwise this is just a full house.
    if (!Array.from(enclosed).some((id) => cages[id]!.cells.some((cell) => !puzzle[cell]))) continue;
    const outside = cells.filter((cell) => !enclosed.has(cageOf[cell]!));
    const empty = outside.filter((cell) => !puzzle[cell]);
    if (empty.length !== 1) continue;
    const extra = outside.length > 1 ? ' Add the filled digits outside those cages.' : '';
    return placement(
      'RULE_OF_45', empty[0]!, 'Rule of forty-five',
      `What completes this ${name}’s total of forty-five?`,
      `Add the totals of the cages entirely inside this ${name}.${extra} Subtract that sum from forty-five to find the selected square.`,
      cells,
    );
  }
  return null;
}

// A fixed combination can teach an elimination even on a blank Killer board.
// Never imply which square gets which digit, or charge for an already exhausted deduction.
function cageCombination(puzzle: readonly number[], cages: KillerCages): LogicHintStep | null {
  for (const { cells, sum } of cages) {
    const empty = cells.filter((cell) => !puzzle[cell]);
    if (empty.length < 2) continue;
    const filled = cells.map((cell) => puzzle[cell]!).filter(Boolean);
    const remaining = sum - filled.reduce((a, b) => a + b, 0);
    const used = filled.reduce((mask, d) => mask | (1 << (d - 1)), 0);
    const combinations = COMBINATIONS[empty.length]![remaining]!.filter((mask) => !(mask & used));
    if (combinations.length !== 1) continue;
    const digits = Array.from({ length: 9 }, (_, i) => i + 1).filter((d) => combinations[0]! & (1 << (d - 1)));
    const eliminations: Record<number, number[]> = {};
    for (const cell of empty) {
      const removed = candidatesForCell(puzzle, cell).filter((d) => !digits.includes(d));
      if (removed.length) eliminations[cell] = removed;
    }
    const elimCells = Object.keys(eliminations).map(Number);
    if (!elimCells.length) continue;
    const title = 'Cage combination';
    return {
      kind: 'step', technique: 'CAGE_COMBINATION', title,
      prompt: `Which different digits can make ${remaining} in these ${empty.length} empty squares?`,
      body: `${title} — ${filled.length ? 'Subtract the filled digits from the cage total. ' : ''}The only set of different digits that adds up to ${remaining} is ${digits.join(', ')}. Pencil them in where they fit.`,
      cells: [...cells], focusCell: elimCells[0]!, placesDigit: false, digits, elimCells, eliminations, chainLinks: null,
    };
  }
  return null;
}

function killerHint(puzzle: readonly number[], cages: KillerCages, cageOf: readonly number[]): LogicHintStep | LogicHintUnavailableReason {
  // Prefer an actual subtraction over a singleton cage when both are available.
  const remainders = cages.filter(({ cells }) => cells.filter((cell) => !puzzle[cell]).length === 1);
  const cage = remainders.find(({ cells }) => cells.length > 1) ?? remainders[0];
  if (cage) {
    const cell = cage.cells.find((i) => !puzzle[i])!;
    return placement(
      'CAGE_REMAINDER', cell, 'Cage total', 'Which digit completes this cage?',
      cage.cells.length === 1
        ? 'This cage contains just one square. Its digit must match the small total in the corner.'
        : 'Add the digits already inside the dotted outline. Subtract them from the small total in the corner.',
      cage.cells,
    );
  }

  const total = ruleOf45(puzzle, cages, cageOf);
  if (total) return total;
  const result = solveKillerWithSingles(puzzle, cages, cageOf);
  if (result.contradiction) return 'board_broken';
  const step = result.steps[0];
  if (!step) return cageCombination(puzzle, cages) ?? 'beyond_engine';
  if (step.rule === 'hidden-single') {
    return hiddenSingle(step, 'Rule out repeats and digits that cannot fit their cage totals.');
  }
  return placement(
    'NAKED_SINGLE', step.cell, 'Cage single', 'Which digit fits here and keeps this cage possible?',
    'List the ways to make the remaining cage total without repeats. Cross out digits used in this square’s row, column or box. Only one fits.',
    cages[cageOf[step.cell]!]!.cells,
  );
}

/**
 * The stored solution witnesses that this position can still be completed, avoiding a search
 * on a nearly empty Killer puzzle. Only visible clues and current entries reach the deductions.
 * Never run a classic uniqueness technique on a board defined by parity or cage totals.
 */
export function constraintHint(
  variant: 'even-odd' | 'killer',
  puzzle: readonly number[],
  ctx?: VariantContext,
  solution?: readonly number[],
): LogicHintStep | LogicHintUnavailableReason {
  if (!solution || !ctx) return 'variant_unrated';
  assertGrid(puzzle);
  assertGrid(solution);
  if (puzzle.some((d, i) => d !== 0 && d !== solution[i])) return 'board_broken';
  if (variant === 'even-odd') {
    const marks = ctx.parityMarks;
    if (!marks) return 'variant_unrated';
    if (!isEvenOddSolved(solution, marks)) return 'board_broken';
    return puzzle.includes(0) ? parityHint(puzzle, marks) : 'already_solved';
  }
  const { cages, cageOf } = ctx;
  if (!cages) return 'variant_unrated';
  if (!validateCages(cages).ok || !isKillerSolved(solution, cages)) return 'board_broken';
  const index = cageOfCell(cages);
  if (cageOf && (cageOf.length !== 81 || index.some((id, i) => id !== cageOf[i]))) return 'board_broken';
  return puzzle.includes(0) ? killerHint(puzzle, cages, index) : 'already_solved';
}
