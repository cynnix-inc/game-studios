import fs from 'node:fs';
import path from 'node:path';

function readRepoFile(relPath: string): string {
  const repoRoot = path.resolve(__dirname, '../../..');
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
}

describe('Epic 5: local saves (repo gate)', () => {
  test('Local save payload includes mode + dailyDateKey (for routing resume)', () => {
    const src = readRepoFile('apps/sudoku/src/services/saves.ts');

    expect(src).toMatch(/mode/);
    expect(src).toMatch(/dailyDateKey/);
  });
});


