/**
 * Feasibility probe for Killer generation. Not part of the build.
 *
 * Answers the two questions the generator's design depends on: how often does a random cage
 * partition pin down exactly one solution with NO given digits, and how does the maximum cage size
 * move that? Run: npx tsx scripts/probe-killer.ts   (from packages/sudoku-core)
 */

import { createRng } from '../src/engine/rng';
import { generateSolutionGrid } from '../src/engine/fastSolve';
import { cageSumsFromSolution, cageOfCell, validateCages } from '../src/engine/variants/killerConstraints';
import { countKillerSolutionsUpTo2, partitionIntoCages } from '../src/engine/variants/killerSolve';

const SAMPLES = Number(process.env.SAMPLES ?? 40);
const SIZES = (process.env.SIZES ?? '2,3,4,5,6').split(',').map(Number);

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
}

for (const maxSize of SIZES) {
  let unique = 0;
  let multi = 0;
  let unknown = 0;
  let invalid = 0;
  const times: number[] = [];
  const cageCounts: number[] = [];

  for (let s = 0; s < SAMPLES; s++) {
    const rng = createRng(`killer-probe|${maxSize}|${s}`);
    const solution = generateSolutionGrid(rng);
    const groups = partitionIntoCages(solution, rng, maxSize);
    const cages = cageSumsFromSolution(groups, solution);
    const v = validateCages(cages);
    if (!v.ok) {
      invalid++;
      continue;
    }
    cageCounts.push(cages.length);
    const cageOf = cageOfCell(cages);
    const empty = Array.from({ length: 81 }, () => 0);
    const t0 = performance.now();
    const n = countKillerSolutionsUpTo2(empty, cages, cageOf);
    times.push(performance.now() - t0);
    if (n === 1) unique++;
    else if (n === 'unknown') unknown++;
    else multi++;
  }

  console.log(
    `maxSize ${maxSize}: unique ${unique}/${SAMPLES}  multi ${multi}  unknown ${unknown}  invalid ${invalid}  ` +
      `median ${Math.round(median(times))}ms  max ${Math.round(Math.max(...times, 0))}ms  cages~${Math.round(median(cageCounts))}`,
  );
}
