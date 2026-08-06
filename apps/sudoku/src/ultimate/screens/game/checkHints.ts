/**
 * Check hints: the two "am I right so far?" hints (owner ruling 2026-08-05: build
 * `check_selected_cell` and `check_whole_board`).
 *
 * TWO RULES THIS MODULE EXISTS TO KEEP.
 *
 * 1. A check NEVER reveals a value. `check_selected_cell` answers correct/incorrect for one square;
 *    `check_whole_board` answers HOW MANY entries are wrong, never which. Both are priced below
 *    `reveal_cell_value` in the locked scoring table, so leaking a digit (or a location, for the
 *    board check) would sell a dearer hint at the cheaper price. To make that testable absolutely,
 *    no string built here contains a numeral at all — counts are spelled out in words, the same
 *    rule logicHint.ts follows ("two rows", never "2 rows").
 *
 * 2. Charging matches the engine's pricing exactly. The scoring table prices each check flat, per
 *    use, with no conditional on the answer — so a check that ANSWERS is charged whichever way the
 *    answer goes ("everything you entered is right" is precisely the information the player asked
 *    to buy). The only uncharged outcome is `nothing_to_check`: with no entries on the board the
 *    check has nothing to say, the player learns nothing, and — same rule as the Logic hint's
 *    "no step available" — nothing learned means nothing charged.
 */

export type CheckCellResult = {
  kind: 'checked';
  correct: boolean;
  /** Overlay title. Contains no numerals. */
  title: string;
  /** Overlay body. Contains no numerals. */
  body: string;
};

export type CheckBoardResult =
  | {
      kind: 'counted';
      /** How many non-given filled cells differ from the solution. */
      incorrectCount: number;
      title: string;
      body: string;
    }
  | {
      /** No player entries exist, so there is nothing to check — callers must not charge for this. */
      kind: 'nothing_to_check';
      title: string;
      body: string;
    };

// ---------------------------------------------------------------------------
// Numbers in words (so check copy can be digit-free, which a test can assert absolutely)
// ---------------------------------------------------------------------------

const ONES = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
] as const;

const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'] as const;

/** English words for 0-99 (a 9x9 board can have at most 81 entries, so the range is ample). */
export function numberInWords(n: number): string {
  const v = Math.max(0, Math.min(99, Math.floor(Number.isFinite(n) ? n : 0)));
  if (v < 20) return ONES[v] as string;
  const tens = TENS[Math.floor(v / 10)] as string;
  const rest = v % 10;
  return rest === 0 ? tens : `${tens}-${ONES[rest] as string}`;
}

function capitalize(s: string): string {
  return s.length === 0 ? s : s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------------------------------------------------------------------------
// check_selected_cell
// ---------------------------------------------------------------------------

/**
 * Whether the per-square check can run right now: it needs one of the player's OWN entries
 * selected. Givens are the puzzle's, not the player's (checking one is a free "correct" — there is
 * nothing to learn), and an empty square has no entry to judge. The picker uses this to disable
 * the option; the store enforces the same conditions independently.
 */
export function canCheckSelectedCell(args: {
  selectedIndex: number | null;
  puzzle: ReadonlyArray<number>;
  givensMask: ReadonlyArray<boolean>;
}): boolean {
  const i = args.selectedIndex;
  if (i == null || i < 0 || i > 80) return false;
  if (args.givensMask[i]) return false;
  return (args.puzzle[i] ?? 0) !== 0;
}

/**
 * The honest answer for one square. Callers guarantee `cell` holds a non-given entry
 * (see canCheckSelectedCell). The wording states correct/incorrect and nothing else — no digit,
 * no hint at what the value should be.
 */
export function checkSelectedCellOutcome(args: {
  cell: number;
  puzzle: ReadonlyArray<number>;
  solution: ReadonlyArray<number>;
}): CheckCellResult {
  const correct = args.puzzle[args.cell] === args.solution[args.cell];
  if (correct) {
    return {
      kind: 'checked',
      correct: true,
      title: 'This square is correct',
      body: 'The value you entered in the selected square matches the solution.',
    };
  }
  return {
    kind: 'checked',
    correct: false,
    title: 'This square is incorrect',
    body: 'The value you entered in the selected square does not match the solution. The right value is not revealed — clear the square and work it out, or use a Direct hint.',
  };
}

// ---------------------------------------------------------------------------
// check_whole_board
// ---------------------------------------------------------------------------

/** Counts the player's entries (non-given, filled) and how many of them differ from the solution. */
export function countIncorrectEntries(args: {
  puzzle: ReadonlyArray<number>;
  solution: ReadonlyArray<number>;
  givensMask: ReadonlyArray<boolean>;
}): { entryCount: number; incorrectCount: number } {
  let entryCount = 0;
  let incorrectCount = 0;
  for (let i = 0; i < 81; i++) {
    if (args.givensMask[i]) continue;
    const v = args.puzzle[i] ?? 0;
    if (v === 0) continue;
    entryCount += 1;
    if (v !== args.solution[i]) incorrectCount += 1;
  }
  return { entryCount, incorrectCount };
}

/**
 * The honest answer for the whole board: a COUNT of wrong entries, never their locations — that
 * locations cost extra is exactly the price difference against the per-square check.
 */
export function checkWholeBoardOutcome(args: {
  puzzle: ReadonlyArray<number>;
  solution: ReadonlyArray<number>;
  givensMask: ReadonlyArray<boolean>;
}): CheckBoardResult {
  const { entryCount, incorrectCount } = countIncorrectEntries(args);

  if (entryCount === 0) {
    return {
      kind: 'nothing_to_check',
      title: 'Nothing to check yet',
      body: 'You have not entered any values, so there is nothing to check — and nothing was charged.',
    };
  }

  if (incorrectCount === 0) {
    return {
      kind: 'counted',
      incorrectCount: 0,
      title: 'No wrong entries',
      body: 'Every value you have entered so far matches the solution.',
    };
  }

  const words = numberInWords(incorrectCount);
  if (incorrectCount === 1) {
    return {
      kind: 'counted',
      incorrectCount,
      title: 'One wrong entry',
      body: 'Exactly one of the values you have entered does not match the solution. This check counts wrong entries; it does not say which squares they are.',
    };
  }
  return {
    kind: 'counted',
    incorrectCount,
    title: `${capitalize(words)} wrong entries`,
    body: `Exactly ${words} of the values you have entered do not match the solution. This check counts wrong entries; it does not say which squares they are.`,
  };
}
