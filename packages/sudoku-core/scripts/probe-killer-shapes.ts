/**
 * Which (minSize, maxSize) cage shapes are actually generatable, and how hard the results are.
 * Not part of the build. Bounded by a wall-clock budget per combination so an unviable shape
 * reports as unviable instead of running for hours.
 *
 * Run: npx tsx scripts/probe-killer-shapes.ts   (from packages/sudoku-core)
 */

import { createRng } from '../src/engine/rng';
import { generateSolutionGrid } from '../src/engine/fastSolve';
import { cageOfCell, cageSumsFromSolution, validateCages } from '../src/engine/variants/killerConstraints';
import { countKillerSolutionsUpTo2, partitionIntoCages } from '../src/engine/variants/killerSolve';
import { solveKillerWithSingles } from '../src/engine/variants/killerSingles';

const BUDGET_MS = Number(process.env.BUDGET_MS ?? 20_000);
const WANT = Number(process.env.WANT ?? 12);

const COMBOS: Array<[number, number]> = [
  [1, 2],
  [1, 3],
  [2, 3],
  [2, 4],
  [3, 4],
  [2, 5],
  [3, 5],
  [4, 5],
];

console.log(`per combo: up to ${WANT} puzzles or ${BUDGET_MS}ms, whichever first`);

for (const [minSize, maxSize] of COMBOS) {
  const start = performance.now();
  let made = 0;
  let singles = 0;
  let tries = 0;
  let singletonTotal = 0;
  const times: number[] = [];

  while (made < WANT && performance.now() - start < BUDGET_MS) {
    const t0 = performance.now();
    const rng = createRng(`shape|${minSize}|${maxSize}|${tries}`);
    tries++;
    const solution = generateSolutionGrid(rng);
    const groups = partitionIntoCages(solution, rng, maxSize, minSize);
    const cages = cageSumsFromSolution(groups, solution);
    if (!validateCages(cages).ok) continue;
    const cageOf = cageOfCell(cages);
    const empty = Array.from({ length: 81 }, () => 0);
    if (countKillerSolutionsUpTo2(empty, cages, cageOf) !== 1) continue;
    made++;
    times.push(performance.now() - t0);
    singletonTotal += groups.filter((g) => g.length === 1).length;
    if (solveKillerWithSingles(empty, cages, cageOf).solved) singles++;
  }

  const elapsed = Math.round(performance.now() - start);
  const rate = tries > 0 ? ((made / tries) * 100).toFixed(1) : '0';
  const pct = made > 0 ? Math.round((singles / made) * 100) : NaN;
  console.log(
    `min ${minSize} max ${maxSize}: made ${made}/${tries} tries (${rate}%)  singles ${pct}%  ` +
      `singletons/puzzle ${made > 0 ? (singletonTotal / made).toFixed(1) : '-'}  elapsed ${elapsed}ms`,
  );
}
