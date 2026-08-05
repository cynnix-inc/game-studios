import { createRng, rngSeedStringFromNumber } from '../src/engine/rng';

function stream(seed: string, n = 20): number[] {
  const rng = createRng(seed);
  return Array.from({ length: n }, () => rng.next());
}

describe('string-seeded RNG', () => {
  test('the same string always yields the same stream', () => {
    expect(stream('daily:2026-08-05')).toEqual(stream('daily:2026-08-05'));
    expect(stream('')).toEqual(stream(''));
  });

  test('different strings yield different streams', () => {
    expect(stream('a')).not.toEqual(stream('b'));
    expect(stream('seed-1')).not.toEqual(stream('seed-2'));
    // One-character difference must not correlate.
    expect(stream('puzzle:skilled:0')).not.toEqual(stream('puzzle:skilled:1'));
  });

  test('next() stays in [0, 1)', () => {
    const rng = createRng('range-check');
    for (let i = 0; i < 5000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  test('int() stays within the inclusive bounds and covers them', () => {
    const rng = createRng('int-check');
    const seen = new Set<number>();
    for (let i = 0; i < 5000; i++) {
      const v = rng.int(3, 7);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(7);
      seen.add(v);
    }
    expect(Array.from(seen).sort()).toEqual([3, 4, 5, 6, 7]);
    expect(rng.int(4, 4)).toBe(4);
    expect(() => rng.int(5, 4)).toThrow();
  });

  test('shuffle is a permutation, does not mutate the input, and is deterministic', () => {
    const input = Array.from({ length: 81 }, (_, i) => i);
    const a = createRng('shuffle-seed').shuffle(input);
    const b = createRng('shuffle-seed').shuffle(input);

    expect(input).toEqual(Array.from({ length: 81 }, (_, i) => i));
    expect(a).toEqual(b);
    expect(a.slice().sort((x, y) => x - y)).toEqual(input);
    expect(a).not.toEqual(input);
  });

  test('rngSeedStringFromNumber is deterministic and namespaced', () => {
    expect(rngSeedStringFromNumber(1337)).toBe(rngSeedStringFromNumber(1337));
    expect(rngSeedStringFromNumber(1337)).not.toBe(rngSeedStringFromNumber(1338));
    expect(rngSeedStringFromNumber(1337, 'freeplay')).not.toBe(rngSeedStringFromNumber(1337, 'daily'));
  });
});
