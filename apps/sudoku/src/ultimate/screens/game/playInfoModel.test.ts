import { squareContents, squareName } from './playInfoModel';

describe('selected-square readout', () => {
  const puzzle = Array<number>(81).fill(0);
  const givensMask = Array<boolean>(81).fill(false);
  puzzle[0] = 7; givensMask[0] = true;
  puzzle[74] = 5;

  it('names squares by row and column, counting from 1', () => {
    expect(squareName(0)).toBe('Row 1 · Column 1');
    expect(squareName(74)).toBe('Row 9 · Column 3');
    expect(squareName(6)).toBe('Row 1 · Column 7');
  });

  it('says what is in the square', () => {
    expect(squareContents({ selectedIndex: 74, puzzle, givensMask })).toEqual({ where: 'Row 9 · Column 3', what: '5 · Your entry' });
    expect(squareContents({ selectedIndex: 0, puzzle, givensMask })).toEqual({ where: 'Row 1 · Column 1', what: 'Given' });
    expect(squareContents({ selectedIndex: 1, puzzle, givensMask })).toEqual({ where: 'Row 1 · Column 2', what: 'Empty' });
  });

  it('says so when nothing is selected', () => {
    expect(squareContents({ selectedIndex: null, puzzle, givensMask })).toEqual({ where: 'No square selected', what: null });
  });
});
