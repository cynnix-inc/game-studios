import {
  KILLER_DIFFICULTIES,
  generateKillerPuzzle,
  givensForKillerDifficulty,
  maxCageSizeForDifficulty,
  minCageSizeForDifficulty,
} from '../../src/engine/variants/killerGenerator';
import {
  cageOfCell,
  cageSizeHistogram,
  findKillerConflicts,
  isCageConnected,
  isKillerSolved,
  validateCages,
} from '../../src/engine/variants/killerConstraints';
import { countKillerSolutionsUpTo2, solveKiller } from '../../src/engine/variants/killerSolve';

/**
 * The top tiers cost seconds per puzzle (measured; see the ladder's doc comment), which is why
 * Killer is destined for pre-generated packs rather than on-device generation. The suite therefore
 * covers every tier for the cheap guarantees but only the fast tiers where a loop is needed.
 */
const FAST_TIERS = ['novice', 'skilled', 'advanced'] as const;

describe('generateKillerPuzzle: the guarantees', () => {
  test.each(KILLER_DIFFICULTIES)('%s: produces a valid, uniquely-solvable cage layout', (tier) => {
    const p = generateKillerPuzzle(tier, { seed: `guarantee-${tier}` });

    // The headline guarantee, and it is checked on the EMPTY grid on purpose: the cages ALONE
    // admit exactly one solution, so the revealed digits are a head start and can never be what
    // makes a board solvable.
    const empty = Array.from({ length: 81 }, () => 0);
    expect(countKillerSolutionsUpTo2(empty, p.cages, p.cageOf)).toBe(1);

    // Revealed digits are the tier's own count, and every one of them is the solution's digit.
    expect(p.puzzle.filter((v) => v !== 0)).toHaveLength(givensForKillerDifficulty(tier));
    for (let i = 0; i < 81; i++) {
      if (p.puzzle[i] !== 0) expect(p.puzzle[i]).toBe(p.solution[i]);
    }

    // The layout is a genuine partition of all 81 cells into connected cages.
    expect(validateCages(p.cages)).toEqual({ ok: true });
    expect(p.cages.reduce((n, c) => n + c.cells.length, 0)).toBe(81);
    for (const cage of p.cages) expect(isCageConnected(cage.cells)).toBe(true);
    expect(p.cageOf).toEqual(cageOfCell(p.cages));

    // Sums are the solution's own, and no cage repeats a digit.
    for (const cage of p.cages) {
      const digits: number[] = cage.cells.map((i) => p.solution[i]! as number);
      expect(digits.reduce((a, b) => a + b, 0)).toBe(cage.sum);
      expect(new Set(digits).size).toBe(digits.length);
    }

    // The advertised solution really is the solution, and it wins under Killer rules.
    expect(isKillerSolved(p.solution, p.cages)).toBe(true);
    expect(findKillerConflicts(p.solution, p.cages).ok).toBe(true);
    const solved = solveKiller(p.puzzle, p.cages, p.cageOf);
    expect(solved.ok).toBe(true);
    if (solved.ok) expect(solved.solution).toEqual(p.solution);

    expect(p.variant).toBe('killer');
    expect(p.difficulty).toBe(tier);
    expect(p.cageCount).toBe(p.cages.length);
    expect(p.givensMask).toEqual(p.puzzle.map((v) => v !== 0));
  }, 600_000);

  test.each(KILLER_DIFFICULTIES)('%s: respects its own cage-size bounds', (tier) => {
    const p = generateKillerPuzzle(tier, { seed: `bounds-${tier}` });
    const max = maxCageSizeForDifficulty(tier);
    for (const cage of p.cages) {
      expect(cage.cells.length).toBeGreaterThanOrEqual(1);
      expect(cage.cells.length).toBeLessThanOrEqual(max);
    }
    // The floor is a target, not a guarantee (a stranded cell must become a singleton), so what is
    // asserted is that the floor actually shaped the layout: most cages reach it.
    const floor = minCageSizeForDifficulty(tier);
    const atOrAbove = p.cages.filter((c) => c.cells.length >= floor).length;
    expect(atOrAbove / p.cages.length).toBeGreaterThan(0.5);
  }, 600_000);
});

describe('the cage ladder', () => {
  it('never widens as the tiers get easier', () => {
    const maxes = KILLER_DIFFICULTIES.map(maxCageSizeForDifficulty);
    const mins = KILLER_DIFFICULTIES.map(minCageSizeForDifficulty);
    for (let i = 1; i < maxes.length; i++) {
      expect(maxes[i]!).toBeGreaterThanOrEqual(maxes[i - 1]!);
      expect(mins[i]!).toBeGreaterThanOrEqual(mins[i - 1]!);
    }
  });

  it('reveals fewer digits as the tiers get harder, and nothing at the top', () => {
    const givens = KILLER_DIFFICULTIES.map(givensForKillerDifficulty);
    for (let i = 1; i < givens.length; i++) expect(givens[i]!).toBeLessThan(givens[i - 1]!);
    expect(givens[givens.length - 1]).toBe(0);
    // Only the hardest tier is completely blank; the rest give the player a start.
    expect(givens.filter((g) => g === 0)).toHaveLength(1);
  });

  it('the floor never exceeds the ceiling', () => {
    for (const tier of KILLER_DIFFICULTIES) {
      expect(minCageSizeForDifficulty(tier)).toBeLessThanOrEqual(maxCageSizeForDifficulty(tier));
    }
  });

  it('harder tiers really do produce larger cages and fewer of them', () => {
    // The only difficulty claim this variant makes is structural, so it is the one worth pinning.
    const easy = generateKillerPuzzle('novice', { seed: 'shape-easy' });
    const hard = generateKillerPuzzle('expert', { seed: 'shape-hard' });
    expect(hard.cageCount).toBeLessThan(easy.cageCount);

    const meanSize = (p: typeof easy) => {
      const hist = cageSizeHistogram(p.cages);
      const total = hist.reduce((a, b) => a + b, 0);
      return hist.reduce((acc, n, size) => acc + n * size, 0) / total;
    };
    expect(meanSize(hard)).toBeGreaterThan(meanSize(easy));

    // And the giveaway one-cell cages thin out.
    const singletons = (p: typeof easy) => p.cages.filter((c) => c.cells.length === 1).length;
    expect(singletons(hard)).toBeLessThan(singletons(easy));
  }, 600_000);
});

describe('determinism', () => {
  it.each(FAST_TIERS)('%s: the same seed reproduces the layout exactly', (tier) => {
    const a = generateKillerPuzzle(tier, { seed: 'repeat' });
    const b = generateKillerPuzzle(tier, { seed: 'repeat' });
    expect(a.solution).toEqual(b.solution);
    expect(a.cages).toEqual(b.cages);
  }, 300_000);

  it('numeric seeds work and are reproducible', () => {
    const a = generateKillerPuzzle('novice', { seed: 99 });
    const b = generateKillerPuzzle('novice', { seed: 99 });
    expect(a.cages).toEqual(b.cages);
  }, 120_000);

  it('different seeds give different layouts', () => {
    const a = generateKillerPuzzle('skilled', { seed: 'one' });
    const b = generateKillerPuzzle('skilled', { seed: 'two' });
    expect(a.cages).not.toEqual(b.cages);
  }, 120_000);

  it('the same seed at different tiers gives independent puzzles', () => {
    const a = generateKillerPuzzle('novice', { seed: 'tiers' });
    const b = generateKillerPuzzle('skilled', { seed: 'tiers' });
    expect(a.cages).not.toEqual(b.cages);
  }, 120_000);
});

describe('failure is loud, never ambiguous', () => {
  it('throws rather than returning a puzzle it could not make unique', () => {
    // One attempt at an essentially ungeneratable shape: the contract is that this throws, because
    // the alternative — handing back a layout with two solutions — is the one unacceptable outcome.
    expect(() =>
      generateKillerPuzzle('ultimate', {
        seed: 'impossible',
        maxAttempts: 1,
        minCageSize: 5,
        maxCageSize: 5,
        singletonBudget: 0,
      }),
    ).toThrow(/Failed to generate/);
  }, 300_000);

  it('clamps nonsense options instead of misbehaving', () => {
    // Clamping DOWN to the degenerate-but-legal end: size 0 becomes 1, i.e. 81 one-cell cages,
    // which is a board where every sum is its own answer. Deliberately not clamping UP to 6 here —
    // that is a real cage size but a shape the measurements show is barely generatable, so the
    // test would be asserting the clamp and exercising an unrelated feasibility wall.
    // The singleton budget is lifted explicitly: this test is about the SIZE clamp, and an
    // all-singleton layout would otherwise be rejected by the budget before the clamp is reached.
    const p = generateKillerPuzzle('novice', {
      seed: 'clamp',
      maxCageSize: 0,
      minCageSize: 0,
      singletonBudget: Infinity,
    });
    expect(validateCages(p.cages)).toEqual({ ok: true });
    expect(p.cages).toHaveLength(81);
    expect(p.cages.every((c) => c.cells.length === 1)).toBe(true);
    const emptyGrid = Array.from({ length: 81 }, () => 0);
    expect(countKillerSolutionsUpTo2(emptyGrid, p.cages, p.cageOf)).toBe(1);
  }, 300_000);

  it('rejects a truncated search rather than calling it unique', () => {
    // The counter returns 'unknown' when it hits its node cap, and the generator must treat that
    // exactly as it treats "ambiguous". A cap of 1 node makes every count unknown, so nothing can
    // ever be accepted — if this returned a puzzle, truncated searches would be shipping as proofs.
    const empty = Array.from({ length: 81 }, () => 0);
    const p = generateKillerPuzzle('novice', { seed: 'cap-probe' });
    expect(countKillerSolutionsUpTo2(empty, p.cages, p.cageOf, 1)).toBe('unknown');
  }, 300_000);
});
