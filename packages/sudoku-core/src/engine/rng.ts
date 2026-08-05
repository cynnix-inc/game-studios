/**
 * Deterministic string-seeded RNG (xmur3 seed hash + mulberry32 stream).
 *
 * This is ADDITIVE. The legacy number-seeded xorshift32 streams inlined in
 * `generator.ts` / `solver.ts` are untouched, because the daily puzzle pipeline
 * (seedForDateKey -> generateContractGated) must keep producing byte-identical
 * puzzles for already-published dates. Use `createRng` for new generation paths
 * only.
 */

/** xmur3 string hash — produces a well-mixed 32-bit seed stream from a string. */
function xmur3(str: string): () => number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return function () {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return h >>> 0;
  };
}

/** mulberry32 — small, fast, well-distributed 32-bit PRNG. */
function mulberry32(a: number): () => number {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Rng = {
  /** Uniform float in [0, 1). */
  next: () => number;
  /** Uniform integer in [minInclusive, maxInclusive]. */
  int: (minInclusive: number, maxInclusive: number) => number;
  /** Fisher-Yates shuffle returning a new array; the input is not mutated. */
  shuffle: <T>(arr: readonly T[]) => T[];
};

/**
 * Creates a deterministic RNG from a string seed. The same string always yields
 * the same stream; different strings yield different streams.
 */
export function createRng(seed: string): Rng {
  const seedFn = xmur3(seed);
  const rand = mulberry32(seedFn());

  return {
    next: () => rand(),
    int: (minInclusive, maxInclusive) => {
      if (maxInclusive < minInclusive) throw new Error('Rng.int: maxInclusive < minInclusive');
      const n = rand();
      return minInclusive + Math.floor(n * (maxInclusive - minInclusive + 1));
    },
    shuffle: <T>(arr: readonly T[]): T[] => {
      const out = [...arr];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        const tmp = out[i]!;
        out[i] = out[j]!;
        out[j] = tmp;
      }
      return out;
    },
  };
}

/**
 * Bridges a legacy numeric seed onto the string-seeded RNG so callers that only
 * have a number can still use the new generation paths deterministically.
 */
export function rngSeedStringFromNumber(seed: number, namespace = 'n'): string {
  return `${namespace}:${(seed >>> 0).toString(36)}`;
}
