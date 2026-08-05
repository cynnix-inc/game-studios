import { resolveGridKeyAction } from './gridKeyAction';

const withSelection = { selectedIndex: 40 };
const noSelection = { selectedIndex: null };

describe('resolveGridKeyAction: modifier keys stay with the browser (F9)', () => {
  it('ignores Ctrl+R instead of redoing a move', () => {
    expect(resolveGridKeyAction({ key: 'r', ctrlKey: true }, withSelection)).toEqual({ type: 'none' });
  });

  it('ignores Cmd+R on macOS', () => {
    expect(resolveGridKeyAction({ key: 'r', metaKey: true }, withSelection)).toEqual({ type: 'none' });
  });

  it('ignores Ctrl+U instead of undoing a move', () => {
    expect(resolveGridKeyAction({ key: 'u', ctrlKey: true }, withSelection)).toEqual({ type: 'none' });
  });

  it('ignores modified digit keys', () => {
    expect(resolveGridKeyAction({ key: '5', ctrlKey: true }, withSelection)).toEqual({ type: 'none' });
    expect(resolveGridKeyAction({ key: '5', altKey: true }, withSelection)).toEqual({ type: 'none' });
  });

  it('still handles the unmodified key', () => {
    expect(resolveGridKeyAction({ key: 'r' }, withSelection)).toEqual({ type: 'redo' });
    expect(resolveGridKeyAction({ key: 'u' }, withSelection)).toEqual({ type: 'undo' });
  });
});

describe('resolveGridKeyAction: keys the grid does not own (F48)', () => {
  it('leaves Tab alone when no cell is selected', () => {
    expect(resolveGridKeyAction({ key: 'Tab' }, noSelection)).toEqual({ type: 'none' });
    expect(resolveGridKeyAction({ key: 'Tab', shiftKey: true }, noSelection)).toEqual({ type: 'none' });
  });

  it('leaves F5 alone when no cell is selected', () => {
    expect(resolveGridKeyAction({ key: 'F5' }, noSelection)).toEqual({ type: 'none' });
  });

  it('selects the first cell on the first arrow key', () => {
    expect(resolveGridKeyAction({ key: 'ArrowRight' }, noSelection)).toEqual({ type: 'select', index: 0 });
    expect(resolveGridKeyAction({ key: 'ArrowDown' }, noSelection)).toEqual({ type: 'select', index: 0 });
  });
});

describe('resolveGridKeyAction: normal play mapping', () => {
  it('maps digits with the shift direction', () => {
    expect(resolveGridKeyAction({ key: '3' }, withSelection)).toEqual({ type: 'digit', digit: 3, direction: 'forward' });
    expect(resolveGridKeyAction({ key: '3', shiftKey: true }, withSelection)).toEqual({ type: 'digit', digit: 3, direction: 'backward' });
  });

  it('maps clear keys', () => {
    for (const key of ['Backspace', 'Delete', '0']) {
      expect(resolveGridKeyAction({ key }, withSelection)).toEqual({ type: 'clear' });
    }
  });

  it('maps Escape and notes toggle', () => {
    expect(resolveGridKeyAction({ key: 'Escape' }, withSelection)).toEqual({ type: 'escape' });
    expect(resolveGridKeyAction({ key: 'N' }, withSelection)).toEqual({ type: 'toggleNotes' });
  });

  it('moves within the board and clamps at the edges', () => {
    expect(resolveGridKeyAction({ key: 'ArrowUp' }, { selectedIndex: 40 })).toEqual({ type: 'select', index: 31 });
    expect(resolveGridKeyAction({ key: 'ArrowDown' }, { selectedIndex: 40 })).toEqual({ type: 'select', index: 49 });
    expect(resolveGridKeyAction({ key: 'ArrowLeft' }, { selectedIndex: 9 })).toEqual({ type: 'select', index: 9 });
    expect(resolveGridKeyAction({ key: 'ArrowRight' }, { selectedIndex: 17 })).toEqual({ type: 'select', index: 17 });
    // Unchanged legacy behaviour at the top/bottom rows: the index is clamped to the board.
    expect(resolveGridKeyAction({ key: 'ArrowUp' }, { selectedIndex: 4 })).toEqual({ type: 'select', index: 0 });
    expect(resolveGridKeyAction({ key: 'ArrowDown' }, { selectedIndex: 76 })).toEqual({ type: 'select', index: 80 });
  });
});
