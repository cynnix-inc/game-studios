import fs from 'node:fs';
import path from 'node:path';

function readRepoFile(relPath: string): string {
  const repoRoot = path.resolve(__dirname, '../../..');
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
}

describe('Sudoku web accessibility: keyboard + focus (rule 10)', () => {
  test('SudokuGrid implements keyboard controls (arrows, digits, clear)', () => {
    // Key-to-action resolution lives in a pure, unit-tested helper; SudokuGrid
    // owns the listener that feeds it. Both halves are asserted so the gate
    // still fails if either the key handling or its wiring disappears.
    const keys = readRepoFile('apps/sudoku/src/ultimate/screens/game/gridKeyAction.ts');
    const grid = readRepoFile('apps/sudoku/src/components/SudokuGrid.tsx');

    // Keyboard support must exist on web; this is a repo-gate static check.
    expect(grid).toMatch(/onKeyDown/);
    expect(grid).toMatch(/resolveGridKeyAction/);
    expect(keys).toMatch(/ArrowUp/);
    expect(keys).toMatch(/ArrowDown/);
    expect(keys).toMatch(/ArrowLeft/);
    expect(keys).toMatch(/ArrowRight/);
    expect(keys).toMatch(/Backspace/);
    expect(keys).toMatch(/Delete/);
    // PRD 7.2 minimum shortcut set includes Esc (close-only behavior).
    expect(keys).toMatch(/Escape/);
    // PRD 7.2 also requires Notes/Undo/Redo shortcuts.
    expect(keys).toMatch(/toLowerCase\(\)/);
    expect(keys).toMatch(/lower === 'n'/);
    expect(keys).toMatch(/lower === 'u'/);
    expect(keys).toMatch(/lower === 'r'/);
  });

  test('SudokuGrid provides non-color selection affordance + screen reader hint', () => {
    const src = readRepoFile('apps/sudoku/src/components/SudokuGrid.tsx');

    // Rule: color is not enough + provide usable labels.
    expect(src).toMatch(/selected/);
    expect(src).toMatch(/accessibilityHint/);
  });
});


