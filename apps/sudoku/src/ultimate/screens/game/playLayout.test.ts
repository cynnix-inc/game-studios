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
    // Phones use the design system's 16px gutter (12 under 360 wide), so a 390 phone's board is 358.
    expect(playLayout(390, 844)).toMatchObject({ single: false, sideBySide: false, board: 358, prompt: 104, keyHeight: 54 });
    expect(playLayout(320, 568)).toMatchObject({ single: false, columns: 5, board: 296 });
    expect(playLayout(375, 667)).toMatchObject({ single: false, columns: 3 });
    expect(playLayout(390, 740).board).toBe(358);
    expect(playLayout(568, 320)).toMatchObject({ single: false, sideBySide: true, columns: 3, headerInPanel: false });
    expect(playLayout(1366, 768)).toMatchObject({ single: false, sideBySide: true });
  });
  it('puts the header beside the board on desktop, with 72px keys when there is room', () => {
    expect(playLayout(1440, 900)).toMatchObject({ headerInPanel: true, board: 624, panel: 396, gap: 48, keyHeight: 72, prompt: 104 });
    // A shorter desktop keeps every control in the column by giving the keys a little less height.
    const laptop = playLayout(1024, 768);
    expect(laptop.headerInPanel).toBe(true);
    expect(laptop.height).toBeLessThanOrEqual(laptop.board);
    expect(laptop.keyHeight).toBeGreaterThanOrEqual(54);
    // A short wide window keeps the header on top.
    expect(playLayout(1280, 650).headerInPanel).toBe(false);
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
