/**
 * Pure helpers for what a board cell shows and what it announces.
 *
 * These live outside the component so they can be unit tested (the component itself needs a
 * React Native renderer, which the node test environment does not provide).
 */

/**
 * Which set of small digits a cell renders.
 *
 * Hint candidates win over the player's own notes: they are temporary, explicitly requested, and
 * charged as a scored hint. Showing stale manual notes instead made the Assist hint look like a
 * dead button (the player paid a score penalty and nothing changed on the board).
 */
export function resolveCellNotes(args: {
  manualNotes?: ReadonlySet<number>;
  hintCandidates?: ReadonlySet<number> | null;
  autoNotes?: ReadonlySet<number>;
}): ReadonlySet<number> | undefined {
  if (args.hintCandidates && args.hintCandidates.size > 0) return args.hintCandidates;
  if (args.manualNotes && args.manualNotes.size > 0) return args.manualNotes;
  return args.autoNotes;
}

/**
 * Screen-reader name for a board cell.
 *
 * The accessible name replaces the rendered digit (accessibilityLabel maps to aria-label on web and
 * overrides child text on native), so everything a sighted player can see must be spelled out here:
 * position, value or emptiness, notes, whether it is a given or the player's own entry, conflicts,
 * and selection.
 */
export function buildCellAccessibilityLabel(args: {
  index: number;
  value: number;
  given: boolean;
  selected: boolean;
  notes?: ReadonlySet<number>;
  hasConflict?: boolean;
}): string {
  const row = Math.floor(args.index / 9) + 1;
  const column = (args.index % 9) + 1;
  const parts: string[] = [`Cell row ${row}, column ${column}`];

  if (args.value !== 0) {
    parts.push(`contains ${args.value}`);
    parts.push(args.given ? 'given' : 'entered');
  } else {
    parts.push('empty');
    const notes = args.notes ? Array.from(args.notes).sort((a, b) => a - b) : [];
    if (notes.length > 0) parts.push(`notes ${notes.join(', ')}`);
  }

  if (args.hasConflict) parts.push('conflict');
  if (args.selected) parts.push('selected');

  return parts.join(', ');
}
