/**
 * One-off calibration for the Even/Odd clue ladder. Not part of the build.
 *
 * Produces the two measurements the ladder's doc comment in
 * evenOddGenerator.ts cites: the achievable clue floor (parity oracle vs
 * classic oracle on identical solution grids and removal orders), and the
 * share of puzzles at each candidate target that fall out to singles alone.
 *
 * Run: npx tsx scripts/calibrate-evenodd.ts   (from packages/sudoku-core)
 */

import { createRng } from '../src/engine/rng';
import { countSolutionsUpTo2Fast } from '../src/engine/fastSolve';
import { marksFromSolution } from '../src/engine/variants/evenOddConstraints';
import { countEvenOddSolutionsUpTo2, generateEvenOddSolution } from '../src/engine/variants/evenOddSolve';
import { solveEvenOddWithSingles } from '../src/engine/variants/evenOddSingles';
import { generateEvenOddPuzzle } from '../src/engine/variants/evenOddGenerator';
import type { CellValue } from '../src/engine/grid';

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

/** Dig as deep as possible under a given uniqueness oracle. */
function digToFloor(seed: string, oracle: 'evenodd' | 'classic'): number {
  const rng = createRng(`floor|${seed}`);
  const { solution, marks } = generateEvenOddSolution(rng);
  const arr = solution.slice() as CellValue[];
  let givens = 81;
  // Same removal order for both oracles: the order comes from a stream seeded
  // only by `seed`, so the comparison isolates the oracle.
  const order = createRng(`order|${seed}`).shuffle(Array.from({ length: 81 }, (_, k) => k));
  for (const i of order) {
    const backup = arr[i]!;
    arr[i] = 0;
    const unique =
      oracle === 'evenodd'
        ? countEvenOddSolutionsUpTo2(arr, marks) === 1
        : countSolutionsUpTo2Fast(arr) === 1;
    if (!unique) {
      arr[i] = backup;
      continue;
    }
    givens--;
  }
  return givens;
}

const FLOOR_SEEDS = 30;
const eo: number[] = [];
const cl: number[] = [];
for (let s = 0; s < FLOOR_SEEDS; s++) {
  eo.push(digToFloor(`s${s}`, 'evenodd'));
  cl.push(digToFloor(`s${s}`, 'classic'));
}
console.log('FLOOR over', FLOOR_SEEDS, 'seeds (same grids + orders)');
console.log(`  classic oracle:   min ${Math.min(...cl)}, median ${median(cl)}, max ${Math.max(...cl)}`);
console.log(`  even/odd oracle:  min ${Math.min(...eo)}, median ${median(eo)}, max ${Math.max(...eo)}`);

const TARGETS = (process.env.TARGETS ?? '26,22,19,17,15,13').split(',').map(Number);
const SAMPLES = Number(process.env.SAMPLES ?? 30);
const ATTEMPTS = Number(process.env.ATTEMPTS ?? 16);
console.log(
  `\nSINGLES-SOLVABLE SHARE (${SAMPLES} puzzles per target, maxAttempts=${ATTEMPTS})`,
);
console.log('  singles% counts ONLY puzzles that actually reached the target -');
console.log('  a missed target returns MORE clues, i.e. an easier board, which would');
console.log('  otherwise inflate the number exactly where the ladder is weakest.');
for (const target of TARGETS) {
  let singles = 0;
  let met = 0;
  let missed = 0;
  const overshoot: number[] = [];
  const times: number[] = [];
  for (let s = 0; s < SAMPLES; s++) {
    const t0 = performance.now();
    const p = generateEvenOddPuzzle('novice', {
      seed: `cal-${target}-${s}`,
      targetGivens: target,
      maxAttempts: ATTEMPTS,
    });
    times.push(performance.now() - t0);
    if (!p.metClueTarget) {
      missed++;
      overshoot.push(p.givens - target);
      continue;
    }
    met++;
    if (solveEvenOddWithSingles(p.puzzle, p.marks).solved) singles++;
  }
  const pct = met > 0 ? Math.round((singles / met) * 100) : NaN;
  const over = overshoot.length > 0 ? ` (median overshoot +${median(overshoot)})` : '';
  console.log(
    `  ${String(target).padStart(2)} clues: singles ${String(pct).padStart(3)}% of ${met} met   missed ${missed}/${SAMPLES}   median ${Math.round(median(times))}ms / max ${Math.round(Math.max(...times))}ms${over}`,
  );
}
