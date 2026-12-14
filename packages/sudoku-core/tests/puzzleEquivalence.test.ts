import {
  PuzzleEquivalenceIndex,
  puzzleSignature,
  puzzlesEquivalent,
} from '../src/engine/puzzleEquivalence';

const original = [
  ...'530070000600195000098000060800060003400803001700020006060000280000419005000080079',
].map(Number);
const axis = [7, 6, 8, 2, 0, 1, 3, 5, 4];
const digits = [0, 9, 6, 8, 7, 1, 3, 4, 2, 5];
const transpose = (p: number[]) => p.map((_, i) => p[9 * (i % 9) + Math.floor(i / 9)]!);
const rows = (p: number[]) => p.map((_, i) => p[9 * axis[Math.floor(i / 9)]! + (i % 9)]!);
const cols = (p: number[]) => transpose(rows(transpose(p)));
const relabel = (p: number[]) => p.map((v) => digits[v]!);

test.each([
  ['exact copy', original.slice()],
  ['digit relabelling', relabel(original)],
  ['row and band swaps', rows(original)],
  ['column and stack swaps', cols(original)],
  ['reflection', transpose(original)],
  ['quarter turn', transpose(original).map((_, i, p) => p[9 * Math.floor(i / 9) + 8 - (i % 9)]!)],
  ['composed', transpose(relabel(cols(rows(original))))],
] as const)('recognizes %s', (_, transformed) => {
  expect(puzzleSignature(original)).toMatch(/^[0-9a-f]{16}$/);
  expect(puzzleSignature(transformed)).toBe(puzzleSignature(original));
  expect(puzzlesEquivalent(original, transformed)).toBe(true);
  expect(puzzlesEquivalent(transformed, original)).toBe(true);
  const index = new PuzzleEquivalenceIndex();
  index.add('first', original);
  expect(() => index.add('second', transformed)).toThrow(/second.*first/);
});

test('equal signatures and clue positions do not imply a legal digit mapping', () => {
  // Every occupied row, column and box contains just one clue. Equal digits
  // share a band on the first board and neither band nor stack on the second.
  const left = Array<number>(81).fill(0);
  left[0] = left[12] = 1;
  left[28] = left[40] = 2;
  const right = left.slice();
  right[12] = 2;
  right[40] = 1;
  expect(puzzleSignature(left)).toBe(puzzleSignature(right));
  expect(puzzlesEquivalent(left, right)).toBe(false);
  const index = new PuzzleEquivalenceIndex();
  index.add('first', left);
  index.add('second', right);
  expect(() => index.add('third', transpose(right))).toThrow(/third.*second/);
});

test('rejects malformed grids and distinguishes changed clues', () => {
  expect(() => puzzleSignature(original.slice(1))).toThrow();
  expect(() => puzzleSignature([10, ...original.slice(1)])).toThrow();
  expect(puzzlesEquivalent(original, [0, ...original.slice(1)])).toBe(false);
});
