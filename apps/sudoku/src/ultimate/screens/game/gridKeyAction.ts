/**
 * Pure keyboard mapping for the board.
 *
 * Kept out of the component so the tricky cases (modifier combos, no cell selected) are unit
 * testable. The grid's window-level listener calls preventDefault only for actions returned here,
 * so anything mapped to `none` stays with the browser.
 */

export type GridDigit = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export type GridKeyAction =
  | { type: 'none' }
  | { type: 'escape' }
  | { type: 'toggleNotes' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'clear' }
  | { type: 'digit'; digit: GridDigit; direction: 'forward' | 'backward' }
  | { type: 'select'; index: number };

export type GridKeyEvent = {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
};

function digitFromKey(key: string): GridDigit | null {
  switch (key) {
    case '1':
      return 1;
    case '2':
      return 2;
    case '3':
      return 3;
    case '4':
      return 4;
    case '5':
      return 5;
    case '6':
      return 6;
    case '7':
      return 7;
    case '8':
      return 8;
    case '9':
      return 9;
    default:
      return null;
  }
}

export function resolveGridKeyAction(event: GridKeyEvent, ctx: { selectedIndex: number | null }): GridKeyAction {
  // Browser and OS shortcuts belong to the browser: Ctrl/Cmd+R must reload the page, not redo a
  // move, and Ctrl/Cmd+U must not undo one.
  if (event.ctrlKey || event.metaKey || event.altKey) return { type: 'none' };

  const key = event.key;
  const lower = key.toLowerCase();

  if (key === 'Escape') return { type: 'escape' };
  if (lower === 'n') return { type: 'toggleNotes' };
  if (lower === 'u') return { type: 'undo' };
  if (lower === 'r') return { type: 'redo' };

  const digit = digitFromKey(key);
  if (digit) return { type: 'digit', digit, direction: event.shiftKey ? 'backward' : 'forward' };

  if (key === 'Backspace' || key === 'Delete' || key === '0') return { type: 'clear' };

  // Navigation. Every other key (Tab, F5, letters we do not own, …) is left alone so the grid never
  // swallows keys it has no meaning for.
  if (!key.startsWith('Arrow')) return { type: 'none' };

  const selected = ctx.selectedIndex;
  if (selected == null) return { type: 'select', index: 0 };

  let next = selected;
  if (key === 'ArrowUp' && selected >= 9) next = selected - 9;
  if (key === 'ArrowDown' && selected < 72) next = selected + 9;
  if (key === 'ArrowLeft') next = selected % 9 === 0 ? selected : selected - 1;
  if (key === 'ArrowRight') next = selected % 9 === 8 ? selected : selected + 1;

  return { type: 'select', index: next };
}
