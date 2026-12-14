export * from './engine/grid';
export * from './engine/candidates';
export * from './engine/solver';
export * from './engine/generator';
export * from './engine/serialize';
export * from './engine/difficulty';
export * from './engine/scoring';
export * from './engine/moveLog';
export * from './engine/runTimer';
export * from './engine/utc';
export * from './engine/puzzleKeys';
export * from './engine/puzzleEquivalence';
export * from './engine/dailyValidation';
export * from './engine/dailyDifficultySchedule';
export * from './engine/dailyCachePolicy';
export * from './engine/freePlayPacksValidation';
export * from './engine/puzzleContract';
export * from './engine/uniqueness';
export * from './engine/techniqueSolver/subset';
export * from './engine/rng';
export * from './engine/fastSolve';
export * from './engine/techniqueSolver/contract';
export * from './engine/techniqueSolver/rate';
export * from './engine/generatorRated';

// Sudoku X (diagonal variant). Separate from the classic engine above: its own
// constraint set, solver, singles probe and generator.
export * from './engine/variants/xConstraints';
export * from './engine/variants/xSolve';
export * from './engine/variants/xSingles';
export * from './engine/variants/xGenerator';

// Windoku (hyper Sudoku: four extra 3x3 windows). Same shape as Sudoku X: its
// own constraint set, solver, singles probe and generator, rated by `rateW`.
export * from './engine/variants/windokuConstraints';
export * from './engine/variants/windokuSolve';
export * from './engine/variants/windokuSingles';
export * from './engine/variants/windokuGenerator';

// Even/Odd (marked cells take even digits, unmarked take odd). Same four-file
// shape as the variants above, but it adds no unit — it restricts which digits
// a cell may hold, so the mark set travels as an argument beside the grid and
// there is no technique rater for it yet (see evenOddGenerator.ts).
export * from './engine/variants/evenOddConstraints';
export * from './engine/variants/evenOddSolve';
export * from './engine/variants/evenOddSingles';
export * from './engine/variants/evenOddGenerator';

// Killer (the board is partitioned into cages, each with a target sum; no given digits at all).
// Same four-file shape again, but the puzzle IS the cage layout: there is nothing to dig, so
// uniqueness is enforced by construct-and-test rather than per-removal, and difficulty is tiered
// on cage structure rather than clue count.
export * from './engine/variants/killerConstraints';
export * from './engine/variants/killerSolve';
export * from './engine/variants/killerSingles';
export * from './engine/variants/killerGenerator';
export * from './engine/killerPacksValidation';





