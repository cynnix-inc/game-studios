/**
 * Calibration for the Killer cage ladder. Not part of the build.
 *
 * Reports, per tier: how often generation succeeds, how many attempts and how long it takes, the
 * cage-size shape produced, and the share of puzzles that fall out to singles alone (the honest
 * lower bound the tier copy is written against).
 *
 * Run: npx tsx scripts/calibrate-killer.ts   (from packages/sudoku-core)
 */

import { KILLER_DIFFICULTIES, generateKillerPuzzle } from '../src/engine/variants/killerGenerator';
import { solveKillerWithSingles } from '../src/engine/variants/killerSingles';
import { cageSizeHistogram } from '../src/engine/variants/killerConstraints';

const SAMPLES = Number(process.env.SAMPLES ?? 20);

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
}

for (const tier of KILLER_DIFFICULTIES) {
  let singles = 0;
  let failures = 0;
  const times: number[] = [];
  const attempts: number[] = [];
  const cageCounts: number[] = [];
  const meanSizes: number[] = [];

  for (let s = 0; s < SAMPLES; s++) {
    const t0 = performance.now();
    try {
      const p = generateKillerPuzzle(tier, { seed: `cal-${tier}-${s}` });
      times.push(performance.now() - t0);
      attempts.push(p.attempts);
      cageCounts.push(p.cageCount);
      const hist = cageSizeHistogram(p.cages);
      const total = hist.reduce((a, b) => a + b, 0);
      meanSizes.push(hist.reduce((acc, n, size) => acc + n * size, 0) / total);
      if (solveKillerWithSingles(p.puzzle, p.cages, p.cageOf).solved) singles++;
    } catch {
      failures++;
      times.push(performance.now() - t0);
    }
  }

  const made = SAMPLES - failures;
  const pct = made > 0 ? Math.round((singles / made) * 100) : NaN;
  console.log(
    `${tier.padEnd(9)} singles ${String(pct).padStart(3)}% of ${made}  failed ${failures}/${SAMPLES}  ` +
      `attempts med ${median(attempts)} max ${Math.max(...attempts, 0)}  ` +
      `time med ${Math.round(median(times))}ms max ${Math.round(Math.max(...times, 0))}ms  ` +
      `cages ${Math.round(median(cageCounts))} mean size ${median(meanSizes).toFixed(2)}`,
  );
}
