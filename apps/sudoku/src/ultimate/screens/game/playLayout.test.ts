import { completedGroup, playLayout } from './playLayout';

describe('play layout', () => {
  it.each([[320, 568], [375, 667], [390, 740], [390, 844], [414, 896], [480, 320], [568, 320], [844, 390], [768, 1024], [1024, 768], [1440, 900]])(
    'keeps the grid, guidance and all keys within %i × %i',
    (width, height) => {
      for (const gridSize of [80, 100, 120, 140]) {
        for (const compact of [true, false]) {
          const layout = playLayout(width, height, gridSize, compact);
          expect(layout.width + 2 * layout.padding).toBeLessThanOrEqual(width);
          expect(layout.height + layout.header + layout.bottom).toBeLessThanOrEqual(height);
          expect(layout.keyHeight).toBeGreaterThanOrEqual(44);
          if (!compact) expect((layout.panel - layout.keyGap * (layout.columns - 1)) / layout.columns).toBeGreaterThanOrEqual(44);
          expect(layout.cell * 9 + 8).toBeCloseTo(layout.board);
          if (compact) expect(layout.single).toBe(true);
        }
      }
    },
  );
  it('uses large digits on a regular phone and adapts to short displays', () => {
    expect(playLayout(390, 844)).toMatchObject({ single: false, sideBySide: false, board: 366 });
    expect(playLayout(320, 568)).toMatchObject({ single: false, columns: 5, board: 296 });
    expect(playLayout(375, 667)).toMatchObject({ single: false, columns: 3 });
    expect(playLayout(390, 740).board).toBe(366);
    expect(playLayout(568, 320)).toMatchObject({ single: false, sideBySide: true, columns: 3 });
    expect(playLayout(1366, 768)).toMatchObject({ single: false, sideBySide: true });
  });
});

describe('quiet completion feedback', () => {
  it.each([
    ['Row', [36, 37, 38, 39, 40, 41, 42, 43, 44]],
    ['Column', [4, 13, 22, 31, 40, 49, 58, 67, 76]],
    ['Box', [30, 31, 32, 39, 40, 41, 48, 49, 50]],
  ] as const)('recognizes a new %s with nine distinct digits', (name, indices) => {
    const before = Array<number>(81).fill(0);
    indices.forEach((cell, index) => { if (cell !== 40) before[cell] = index + 1; });
    const after = [...before];
    after[40] = 5;
    expect(completedGroup(before, after, 40)).toBe(name + ' complete');
    expect(completedGroup(after, before, 40)).toBeNull();
    expect(completedGroup(after, after, 40)).toBeNull();
    after[40] = 1;
    expect(completedGroup(before, after, 40)).toBeNull();
  });
});
