import { DIAGONAL_LINE_WIDTH, diagonalSegments, segmentEndpoints } from './diagonalLine';
import { shouldTintDiagonal } from './variantRules';

describe('diagonalSegments', () => {
  it('classic cells draw nothing', () => {
    expect(diagonalSegments('none')).toEqual([]);
  });

  it('each diagonal draws its own segment; the centre cell draws both', () => {
    expect(diagonalSegments('main')).toEqual(['main']);
    expect(diagonalSegments('anti')).toEqual(['anti']);
    expect(diagonalSegments('both')).toEqual(['main', 'anti']);
  });
});

describe('segmentEndpoints', () => {
  it('main runs top-left to bottom-right, anti mirrors it', () => {
    expect(segmentEndpoints('main', 36)).toEqual({ x1: 0, y1: 0, x2: 36, y2: 36 });
    expect(segmentEndpoints('anti', 36)).toEqual({ x1: 36, y1: 0, x2: 0, y2: 36 });
  });

  it('endpoints sit exactly on the cell corners, so adjacent segments join point-to-point', () => {
    // Fractional cell sizes are deliberate (the grid never rounds); the shared
    // corner between cell (r,c) and (r+1,c+1) is the same coordinate in both
    // cells' local spaces: (size, size) in one, (0, 0) in the next.
    const size = 35.5;
    const a = segmentEndpoints('main', size);
    expect([a.x2, a.y2]).toEqual([size, size]);
    const b = segmentEndpoints('main', size);
    expect([b.x1, b.y1]).toEqual([0, 0]);
  });
});

describe('conflict suppression (same gate the tint used)', () => {
  it('a conflicting cell draws no diagonal, so the error tint is never decorated over', () => {
    expect(shouldTintDiagonal('main', true)).toBe(false);
    expect(shouldTintDiagonal('both', true)).toBe(false);
    expect(shouldTintDiagonal('main', false)).toBe(true);
    expect(shouldTintDiagonal('none', false)).toBe(false);
  });
});

describe('line weight', () => {
  it('matches the 3x3 box separators so the line reads as structure', () => {
    expect(DIAGONAL_LINE_WIDTH).toBe(2);
  });
});
