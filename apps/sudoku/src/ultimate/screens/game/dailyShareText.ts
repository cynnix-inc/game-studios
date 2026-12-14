import { EARLIEST_DAILY_UTC_DATE } from '../../../services/dailyCalendarModel';
import { formatElapsedSecondsMMSS } from './formatTime';

/**
 * The spoiler-free share block for a finished Daily.
 *
 * The solution is structurally out of reach: this module is given the givens MASK (which squares
 * the puzzle handed you) and nothing else about the board — no digits, no solution, no puzzle. It
 * cannot leak an answer even by accident, and the tests pin that.
 *
 * The little 3x3 picture is one block per 3x3 box, shaded by how much of that box the player filled
 * in themselves. That is real, derived from the actual puzzle, and says nothing about which digits
 * went where.
 */

export const DAILY_SHARE_URL = 'https://sudoku.cynnix.com';

/** Open the calendar, never overwrite an in-progress game from a link. */
export function readChallengeDay(search: string, today: string): string | null {
  const day = new URLSearchParams(search).get('daily');
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day < EARLIEST_DAILY_UTC_DATE || day > today) return null;
  const parsed = new Date(day + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day ? day : null;
}

/** Fewest player-filled squares (of 9) in the box. */
const BLOCK_LIGHT = '⬜'; // white square
const BLOCK_MID = '\u{1F7E8}'; // yellow square
const BLOCK_HEAVY = '\u{1F7E7}'; // orange square

export const SHARE_GRID_BLOCKS: readonly string[] = [BLOCK_LIGHT, BLOCK_MID, BLOCK_HEAVY];

export type DailyShareInput = {
  /** UTC date key, "YYYY-MM-DD". */
  dateKey: string;
  /** Tier label as shown in the UI, e.g. "Skilled". */
  difficultyLabel: string;
  elapsedMs: number;
  scoreMs?: number;
  replay?: boolean;
  mistakes: number;
  hintsUsed: number;
  /** 81 booleans, true where the puzzle supplied the digit. Values are deliberately not an input. */
  givensMask: readonly boolean[];
};

function plural(count: number, one: string, many: string): string {
  if (count === 0) return `no ${many}`;
  return `${count} ${count === 1 ? one : many}`;
}

function blockForBox(playerFilled: number): string {
  if (playerFilled <= 3) return BLOCK_LIGHT;
  if (playerFilled <= 6) return BLOCK_MID;
  return BLOCK_HEAVY;
}

/**
 * One block per 3x3 box, row-major, as three lines of three.
 * Returns an empty array when the mask is not a full board (nothing honest to draw).
 */
export function buildShareGridLines(givensMask: readonly boolean[]): string[] {
  if (givensMask.length !== 81) return [];

  const lines: string[] = [];
  for (let boxRow = 0; boxRow < 3; boxRow++) {
    let line = '';
    for (let boxCol = 0; boxCol < 3; boxCol++) {
      let playerFilled = 0;
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          const cell = (boxRow * 3 + r) * 9 + boxCol * 3 + c;
          if (!givensMask[cell]) playerFilled++;
        }
      }
      line += blockForBox(playerFilled);
    }
    lines.push(line);
  }
  return lines;
}

/** The result line: time, then mistakes and hints. */
export function buildShareSummaryLine(input: Pick<DailyShareInput, 'difficultyLabel' | 'elapsedMs' | 'mistakes' | 'hintsUsed'>): string {
  const time = formatElapsedSecondsMMSS(Math.floor(Math.max(0, input.elapsedMs) / 1000));
  const parts = [input.difficultyLabel, time, plural(input.mistakes, 'mistake', 'mistakes'), plural(input.hintsUsed, 'hint', 'hints')];
  return parts.filter((p) => p.length > 0).join(' · ');
}

export function buildDailyShareText(input: DailyShareInput): string {
  const score = input.scoreMs;
  const lines = [
    'Ultimate Sudoku — Daily ' + input.dateKey + (input.replay ? ' · Replay' : ''),
    buildShareSummaryLine(input),
    ...(typeof score === 'number' && Number.isFinite(score) && score >= input.elapsedMs
      ? ['Score ' + formatElapsedSecondsMMSS(Math.floor(score / 1000))] : []),
    ...buildShareGridLines(input.givensMask),
    DAILY_SHARE_URL + '/?daily=' + input.dateKey,
  ];
  return lines.join('\n');
}
