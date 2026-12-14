import {
  ANTI_DIAGONAL_CELLS,
  MAIN_DIAGONAL_CELLS,
  WINDOKU_BOX_CELLS,
  applySingleTechnique,
  candidatesForCell,
  rate,
  rateW,
  rateX,
  windokuCandidatesForCell,
  xCandidatesForCell,
} from '@cynnix-studios/sudoku-core';
import { constraintHint } from './constraintHints';
import type { VariantContext } from './variantRules';

/**
 * Logic hint: find the NEXT logical step available on the CURRENT board and explain it in plain
 * English, naming the technique.
 *
 * Two rules this module exists to keep.
 *
 * 1. It never states the digit that belongs in a square. The Logic hint is priced far below Direct
 *    (`explain_technique` vs `reveal_cell_value`) and both compete on the same ranked daily
 *    leaderboard, so a Logic hint that leaked a placement would sell a Direct reveal at a fraction
 *    of its penalty. Every technique whose step PLACES a digit therefore gets an explanation
 *    containing no digit characters at all — it describes the reasoning and points at the square.
 *    The elimination techniques may name the digits they reason about, because "these two squares
 *    hold 4 or 7 between them" does not tell you which square takes which.
 *
 *    FORCING_CHAIN is the one technique that can do either. Its explanation is chosen from the
 *    step's own placement count, and when that count is unknown it is treated as a placement — the
 *    safe direction, because a placement explanation simply says less.
 *
 * 2. It never invents a step. The technique-rating solver in `@cynnix-studios/sudoku-core` decides
 *    what the next step is, from the board as it stands (the player's own entries included). Its
 *    uniqueness precondition is deliberately left on: if a wrong entry has made the board
 *    unsolvable, the solver says so and this module reports that honestly instead of teaching a
 *    deduction that leads nowhere.
 *
 * Classic, X and Windoku cover the rating engine's techniques. When the engine gains a
 * technique, `logicHint.test.ts` fails against the engine's own `IMPLEMENTED_TECHNIQUE_IDS` until
 * an explanation for it is written here.
 *
 * SUDOKU X. The Logic hint used to refuse outright on a Sudoku X board, because the rating solver
 * only understood rows, columns and boxes and would therefore have taught reasoning for a DIFFERENT
 * puzzle. The engine now has `rateX`, which runs the same pipeline over 29 houses (the two diagonals
 * included), so the refusal is gone and the variant is routed through this module like any other
 * board. Three things follow, and all three are what `variant` is threaded around for:
 *
 *   - the solver's notes gain two unit tokens, `dmain:0` and `danti:0`, which name a diagonal the
 *     way `row:3` names a row;
 *   - copy that lists the houses a square belongs to has to list four of them, not three. A player
 *     told to "scan its row, its column and its box" on an X board is being sent to look for
 *     something that is not there, which is precisely the failure the old refusal existed to avoid;
 *   - `beyond_engine` has to say something different, because the honest coverage is different:
 *     X-Wings, swordfish and unique rectangles do not read the diagonals, so the trainer stalls
 *     noticeably sooner on Sudoku X than on classic. That stall is common at the hard tiers and it
 *     is free — nothing learned, nothing charged.
 *
 * WINDOKU follows the exact same pattern with `rateW` and one extra unit token, `wbox:0..3` — the
 * four shaded 3x3 windows, called "shaded box" everywhere a player reads or hears about them (the
 * same phrase the board's cell announcements use). Its honest coverage differs from X's in its own
 * way: the windows ARE real houses for the singles, the subsets, box<->window intersection moves,
 * colouring, the wings and the chains — but fish still run on rows/columns only, row/column-with-
 * window intersection moves are not implemented at all (a real technique family, simply absent —
 * soundness is unaffected, the trainer just stalls sooner), and unique rectangles bar every corner
 * inside a window (conservative, exactly as X bars diagonal corners). `beyond_engine` says all of
 * that.
 *
 * EVEN/ODD and KILLER have their own singles solvers. See constraintHints.ts for those steps,
 * cage arithmetic, and the position check using the saved solution.
 */

/** The board rule sets this module can explain. Structurally the play surface's `PlayVariant`. */
export type LogicHintVariant = 'classic' | 'sudoku-x' | 'windoku' | 'even-odd' | 'killer';

/**
 * A house the solver can reason inside. `dmain`/`danti` are the Sudoku X diagonals and are the
 * tokens `rateX` writes; there is exactly one of each, so their index is always 0. `wbox` is a
 * Windoku window, the token `rateW` writes; there are four, indexed 0..3.
 */
export type UnitKind = 'row' | 'col' | 'box' | 'dmain' | 'danti' | 'wbox';

export type UnitRef = { kind: UnitKind; index: number };

function isDiagonalKind(kind: UnitKind): kind is 'dmain' | 'danti' {
  return kind === 'dmain' || kind === 'danti';
}

function isWindowKind(kind: UnitKind): kind is 'wbox' {
  return kind === 'wbox';
}

/**
 * The techniques the rating solver implements, i.e. everything this module can be asked to explain.
 * Listed in the solver's own priority order.
 *
 * This list must match `IMPLEMENTED_TECHNIQUE_IDS` in the engine exactly. It deliberately does NOT
 * include MULTI_COLORING, JELLYFISH, BUG_PLUS_ONE or NISHIO: the engine does not implement them, so
 * nothing here claims to teach them.
 */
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
  'NAKED_QUAD',
  'HIDDEN_QUAD',
  'SIMPLE_COLORING',
  'X_WING',
  'SWORDFISH',
  'XY_WING',
  'XYZ_WING',
  'W_WING',
  'ALS_XZ',
  'AIC',
  'FORCING_CHAIN',
  'UNIQUE_RECTANGLE',
] as const;

export type ExplainableTechniqueId = (typeof EXPLAINABLE_TECHNIQUE_IDS)[number];
type HintTechnique = ExplainableTechniqueId | 'CAGE_REMAINDER' | 'RULE_OF_45' | 'CAGE_COMBINATION';

/**
 * The techniques whose step ALWAYS places a digit. Their explanations must never contain a digit:
 * the square is pointed at, the value is left for the player to work out.
 */
const PLACEMENT_TECHNIQUES: ReadonlySet<HintTechnique> = new Set<HintTechnique>([
  'FULL_HOUSE',
  'NAKED_SINGLE',
  'HIDDEN_SINGLE',
  'CAGE_REMAINDER',
  'RULE_OF_45',
]);

/**
 * Does this step place a digit — i.e. must its explanation stay digit-free?
 *
 * `placements` is the step's own placement count from the solver log. It only changes the answer
 * for FORCING_CHAIN, which places a digit when both arms of its split agree on one and otherwise
 * only eliminates. Without it, FORCING_CHAIN is treated as a placement, which is the safe default:
 * the placement wording says strictly less than the elimination wording.
 */
export function placesDigit(technique: HintTechnique, placements?: number): boolean {
  if (technique === 'FORCING_CHAIN') return placements === undefined ? true : placements > 0;
  return PLACEMENT_TECHNIQUES.has(technique);
}

function isExplainable(id: string): id is ExplainableTechniqueId {
  return (EXPLAINABLE_TECHNIQUE_IDS as readonly string[]).includes(id);
}

export type LogicHintStep = {
  kind: 'step';
  technique: HintTechnique;
  /** Short question shown next to the board, before the full explanation. */
  prompt: string;
  /** Technique name (e.g. "Naked pair"). */
  title: string;
  /** Plain-English explanation. Never names the digit that belongs in `focusCell`. */
  body: string;
  /** Square to select so the board highlights the row/column/box the step is about. */
  focusCell: number | null;
  /** Every square the step reasons about (empty when the step's detail could not be located). */
  cells: number[];
  /** Squares the step clears candidates from; empty for placement steps and when unrecorded. */
  elimCells: number[];
  /** Only actual candidate removals, keyed by cell. Never infer a cartesian product of cells × digits. */
  eliminations?: Readonly<Record<number, readonly number[]>>;
  /** The specific unit the deduction used. Do not highlight unrelated peers of the selection. */
  support?: readonly number[];
  /** Digits the step reasons about; always empty for placement steps (see rule 1 above). */
  digits: number[];
  /** Links in the chain, for the chain techniques only; null everywhere else. */
  chainLinks: number | null;
  placesDigit: boolean;
};

export type LogicHintUnavailableReason =
  | 'board_broken'
  | 'beyond_engine'
  | 'already_solved'
  /** The board is missing the information needed for its variant-specific deductions. */
  | 'variant_unrated';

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
  // The diagonals come from the engine rather than being recomputed here: they are the same two
  // lists the board paints and the rules enforce, so there is one definition of "the diagonal".
  if (unit.kind === 'dmain') return [...MAIN_DIAGONAL_CELLS];
  if (unit.kind === 'danti') return [...ANTI_DIAGONAL_CELLS];
  // Same principle for the Windoku windows: the engine's own cell lists, one definition.
  if (unit.kind === 'wbox') return [...(WINDOKU_BOX_CELLS[unit.index] ?? [])];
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
  if (isDiagonalKind(kind)) return 'diagonal';
  if (isWindowKind(kind)) return 'shaded box';
  return 'box';
}

// A naked single has no unit token. Highlight a visible witness for each
// excluded digit, respecting the extra houses in Sudoku X and Windoku.
export function singleWitnesses(
  puzzle: readonly number[], cell: number, variant: LogicHintVariant,
): number[] {
  const row = Math.floor(cell / 9);
  const col = cell % 9;
  const groups: (readonly number[])[] = [
    cellsOfUnit({ kind: 'row', index: row }),
    cellsOfUnit({ kind: 'col', index: col }),
    cellsOfUnit({ kind: 'box', index: Math.floor(row / 3) * 3 + Math.floor(col / 3) }),
  ];
  if (variant === 'sudoku-x') groups.push(MAIN_DIAGONAL_CELLS, ANTI_DIAGONAL_CELLS);
  if (variant === 'windoku') groups.push(...WINDOKU_BOX_CELLS);
  const witnesses = new Map<number, number>();
  for (const group of groups) {
    if (!group.includes(cell)) continue;
    for (const i of group) {
      const d = puzzle[i];
      if (d && !witnesses.has(d)) witnesses.set(d, i);
    }
  }
  return Array.from(witnesses.values());
}

/**
 * Which diagonal, in the words the board already uses.
 *
 * These are `variantRules.diagonalAccessibilityPhrase`'s phrases minus the leading "on", so a
 * screen-reader player hears the same name for the same line in the cell announcement and in the
 * hint. Two vocabularies for one diagonal would be worse than none.
 */
const DIAGONAL_NAME: Readonly<Record<'dmain' | 'danti', string>> = {
  dmain: 'the top-left to bottom-right diagonal',
  danti: 'the top-right to bottom-left diagonal',
};

/**
 * Which shaded box, by position. The cell announcement stays generic ("in a shaded box" — the
 * player already knows where the cell is), but the hint has to say WHICH of the four windows it
 * means, because the step's selected square cannot settle it for eliminations that land elsewhere.
 * The order is the engine's `WINDOKU_BOX_CELLS` order. Words, never coordinates: the anti-leak
 * rule bans numerals from placement copy, and "top-left" keeps that absolute.
 */
const WBOX_POSITION: readonly string[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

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
 *   naked / hidden subsets        "row:3 cells:1,5 d:47"          (pair, triple, quad)
 *   POINTING_PAIR_TRIPLE          "box:4->row:3 d:9"
 *   CLAIMING_BOX_LINE             "row:3->box:4 d:9"
 *   SIMPLE_COLORING               "d:7 cells:4,22 elims:31 rule:trap links:5"     (or rule:wrap)
 *   X_WING / SWORDFISH            "d:7 fish:row lines:1,4 cells:.. elims:.."
 *   XY_WING / XYZ_WING / W_WING   "cells:.. d:7 elims:.. rule:xywing links:2"
 *   ALS_XZ                        "cells:.. split:2 x:5 d:6 elims:.. rule:alsxz"
 *   AIC                           "cells:.. d:47 elims:.. rule:aic links:12"
 *   FORCING_CHAIN (placement)     "cells:40,12 d:7 rule:forcing links:9 depth:1 nodes:11"
 *   FORCING_CHAIN (elimination)   "cells:12 d:47 elims:.. rule:forcing links:9 depth:1 nodes:11"
 *   UNIQUE_RECTANGLE              "cells:.. d:47 elims:.. rule:ur1"               (or ur2 / ur4)
 *
 * Sudoku X (`rateX`) uses the same grammar with two extra unit tokens, `dmain:0` and `danti:0`,
 * wherever a row/column/box token can appear:
 *
 *   HIDDEN_SINGLE on a diagonal      "dmain:0 d:7"
 *   subset living on a diagonal      "danti:0 cells:24,64 d:38"
 *   POINTING_PAIR_TRIPLE box->diag   "box:4->dmain:0 d:9"
 *   CLAIMING_BOX_LINE diag->box      "danti:0->box:2 d:9"
 *
 * Windoku (`rateW`) uses the same grammar with one extra unit token, `wbox:0..3`, naming one of
 * the four shaded windows:
 *
 *   HIDDEN_SINGLE in a window        "wbox:2 d:5"
 *   subset living in a window        "wbox:1 cells:14,34 d:38"
 *   POINTING_PAIR_TRIPLE box->window "box:2->wbox:1 d:9"
 *   CLAIMING_BOX_LINE window->box    "wbox:0->box:0 d:4"
 *
 * (`rateW`'s fish notes always say `fish:row` or `fish:col` — a window cannot serve as a fish
 * line — so the fish token needs no extension.)
 *
 * Parsing is deliberately forgiving: an unrecognised token is ignored, and a step whose detail
 * cannot be recovered still produces a correct explanation, just without a square to point at.
 */
export type ParsedStepNotes = {
  unit: UnitRef | null;
  targetUnit: UnitRef | null;
  cells: number[];
  /** Squares the step clears candidates from (the `elims:` token). */
  elimCells: number[];
  digits: number[];
  /** The `rule:` token — which variant of a technique fired (e.g. "trap", "ur2", "aic"). */
  rule: string | null;
  /** The `links:` token — chain length, for the chain techniques. */
  links: number | null;
  /** The `fish:` token — whether an X-Wing/swordfish was found on rows or on columns. */
  fish: 'row' | 'col' | null;
  /** The `lines:` token — the fish's base line indices. */
  lines: number[];
};

function emptyParse(): ParsedStepNotes {
  return {
    unit: null,
    targetUnit: null,
    cells: [],
    elimCells: [],
    digits: [],
    rule: null,
    links: null,
    fish: null,
    lines: [],
  };
}

function parseUnitToken(token: string): UnitRef | null {
  const m = /^(row|col|box|dmain|danti|wbox):([0-8])$/.exec(token);
  if (!m) return null;
  const kind = m[1] as UnitKind;
  const index = Number(m[2]);
  // A board has exactly one of each diagonal, so `rateX` always writes index 0. Any other index is
  // a house this board does not have: drop the token rather than point at nine wrong squares.
  if (isDiagonalKind(kind) && index !== 0) return null;
  // Same rule for the windows: there are exactly four, so `rateW` only ever writes 0..3.
  if (isWindowKind(kind) && index > 3) return null;
  return { kind, index };
}

function parseCellList(raw: string): number[] {
  return raw
    .split(',')
    .map((v) => Number(v))
    .filter((v) => Number.isInteger(v) && v >= 0 && v <= 80);
}

export function parseStepNotes(notes: string | undefined): ParsedStepNotes {
  const out = emptyParse();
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
      out.cells = parseCellList(String(cells[1]));
      continue;
    }

    const elims = /^elims:([\d,]+)$/.exec(token);
    if (elims) {
      out.elimCells = parseCellList(String(elims[1]));
      continue;
    }

    const rule = /^rule:([a-z0-9]+)$/.exec(token);
    if (rule) {
      out.rule = String(rule[1]);
      continue;
    }

    const links = /^links:(\d{1,3})$/.exec(token);
    if (links) {
      out.links = Number(links[1]);
      continue;
    }

    const fish = /^fish:(row|col)$/.exec(token);
    if (fish) {
      out.fish = fish[1] as 'row' | 'col';
      continue;
    }

    const lines = /^lines:([\d,]+)$/.exec(token);
    if (lines) {
      out.lines = String(lines[1])
        .split(',')
        .map((v) => Number(v))
        .filter((v) => Number.isInteger(v) && v >= 0 && v <= 8);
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
 * candidates holding the digit inside the source unit are used. Every technique above triples names
 * its squares outright, so this falls straight through for them.
 *
 * `variant` picks the candidate rules used for that recomputation. It matters: a hidden single that
 * a diagonal forces has exactly one home on that diagonal under X candidates and often two or more
 * under classic ones, so reading an X board with the classic function would find no single square
 * and the hint would silently lose the square it is pointing at.
 */
export function locateStepCells(args: {
  technique: ExplainableTechniqueId;
  parsed: ParsedStepNotes;
  puzzle: readonly number[];
  variant?: LogicHintVariant;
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

  const candidatesOf =
    args.variant === 'sudoku-x'
      ? (c: number) => xCandidatesForCell(puzzle, c)
      : args.variant === 'windoku'
        ? (c: number) => windokuCandidatesForCell(puzzle, c)
        : (c: number) => candidatesForCell(puzzle, c);

  const holders = unitCells.filter(
    (c) => (puzzle[c] ?? 0) === 0 && candidatesOf(c).some((v) => v === digit),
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

/** Row-based fish eliminate down columns and vice versa; unknown orientation stays neutral. */
function fishWords(fish: 'row' | 'col' | null | undefined): { base: string; cross: string } {
  if (fish === 'row') return { base: 'row', cross: 'column' };
  if (fish === 'col') return { base: 'column', cross: 'row' };
  return { base: 'line', cross: 'crossing line' };
}

/**
 * The houses a square belongs to, named the way the player has to search them.
 *
 * On Sudoku X this list is four long, and that is not decoration: the techniques that talk about
 * squares "seeing" each other — colouring, the wings, the chains — reason through the diagonals on
 * an X board. Telling a player to check three houses when the step used a fourth would send them
 * hunting for a deduction that is not in any of the three.
 *
 * The classic string is the exact literal this module shipped with, so classic copy is unchanged.
 */
function houseWords(variant: LogicHintVariant | undefined): string {
  if (variant === 'sudoku-x') return 'row, column, box or diagonal';
  if (variant === 'windoku') return 'row, column, box or shaded box';
  return 'row, column or box';
}

/**
 * The sentence appended when a step happens on (or eliminates along) a diagonal.
 *
 * The bodies say "this diagonal", which reads well but does not say WHICH — and unlike "this row",
 * the selected square cannot always settle it, because the centre square sits on both. One trailing
 * sentence names it, in the board's own vocabulary, rather than making every mention of the
 * diagonal inside the body four words longer.
 *
 * Empty string when no diagonal is involved, which is every classic step.
 */
function diagonalSentence(unit: UnitRef | null, targetUnit: UnitRef | null): string {
  const kinds: Array<'dmain' | 'danti'> = [];
  for (const u of [unit, targetUnit]) {
    if (u && isDiagonalKind(u.kind) && !kinds.includes(u.kind)) kinds.push(u.kind);
  }
  const [first, second] = kinds;
  if (first === undefined) return '';
  if (second === undefined) return ` The diagonal involved is ${DIAGONAL_NAME[first]}.`;
  return ` The diagonals involved are ${DIAGONAL_NAME[first]} and ${DIAGONAL_NAME[second]}.`;
}

/**
 * The Windoku counterpart: names WHICH shaded box a step's "this shaded box" means.
 *
 * The four windows are disjoint, so a single step can involve at most one — but this mirrors
 * `diagonalSentence`'s defensive both-sides scan anyway, so a note that somehow named two windows
 * would produce a truthful sentence rather than dropping one.
 *
 * Empty string when no window is involved, which is every classic and Sudoku X step.
 */
function windowSentence(unit: UnitRef | null, targetUnit: UnitRef | null): string {
  const positions: string[] = [];
  for (const u of [unit, targetUnit]) {
    if (!u || !isWindowKind(u.kind)) continue;
    const pos = WBOX_POSITION[u.index];
    if (pos !== undefined && !positions.includes(pos)) positions.push(pos);
  }
  const [first, second] = positions;
  if (first === undefined) return '';
  if (second === undefined) return ` The shaded box involved is the ${first} one.`;
  return ` The shaded boxes involved are the ${first} one and the ${second} one.`;
}

/**
 * The technique -> plain-English mapping. One sentence naming the technique, then what it means for
 * this board, for someone who has never heard the term.
 *
 * Rules for anything written here.
 *  - The body starts with the title, so the overlay reads as a sentence.
 *  - A PLACEMENT body contains no digit characters at all. Not "no digit that gives it away" — no
 *    numerals whatsoever, which is a rule a test can check absolutely.
 *  - An ELIMINATION body contains the digits it removes and no other numerals, so a reader can tell
 *    at a glance what is being crossed off. Counts are therefore spelled out in words ("two rows").
 *  - Terms of art are explained where they are used. "Sees" becomes "shares a row, column or box
 *    with" (four houses on Sudoku X — see `houseWords`, and never write that list as a literal); a
 *    conjugate pair becomes "only two squares left that could take it".
 *  - A diagonal is "this diagonal" in the body, and `explainTechnique` names which one in a
 *    trailing sentence. Nothing in a case needs to know about diagonals beyond that.
 *
 * `unit` is where the step happens; `targetUnit` is the unit the eliminations land in for the two
 * box/line techniques. `rule` and `fish` come from the note's own tokens and pick the variant of a
 * technique that has more than one. Placement techniques ignore `digits` on purpose.
 *
 * `variant` changes only which houses the copy tells the player to search (see `houseWords`), and
 * defaults to classic — so every classic explanation is the byte-identical string it always was.
 */
export function explainTechnique(args: {
  technique: ExplainableTechniqueId;
  unit: UnitRef | null;
  targetUnit?: UnitRef | null;
  digits?: readonly number[];
  rule?: string | null;
  fish?: 'row' | 'col' | null;
  /** Whether THIS step places a digit; defaults to the technique's own answer. */
  places?: boolean;
  /** Board rule set, which decides how many houses a square is said to belong to. */
  variant?: LogicHintVariant;
}): TechniqueExplanation {
  const out = explainTechniqueBody(args);
  // At most one of these is non-empty: a note's units are diagonals or windows, never both.
  const tail =
    diagonalSentence(args.unit, args.targetUnit ?? null) + windowSentence(args.unit, args.targetUnit ?? null);
  return tail.length === 0 ? out : { title: out.title, body: `${out.body}${tail}` };
}

function explainTechniqueBody(args: {
  technique: ExplainableTechniqueId;
  unit: UnitRef | null;
  targetUnit?: UnitRef | null;
  digits?: readonly number[];
  rule?: string | null;
  fish?: 'row' | 'col' | null;
  places?: boolean;
  variant?: LogicHintVariant;
}): TechniqueExplanation {
  const here = args.unit ? `this ${unitWord(args.unit.kind)}` : 'this group';
  const there = args.targetUnit ? `that ${unitWord(args.targetUnit.kind)}` : 'that line';
  // "Wherever it ends up ... it is ON that row" but "IN that shaded box". Classic and X targets
  // are always lines here, so the classic literal ("on") is untouched.
  const thereOn = args.targetUnit && isWindowKind(args.targetUnit.kind) ? 'in' : 'on';
  const d = joinDigits(args.digits ?? []);
  const values = d.length > 0 ? d : 'those values';
  const one = (args.digits ?? []).length === 1;
  const has = one ? 'has' : 'have';
  const is = one ? 'is' : 'are';
  const rule = args.rule ?? null;
  // The houses a square belongs to, and the plain-English replacement for the term of art "sees".
  const houses = houseWords(args.variant);
  const shares = `shares a ${houses}`;

  switch (args.technique) {
    case 'FULL_HOUSE':
      return {
        title: 'Full house',
        body: `Full house — ${here} has one empty square. Count through the digits to find the missing one.`,
      };
    case 'NAKED_SINGLE':
      // Written out per variant rather than templated: on a Sudoku X board the square may or may
      // not be on a diagonal (a Windoku square may or may not sit in a shaded box), and "all three
      // groups" is simply the wrong instruction when it is.
      if (args.variant === 'sudoku-x') {
        return {
          title: 'Naked single',
          body: 'Naked single — rule out the digits in the square’s row, column, box and any diagonal it sits on. Only one fits.',
        };
      }
      if (args.variant === 'windoku') {
        return {
          title: 'Naked single',
          body: 'Naked single — rule out the digits in the square’s row, column, box and any shaded box it sits in. Only one fits.',
        };
      }
      return {
        title: 'Naked single',
        body: 'Naked single — cross out the digits in this square’s row, column and box. Only one digit remains.',
      };
    case 'HIDDEN_SINGLE':
      return {
        title: 'Hidden single',
        body: `Hidden single — in ${here}, one missing digit is blocked in every other empty square.`,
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
    case 'NAKED_QUAD':
      return {
        title: 'Naked quad',
        body: `Naked quad — four squares in ${here} between them can hold nothing but ${values}, so those four squares use all four of those values up. ${values} can be crossed off every other square in ${here}.`,
      };
    case 'HIDDEN_QUAD':
      return {
        title: 'Hidden quad',
        body: `Hidden quad — in ${here}, ${values} can only appear in four squares, so those four squares must take them between them. Every other candidate can be crossed off those four squares, even though each of them still looks wide open.`,
      };
    case 'POINTING_PAIR_TRIPLE':
      return {
        title: 'Pointing pair',
        body: `Pointing pair — inside this box, every square that can still take ${values} sits in ${there}, so wherever ${values} ends up in this box it is ${thereOn} ${there}. That lets you cross ${values} off the rest of ${there}, outside the box.`,
      };
    case 'CLAIMING_BOX_LINE':
      return {
        title: 'Box/line reduction',
        body: `Box/line reduction — in ${here}, every square that can still take ${values} sits inside one box, so wherever ${values} ends up in ${here} it is inside that box. That lets you cross ${values} off the rest of ${there}.`,
      };
    case 'SIMPLE_COLORING': {
      const premise = `Simple colouring — when a ${houses} has only two squares left that could take ${values}, exactly one of those two does, and chaining such either/or pairs together sorts a run of squares into two alternating sets: one set is entirely right and the other entirely wrong.`;
      if (rule === 'trap') {
        return {
          title: 'Simple colouring',
          body: `${premise} Two squares in the same set here share a ${houses}, so they cannot both hold ${values} — that whole set is the wrong one, and ${values} can be crossed off every square in it.`,
        };
      }
      if (rule === 'wrap') {
        return {
          title: 'Simple colouring',
          body: `${premise} The squares this step clears sit outside the chain but each ${shares} with a square in both sets, so one of their neighbours takes ${values} whichever set turns out to be the right one — ${values} can be crossed off them.`,
        };
      }
      return {
        title: 'Simple colouring',
        body: `${premise} That is enough to cross ${values} off the squares this step clears, without yet knowing which set is the right one.`,
      };
    }
    case 'X_WING': {
      const { base, cross } = fishWords(args.fish);
      return {
        title: 'X-Wing',
        body: `X-Wing — ${values} ${has} only two possible squares left in each of two ${base}s, and in both ${base}s those squares sit in the same two ${cross}s. Between them the two ${base}s must use ${values} up inside those ${cross}s, so ${values} can be crossed off every other square of both ${cross}s.`,
      };
    }
    case 'SWORDFISH': {
      const { base, cross } = fishWords(args.fish);
      return {
        title: 'Swordfish',
        body: `Swordfish — the same shape as an X-Wing, one size larger: across three ${base}s, ${values} ${is} confined to the same three ${cross}s, using two or three of them in each ${base}. Those three ${base}s must use ${values} up inside those three ${cross}s, so ${values} can be crossed off every other square of all three ${cross}s.`,
      };
    }
    case 'XY_WING':
      return {
        title: 'XY-Wing',
        body: `XY-Wing — three squares that each have only two possible values left: a middle square that ${shares} with the other two, overlapping each of them in a different one of its values. Whichever of its two values the middle square ends up with, it pushes one of the outer two squares onto ${values} — so ${values} can be crossed off every square that ${shares} with both outer squares.`,
      };
    case 'XYZ_WING':
      return {
        title: 'XYZ-Wing',
        body: `XYZ-Wing — the same idea as an XY-Wing, except the middle square has three possible values left and can take ${values} itself. So ${values} lands either in the middle square or in one of the two squares flanking it, which means ${values} can be crossed off every square that ${shares} with all three.`,
      };
    case 'W_WING':
      return {
        title: 'W-Wing',
        body: `W-Wing — two far-apart squares that have the same two possible values left, one of them ${values}, plus a ${houses} elsewhere in which the other of those two values has only two possible squares, one lined up with each of the pair. That other value takes one of those two squares and knocks itself out of the pair square lined up with it, leaving that square on ${values}. So one of the pair holds ${values}, and ${values} can be crossed off every square that ${shares} with both of them.`,
      };
    case 'ALS_XZ':
      return {
        title: 'Almost locked sets',
        body: `Almost locked sets — each highlighted group has one more possible digit than squares. One shared digit can fit in at most one group because its possible squares clash. The group that leaves it out must use all its other digits, including ${values}. Cross off ${values} in each outside square that ${shares} with every possible place for it in both groups.`,
      };
    case 'AIC':
      return {
        title: 'Alternating chain',
        body: `Alternating chain — a run of either/or links stepping from square to square, alternating between "if this one is wrong then that one must be right" and "these two cannot both be right". Following the run from end to end proves that at least one of its two ends is right, so any candidate that clashes with both ends can be crossed off — here that clears ${values}. This is a long chain rather than a pattern you spot at a glance, so trace it one link at a time.`,
      };
    case 'FORCING_CHAIN': {
      const places = args.places ?? placesDigit('FORCING_CHAIN');
      const opening = `Forcing chain — take a square that is down to two possible values (or a value with only two squares left in some ${houses}) and follow each of the two cases through, filling in whatever each one forces.`;
      if (places) {
        return {
          title: 'Forcing chain',
          body: `${opening} Both cases end up putting the same value in the selected square, so that value belongs there whichever case is the true one. It is a long line of reasoning, and the point of it is that you never have to find out which case is true.`,
        };
      }
      return {
        title: 'Forcing chain',
        body: `${opening} Both cases end up ruling ${values} out of the same squares, so ${values} can be crossed off them whichever case is the true one. It is a long line of reasoning, and the point of it is that you never have to find out which case is true.`,
      };
    }
    case 'UNIQUE_RECTANGLE': {
      const premise =
        'Unique rectangle — four squares at the corners of a rectangle, spanning two rows, two columns and two boxes and all able to take the same two values, would leave the puzzle with two answers: you could swap that pair of values around the corners either way and both would be legal. This puzzle has exactly one answer, so the corners can never all come down to just that pair.';
      if (rule === 'ur1') {
        return {
          title: 'Unique rectangle',
          body: `${premise} Three corners here already hold nothing but the pair, so the fourth corner has to be something else — ${values} can be crossed off it.`,
        };
      }
      if (rule === 'ur2') {
        return {
          title: 'Unique rectangle',
          body: `${premise} Two corners here hold nothing but the pair and the other two hold the pair plus ${values}. One of those two has to escape the trap by taking ${values}, so ${values} can be crossed off every square that ${shares} with both of them.`,
        };
      }
      if (rule === 'ur4') {
        return {
          title: 'Unique rectangle',
          body: `${premise} Two corners here hold nothing but the pair, and in the line holding the other two corners the pair's other value has only those two squares left, so one of them must take it. If ${values} could sit in either of those corners as well, all four corners would come down to the pair — so ${values} can be crossed off both of them.`,
        };
      }
      return {
        title: 'Unique rectangle',
        body: `${premise} That is what rules ${values} out here: keeping the puzzle's single answer means the pattern is not allowed to complete, so ${values} can be crossed off the squares this step clears.`,
      };
    }
  }
}

const UNAVAILABLE: Record<LogicHintUnavailableReason, TechniqueExplanation> = {
  board_broken: {
    title: 'No logical step from here',
    body: 'This board can no longer be finished: one of the digits on it does not fit the puzzle any more. Undo your last few entries, then ask for a Logic hint again.',
  },
  beyond_engine: {
    title: 'Nothing left to teach here',
    body:
      'The next move on this board needs a technique this trainer does not know yet. It teaches full houses, ' +
      'singles, pairs, triples and quads, box/line moves, simple colouring, X-Wings and swordfish, XY-, XYZ- ' +
      'and W-Wings, almost locked sets, alternating chains, forcing chains and unique rectangles — but not the rarer patterns ' +
      'past those, such as multi-colouring, jellyfish and the BUG family. Assist can show you the candidates ' +
      'for a square, and Direct will fill one in.',
  },
  already_solved: {
    title: 'Nothing left to solve',
    body: 'Every square on this board is already filled in.',
  },
  variant_unrated: {
    title: 'Logic hints are not ready for this puzzle type',
    body:
      'This trainer cannot teach a step on this board yet. The other hints all work normally: ' +
      'Assist shows the candidates for a square, Direct fills one in, and the checks tell you ' +
      'whether what you have entered so far is right.',
  },
};

/**
 * `beyond_engine` for a Sudoku X board, which is a genuinely different claim.
 *
 * `rateX` reads the diagonals as real houses for the singles, the subsets, the box/line moves,
 * colouring, the wings and the chains — but NOT for X-Wings and swordfish (a diagonal cannot serve
 * as a fish line) and not for unique rectangles (a corner on a diagonal breaks the deadly-pattern
 * argument, so those corners are barred). Less machinery therefore reaches an X board than a
 * classic one, and the trainer stalls sooner: the engine lane measured a stall on 14 of 24 hard
 * boards at the twenty-clue tier. Saying so here is the point — the stall is normal, not a fault,
 * and like every other "nothing taught" outcome it costs the player nothing.
 */
const UNAVAILABLE_SUDOKU_X: Readonly<Record<LogicHintUnavailableReason, TechniqueExplanation>> = {
  ...UNAVAILABLE,
  beyond_engine: {
    title: 'Nothing left to teach here',
    body:
      'The next move on this board needs a technique this trainer does not know yet. On a Sudoku X board it ' +
      'teaches full houses, singles, pairs, triples and quads, box/line moves, simple colouring, XY-, XYZ- ' +
      'and W-Wings, alternating chains and forcing chains, all of them reading the two diagonals as real ' +
      'groups. X-Wings, swordfish and unique rectangles still only reason about rows, columns and boxes — ' +
      'they are correct, just blind to the diagonals — and the rarer patterns past all of those, such as ' +
      'multi-colouring, jellyfish and the BUG family, are not implemented at all. That is why the trainer ' +
      'runs out of moves sooner on Sudoku X than on a classic board, especially at the harder tiers. Assist ' +
      'can show you the candidates for a square, and Direct will fill one in.',
  },
};

/**
 * `beyond_engine` for a Windoku board — again a genuinely different claim.
 *
 * `rateW` reads the four windows as real houses for the singles, the subsets, the box-with-window
 * intersection moves, colouring, the wings and the chains — but NOT for X-Wings and swordfish
 * (fish lines are rows and columns only), not for unique rectangles (every corner inside a window
 * is barred, conservatively, because the window breaks the deadly-pattern argument), and the
 * row-or-column-with-window intersection moves are not implemented at all. So the trainer stalls
 * sooner than on classic: the engine lane measured a stall on 14 of 24 boards at the hardest
 * (seventeen-clue) tier. Saying so here is the point — the stall is normal, not a fault, and like
 * every other "nothing taught" outcome it costs the player nothing.
 */
const UNAVAILABLE_WINDOKU: Readonly<Record<LogicHintUnavailableReason, TechniqueExplanation>> = {
  ...UNAVAILABLE,
  beyond_engine: {
    title: 'Nothing left to teach here',
    body:
      'The next move on this board needs a technique this trainer does not know yet. On a Windoku board it ' +
      'teaches full houses, singles, pairs, triples and quads, box/line moves, simple colouring, XY-, XYZ- ' +
      'and W-Wings, alternating chains and forcing chains, all of them reading the four shaded boxes as ' +
      'real groups. X-Wings and swordfish still only reason about rows and columns, unique rectangles keep ' +
      'clear of the shaded boxes entirely, and moves that pin a row or column against a shaded box are not ' +
      'taught at all — everything it does teach is correct, it is just blind to part of the board — and the ' +
      'rarer patterns past all of those, such as multi-colouring, jellyfish and the BUG family, are not ' +
      'implemented for any board. That is why the trainer runs out of moves sooner on Windoku than on a ' +
      'classic board, especially at the harder tiers. Assist can show you the candidates for a square, and ' +
      'Direct will fill one in.',
  },
};

const UNAVAILABLE_EVEN_ODD: Readonly<Record<LogicHintUnavailableReason, TechniqueExplanation>> = {
  ...UNAVAILABLE,
  variant_unrated: {
    title: 'Even/Odd clues unavailable',
    body: 'The parity marks or the saved solution are missing. No hint was charged.',
  },
  beyond_engine: {
    title: 'No parity single found',
    body: 'No square or digit has just one place left under the Even/Odd rules. Try candidates with Assist. No hint was charged.',
  },
};

const UNAVAILABLE_KILLER: Readonly<Record<LogicHintUnavailableReason, TechniqueExplanation>> = {
  ...UNAVAILABLE,
  variant_unrated: {
    title: 'Killer clues unavailable',
    body: 'The cage layout or the saved solution is missing. No hint was charged.',
  },
  beyond_engine: {
    title: 'No supported cage step found',
    body: 'This position needs more than the singles, cage totals, combinations and rule of forty-five the trainer can explain. No hint was charged.',
  },
};

/**
 * The player-facing copy for the "no step" outcomes, exported so it can be checked against
 * what the engine can actually do. The `beyond_engine` sentence enumerates the techniques this
 * trainer teaches; when the engine grows one, that sentence has to grow with it.
 *
 * Classic. `logicHintUnavailableCopy` is the variant-aware reader.
 */
export const LOGIC_HINT_UNAVAILABLE_COPY: Readonly<Record<LogicHintUnavailableReason, TechniqueExplanation>> =
  UNAVAILABLE;

/** The same copy, for the variant actually being played. */
export function logicHintUnavailableCopy(
  reason: LogicHintUnavailableReason,
  variant: LogicHintVariant = 'classic',
): TechniqueExplanation {
  if (variant === 'sudoku-x') return UNAVAILABLE_SUDOKU_X[reason];
  if (variant === 'windoku') return UNAVAILABLE_WINDOKU[reason];
  if (variant === 'even-odd') return UNAVAILABLE_EVEN_ODD[reason];
  if (variant === 'killer') return UNAVAILABLE_KILLER[reason];
  return UNAVAILABLE[reason];
}

function unavailable(reason: LogicHintUnavailableReason, variant: LogicHintVariant): LogicHintUnavailable {
  const { title, body } = logicHintUnavailableCopy(reason, variant);
  return { kind: 'unavailable', reason, title, body };
}

/** The chain techniques, the only ones whose `links:` count means anything to a reader. */
const CHAIN_TECHNIQUES: ReadonlySet<string> = new Set<ExplainableTechniqueId>([
  'SIMPLE_COLORING',
  'AIC',
  'FORCING_CHAIN',
]);

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * The next teachable step on this board, or an honest reason there isn't one.
 *
 * `puzzle` is the live board: givens plus whatever the player has entered.
 *
 * `variant` picks which solver reads it. `rateX` is not "rate plus a bit": it rates over 29 houses
 * and checks uniqueness under Sudoku X rules, so a Sudoku X board handed to `rate` would be judged
 * not-unique (its classic reading usually has many solutions) and reported as broken. Getting this
 * wrong fails loudly rather than quietly, which is the right way round.
 */
type HintRequest = {
  puzzle: readonly number[];
  variant?: LogicHintVariant;
  ctx?: VariantContext;
  solution?: readonly number[];
};

// Only the two constraint variants can return a cage technique.
export function findLogicHint(args: HintRequest & { variant?: 'classic' | 'sudoku-x' | 'windoku' }):
  (LogicHintStep & { technique: ExplainableTechniqueId }) | LogicHintUnavailable;
export function findLogicHint(args: HintRequest): LogicHintOutcome;
export function findLogicHint(args: HintRequest): LogicHintOutcome {
  const puzzle = args.puzzle;
  const variant: LogicHintVariant =
    args.variant === 'sudoku-x' ||
    args.variant === 'windoku' ||
    args.variant === 'even-odd' ||
    args.variant === 'killer'
      ? args.variant
      : 'classic';

  let result: ReturnType<typeof rate>;
  try {
    if (variant === 'even-odd' || variant === 'killer') {
      const step = constraintHint(variant, puzzle, args.ctx, args.solution);
      if (typeof step === 'string') return unavailable(step, variant);
      if (step.technique === 'NAKED_SINGLE' && step.focusCell != null) {
        return { ...step, support: singleWitnesses(puzzle, step.focusCell, variant) };
      }
      return step;
    }
    // Uniqueness stays ON: it is what tells us the player's own entries have not broken the board.
    result = variant === 'sudoku-x' ? rateX(puzzle) : variant === 'windoku' ? rateW(puzzle) : rate(puzzle);
  } catch {
    return unavailable('board_broken', variant);
  }

  if (result.reason === 'invalid_givens' || result.reason === 'not_unique') {
    return unavailable('board_broken', variant);
  }

  const first = result.log[0];
  if (!first) {
    if (result.ok) return unavailable('already_solved', variant);
    return unavailable(result.reason === 'contradiction' ? 'board_broken' : 'beyond_engine', variant);
  }

  if (!isExplainable(first.technique)) return unavailable('beyond_engine', variant);

  const technique = first.technique;
  const parsed = parseStepNotes(first.notes);
  const cells = locateStepCells({ technique, parsed, puzzle, variant });
  // The step's own placement count is what decides this, so a forcing chain that only eliminates
  // still names its digits while one that places keeps quiet.
  const places = placesDigit(technique, first.placements);
  // Placement steps drop their digits before leaving this module, so no caller can surface them.
  const digits = places ? [] : parsed.digits;
  // The terse rating log names a subset but may omit the squares it clears.
  // Replay only the verified first technique against the identical board and
  // geometry. Its mask difference is exact, including hidden subsets where
  // the named digits are the ones to keep, not the ones to strike out.
  const eliminations: Record<number, number[]> = {};
  if (!places && first.eliminations > 0) {
    const step = applySingleTechnique(technique, puzzle, variant);
    if (step && !step.placements && step.notes === first.notes && step.eliminations === first.eliminations) {
      step.candidatesBefore.forEach((mask, cell) => {
        const removed = mask & ~step.candidatesAfter[cell]!;
        if (removed) eliminations[cell] = Array.from({ length: 9 }, (_, i) => i + 1)
          .filter((d) => (removed & (1 << (d - 1))) !== 0);
      });
    }
  }

  const { title, body } = explainTechnique({
    technique,
    unit: parsed.unit,
    targetUnit: parsed.targetUnit,
    digits,
    rule: parsed.rule,
    fish: parsed.fish,
    places,
    variant,
  });

  const group = parsed.unit ? 'this ' + unitWord(parsed.unit.kind) : 'this group';
  const prompt =
    technique === 'FULL_HOUSE' ? `Which digit is missing from ${group}?` :
    technique === 'NAKED_SINGLE' ? 'Which digit still fits in the selected square?' :
    technique === 'HIDDEN_SINGLE' ? `Which digit fits only here in ${group}?` :
    places ? `Try a ${title.toLowerCase()} to find the next digit.` :
    `${title} · Which candidates can you rule out?`;
  return {
    kind: 'step',
    technique,
    prompt,
    title,
    body,
    focusCell: cells[0] ?? null,
    cells,
    support: parsed.unit ? cellsOfUnit(parsed.unit) :
      technique === 'NAKED_SINGLE' && cells[0] != null ? singleWitnesses(puzzle, cells[0], variant) : [],
    elimCells: Object.keys(eliminations).map(Number),
    eliminations,
    digits,
    chainLinks: CHAIN_TECHNIQUES.has(technique) ? parsed.links : null,
    placesDigit: places,
  };
}
