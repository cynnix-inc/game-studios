import { assertGrid, boxOf } from './grid';

/**
 * Cheap prefilter, also used to skip possible repeats during background generation.
 * Legal Sudoku rearrangements preserve each clue's row/column counts (possibly
 * exchanged), box count and digit frequency. Sorting removes position and digit
 * names. A matching signature alone is never proof that two boards are the same.
 */
export function puzzleSignature(puzzle: readonly number[]): string {
  assertGrid(puzzle);
  const rows = new Uint8Array(9);
  const cols = new Uint8Array(9);
  const boxes = new Uint8Array(9);
  const digits = new Uint8Array(10);
  puzzle.forEach((v, i) => {
    if (!v) return;
    const r = Math.floor(i / 9);
    const c = i % 9;
    rows[r]!++;
    cols[c]!++;
    boxes[boxOf(r, c)]!++;
    digits[v]!++;
  });
  const clues: number[] = [];
  puzzle.forEach((v, i) => {
    if (!v) return;
    const r = Math.floor(i / 9);
    const c = i % 9;
    const a = rows[r]!;
    const b = cols[c]!;
    clues.push(
      (Math.min(a, b) << 16) | (Math.max(a, b) << 12) | (boxes[boxOf(r, c)]! << 8) | digits[v]!,
    );
  });
  // Two small integer hashes keep the downloadable exclusion list compact.
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (const clue of clues.sort((a, b) => a - b)) {
    h1 = Math.imul(h1 ^ clue, 0x01000193);
    h2 = Math.imul(h2 ^ clue, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

// At most 3! * (3!)^3 = 1296 possibilities per axis. The first line of each
// triple picks a band/stack. The next two must use its two remaining lines.
function matchingOrders(a: readonly number[], b: readonly number[], columns: boolean): number[][] {
  const counts = (p: readonly number[]) => {
    const totals = new Uint8Array(9);
    p.forEach((v, i) => {
      if (v) totals[columns ? i % 9 : Math.floor(i / 9)]!++;
    });
    return totals;
  };
  const left = counts(a);
  const right = counts(b);
  const orders: number[][] = [];
  const order: number[] = [];
  function visit(i: number, used: number) {
    if (i === 9) {
      orders.push(order.slice());
      return;
    }
    const free = i % 3 === 0;
    const start = free ? 0 : Math.floor(order[i - 1]! / 3) * 3;
    const end = free ? 9 : start + 3;
    for (let j = start; j < end; j++) {
      if (used & (1 << j) || left[i] !== right[j]) continue;
      order[i] = j;
      visit(i + 1, used | (1 << j));
    }
  }
  visit(0, 0);
  return orders;
}

function sameOrientation(a: readonly number[], b: readonly number[]): boolean {
  const rows = matchingOrders(a, b, false);
  if (!rows.length) return false;
  const cols = matchingOrders(a, b, true);
  const forward = new Uint8Array(10);
  const inverse = new Uint8Array(10);
  for (const row of rows) {
    nextOrder: for (const col of cols) {
      forward.fill(0);
      inverse.fill(0);
      for (let i = 0; i < 81; i++) {
        const x = a[i]!;
        const y = b[9 * row[Math.floor(i / 9)]! + col[i % 9]!]!;
        if (!x || !y) {
          if (x !== y) continue nextOrder;
        } else {
          // A single bijection must explain every clue, with blanks fixed.
          if ((forward[x] && forward[x] !== y) || (inverse[y] && inverse[y] !== x))
            continue nextOrder;
          forward[x] = y;
          inverse[y] = x;
        }
      }
      return true;
    }
  }
  return false;
}

/** Reflections are row/column permutations. Transposition adds quarter turns. */
export function puzzlesEquivalent(a: readonly number[], b: readonly number[]): boolean {
  if (puzzleSignature(a) !== puzzleSignature(b)) return false;
  if (a.every((v, i) => v === b[i]) || sameOrientation(a, b)) return true;
  return sameOrientation(
    a,
    b.map((_, i) => b[9 * (i % 9) + Math.floor(i / 9)]!),
  );
}

/** Release checks compare actual boards inside each signature bucket. */
export class PuzzleEquivalenceIndex {
  private readonly buckets = new Map<string, { source: string; puzzle: readonly number[] }[]>();

  add(source: string, puzzle: readonly number[]): void {
    const key = puzzleSignature(puzzle);
    const bucket = this.buckets.get(key) ?? [];
    for (const earlier of bucket) {
      if (puzzlesEquivalent(earlier.puzzle, puzzle)) {
        throw new Error(`Duplicate puzzle: ${source} is equivalent to ${earlier.source}`);
      }
    }
    bucket.push({ source, puzzle: puzzle.slice() });
    this.buckets.set(key, bucket);
  }

  signatures(): string[] {
    return [...this.buckets.keys()].sort();
  }
}
