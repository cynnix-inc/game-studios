import { candidatesForCell, rate } from '@cynnix-studios/sudoku-core';

/**
 * Logic hint: find the NEXT logical step available on the CURRENT board and explain it in plain
 * English, naming the technique.
 *
 * Two rules this module exists to keep.
 *
 * 1. It never states the digit that belongs in a square. The Logic hint is priced far below Direct
 *    (`explain_technique` vs `reveal_cell_value`) and both compete on the same ranked daily
 *    leaderboard, so a Logic hint that leaked a placement would sell a Direct reveal at a fraction
 *    of its penalty. The three techniques that PLACE a digit therefore get explanations containing
 *    no digit characters at all — they describe the reasoning and point at the square. The
 *    elimination techniques may name the digits they reason about, because "these two squares hold
 *    4 or 7 between them" does not tell you which square takes which.
 *
 * 2. It never invents a step. The technique-rating solver in `@cynnix-studios/sudoku-core` decides
 *    what the next step is, from the board as it stands (the player's own entries included). Its
 *    uniqueness precondition is deliberately left on: if a wrong entry has made the board
 *    unsolvable, the solver says so and this module reports that honestly instead of teaching a
 *    deduction that leads nowhere.
 */

export type UnitKind = 'row' | 'col' | 'box';

export type UnitRef = { kind: UnitKind; index: number };

/** The techniques the rating solver implements, i.e. everything this module can be asked to explain. */
export const EXPLAINABLE_TECHNIQUE_IDS = [
  'FULL_HOUSE',
  'NAKED_SINGLE',
  'HIDDEN_SINGLE',
  'NAKED_PAIR',
  'HIDDEN_PAIR',
  'POINTING_PAIR_TRIPLE',
  'CLAIMING_BOX_LINE',
  'NAKED_TRIPLE',
  'HIDDEN_TRIPLE',
] as const;

export type ExplainableTechniqueId = (typeof EXPLAINABLE_TECHNIQUE_IDS)[number];

/**
 * The techniques whose step PLACES a digit. Their explanations must never contain a digit: the
 * square is pointed at, the value is left for the player to work out.
 */
const PLACEMENT_TECHNIQUES: ReadonlySet<string> = new Set<ExplainableTechniqueId>([
  'FULL_HOUSE',
  'NAKED_SINGLE',
  'HIDDEN_SINGLE',
]);

export function placesDigit(technique: ExplainableTechniqueId): boolean {
  return PLACEMENT_TECHNIQUES.has(technique);
}

function isExplainable(id: string): id is ExplainableTechniqueId {
  return (EXPLAINABLE_TECHNIQUE_IDS as readonly string[]).includes(id);
}

export type LogicHintStep = {
  kind: 'step';
  technique: ExplainableTechniqueId;
  /** Technique name, shown as the overlay title (e.g. "Naked pair"). */
  title: string;
  /** Plain-English explanation. Never names the digit that belongs in `focusCell`. */
  body: string;
  /** Square to select so the board highlights the row/column/box the step is about. */
  focusCell: number | null;
  /** Every square the step reasons about (empty when the step's detail could not be located). */
  cells: number[];
  /** Digits the step reasons about; always empty for placement techniques (see rule 1 above). */
  digits: number[];
  placesDigit: boolean;
};

export type LogicHintUnavailableReason = 'board_broken' | 'beyond_engine' | 'already_solved';

export type LogicHintUnavailable = {
  kind: 'unavailable';
  reason: LogicHintUnavailableReason;
  title: string;
  body: string;
};

export type LogicHintOutcome = LogicHintStep | LogicHintUnavailable;

// ---------------------------------------------------------------------------
// Unit helpers (kept local: the engine's bitboard tables are not part of the package's public API)
// ---------------------------------------------------------------------------

export function cellsOfUnit(unit: UnitRef): number[] {
  const out: number[] = [];
  if (unit.kind === 'row') {
    for (let c = 0; c < 9; c++) out.push(unit.index * 9 + c);
    return out;
  }
  if (unit.kind === 'col') {
    for (let r = 0; r < 9; r++) out.push(r * 9 + unit.index);
    return out;
  }
  const baseRow = Math.floor(unit.index / 3) * 3;
  const baseCol = (unit.index % 3) * 3;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) out.push((baseRow + r) * 9 + baseCol + c);
  }
  return out;
}

function unitWord(kind: UnitKind): string {
  if (kind === 'row') return 'row';
  if (kind === 'col') return 'column';
  return 'box';
}

// ---------------------------------------------------------------------------
// Parsing the solver's step notes
// ---------------------------------------------------------------------------

/**
 * What a `RatedSolverLogEntry.notes` string carries. The formats are produced by
 * `packages/sudoku-core/src/engine/techniqueSolver/rate.ts`:
 *
 *   FULL_HOUSE                    "row:3"
 *   NAKED_SINGLE                  "cell:41"
 *   HIDDEN_SINGLE                 "box:2 d:7"
 *   naked / hidden pairs, triples "row:3 cells:1,5 d:47"
 *   POINTING_PAIR_TRIPLE          "box:4->row:3 d:9"
 *   CLAIMING_BOX_LINE             "row:3->box:4 d:9"
 *
 * Parsing is deliberately forgiving: an unrecognised token is ignored, and a step whose detail
 * cannot be recovered still produces a correct explanation, just without a square to point at.
 */
export type ParsedStepNotes = {
  unit: UnitRef | null;
  targetUnit: UnitRef | null;
  cells: number[];
  digits: number[];
};

function parseUnitToken(token: string): UnitRef | null {
  const m = /^(row|col|box):([0-8])$/.exec(token);
  if (!m) return null;
  return { kind: m[1] as UnitKind, index: Number(m[2]) };
}

export function parseStepNotes(notes: string | undefined): ParsedStepNotes {
  const out: ParsedStepNotes = { unit: null, targetUnit: null, cells: [], digits: [] };
  if (!notes) return out;

  for (const token of notes.split(' ')) {
    if (token.length === 0) continue;

    const arrow = token.indexOf('->');
    if (arrow > 0) {
      const from = parseUnitToken(token.slice(0, arrow));
      const to = parseUnitToken(token.slice(arrow + 2));
      if (from) out.unit = from;
      if (to) out.targetUnit = to;
      continue;
    }

    const unit = parseUnitToken(token);
    if (unit) {
      out.unit = unit;
      continue;
    }

    const cell = /^cell:(\d{1,2})$/.exec(token);
    if (cell) {
      const i = Number(cell[1]);
      if (i >= 0 && i <= 80) out.cells = [i];
      continue;
    }

    const cells = /^cells:([\d,]+)$/.exec(token);
    if (cells) {
      out.cells = String(cells[1])
        .split(',')
        .map((v) => Number(v))
        .filter((v) => Number.isInteger(v) && v >= 0 && v <= 80);
      continue;
    }

    const digits = /^d:([1-9]+)$/.exec(token);
    if (digits) {
      out.digits = String(digits[1])
        .split('')
        .map((v) => Number(v));
    }
  }

  return out;
}

/**
 * Which squares a step is about, derived from the parsed notes plus the board.
 *
 * `FULL_HOUSE` and `HIDDEN_SINGLE` only record their unit (and, for hidden single, a digit we must
 * not surface), so the square is recomputed here; box/line moves record no squares at all, so the
 * candidates holding the digit inside the source unit are used.
 */
export function locateStepCells(args: {
  technique: ExplainableTechniqueId;
  parsed: ParsedStepNotes;
  puzzle: readonly number[];
}): number[] {
  const { technique, parsed, puzzle } = args;
  if (parsed.cells.length > 0) return parsed.cells;
  if (!parsed.unit) return [];

  const unitCells = cellsOfUnit(parsed.unit);

  if (technique === 'FULL_HOUSE') {
    const empties = unitCells.filter((c) => (puzzle[c] ?? 0) === 0);
    return empties.length === 1 ? empties : [];
  }

  const digit = parsed.digits[0];
  if (digit == null) return [];

  const holders = unitCells.filter(
    (c) => (puzzle[c] ?? 0) === 0 && candidatesForCell(puzzle, c).some((v) => v === digit),
  );

  if (technique === 'HIDDEN_SINGLE') return holders.length === 1 ? holders : [];
  return holders;
}

// ---------------------------------------------------------------------------
// Plain-English explanations
// ---------------------------------------------------------------------------

function joinDigits(digits: readonly number[]): string {
  if (digits.length === 0) return '';
  if (digits.length === 1) return String(digits[0]);
  const head = digits.slice(0, -1).join(', ');
  return `${head} and ${digits[digits.length - 1]}`;
}

export type TechniqueExplanation = { title: string; body: string };

/**
 * The technique -> plain-English mapping. One sentence naming the technique, then what it means for
 * this board, for someone who has never heard the term.
 *
 * `unit` is where the step happens; `targetUnit` is the unit the eliminations land in for the two
 * box/line techniques. Placement techniques ignore `digits` on purpose.
 */
export function explainTechnique(args: {
  technique: ExplainableTechniqueId;
  unit: UnitRef | null;
  targetUnit?: UnitRef | null;
  digits?: readonly number[];
}): TechniqueExplanation {
  const here = args.unit ? `this ${unitWord(args.unit.kind)}` : 'this group';
  const there = args.targetUnit ? `that ${unitWord(args.targetUnit.kind)}` : 'that line';
  const d = joinDigits(args.digits ?? []);
  const values = d.length > 0 ? d : 'those values';

  switch (args.technique) {
    case 'FULL_HOUSE':
      return {
        title: 'Full house',
        body: `Full house — ${here} has only one empty square left, so the single value ${here} is still missing has to go in the selected square. Read off the values ${here} already has and see which one is absent.`,
      };
    case 'NAKED_SINGLE':
      return {
        title: 'Naked single',
        body: 'Naked single — the selected square already sees every value but one in its row, its column and its box, so only that leftover value can go there. Scan all three groups and find the value missing from all of them.',
      };
    case 'HIDDEN_SINGLE':
      return {
        title: 'Hidden single',
        body: `Hidden single — one of the values ${here} still needs has only a single square left where it can go, and that is the selected square. Work through the values ${here} is missing and find the one that fits nowhere else in it.`,
      };
    case 'NAKED_PAIR':
      return {
        title: 'Naked pair',
        body: `Naked pair — two squares in ${here} can hold nothing but ${values}, so between them they use both of those values up. That means ${values} can be crossed off every other square in ${here}.`,
      };
    case 'HIDDEN_PAIR':
      return {
        title: 'Hidden pair',
        body: `Hidden pair — in ${here}, ${values} can only appear in two squares, so those two squares must take them between them. Every other candidate can be crossed off those two squares.`,
      };
    case 'NAKED_TRIPLE':
      return {
        title: 'Naked triple',
        body: `Naked triple — three squares in ${here} between them can hold nothing but ${values}, so those three squares use all three values up. ${values} can be crossed off every other square in ${here}.`,
      };
    case 'HIDDEN_TRIPLE':
      return {
        title: 'Hidden triple',
        body: `Hidden triple — in ${here}, ${values} can only appear in three squares, so those three squares must take them between them. Every other candidate can be crossed off those three squares.`,
      };
    case 'POINTING_PAIR_TRIPLE':
      return {
        title: 'Pointing pair',
        body: `Pointing pair — inside this box, every square that can still take ${values} sits in ${there}, so ${values} has to end up in this box. That lets you cross ${values} off the rest of ${there} outside the box.`,
      };
    case 'CLAIMING_BOX_LINE':
      return {
        title: 'Box/line reduction',
        body: `Box/line reduction — in ${here}, every square that can still take ${values} sits inside one box, so ${values} has to end up in ${here}. That lets you cross ${values} off the rest of ${there}.`,
      };
  }
}

const UNAVAILABLE: Record<LogicHintUnavailableReason, TechniqueExplanation> = {
  board_broken: {
    title: 'No logical step from here',
    body: 'This board can no longer be finished: one of the digits on it does not fit the puzzle any more. Undo your last few entries, then ask for a Logic hint again.',
  },
  beyond_engine: {
    title: 'Nothing left to teach here',
    body: 'The next move on this board needs a technique this trainer does not know yet — it covers full houses, singles, pairs, triples and box/line moves. Assist can show you the candidates for a square, and Direct will fill one in.',
  },
  already_solved: {
    title: 'Nothing left to solve',
    body: 'Every square on this board is already filled in.',
  },
};

function unavailable(reason: LogicHintUnavailableReason): LogicHintUnavailable {
  const { title, body } = UNAVAILABLE[reason];
  return { kind: 'unavailable', reason, title, body };
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * The next teachable step on this board, or an honest reason there isn't one.
 *
 * `puzzle` is the live board: givens plus whatever the player has entered.
 */
export function findLogicHint(args: { puzzle: readonly number[] }): LogicHintOutcome {
  const puzzle = args.puzzle;

  let result: ReturnType<typeof rate>;
  try {
    // Uniqueness stays ON: it is what tells us the player's own entries have not broken the board.
    result = rate(puzzle);
  } catch {
    return unavailable('board_broken');
  }

  if (result.reason === 'invalid_givens' || result.reason === 'not_unique') return unavailable('board_broken');

  const first = result.log[0];
  if (!first) {
    if (result.ok) return unavailable('already_solved');
    return unavailable(result.reason === 'contradiction' ? 'board_broken' : 'beyond_engine');
  }

  if (!isExplainable(first.technique)) return unavailable('beyond_engine');

  const technique = first.technique;
  const parsed = parseStepNotes(first.notes);
  const cells = locateStepCells({ technique, parsed, puzzle });
  const places = placesDigit(technique);
  // Placement steps drop their digits before leaving this module, so no caller can surface them.
  const digits = places ? [] : parsed.digits;

  const { title, body } = explainTechnique({
    technique,
    unit: parsed.unit,
    targetUnit: parsed.targetUnit,
    digits,
  });

  return {
    kind: 'step',
    technique,
    title,
    body,
    focusCell: cells[0] ?? null,
    cells,
    digits,
    placesDigit: places,
  };
}
