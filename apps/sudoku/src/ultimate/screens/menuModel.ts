import type { PlayerProfile } from '@cynnix-studios/game-foundation';
import { parseGrid } from '@cynnix-studios/sudoku-core';

import { isSupabaseConfigured } from '../../services/backendConfig';
import { computeDailyStreak, type DailyCompletionMapLike } from './daily/streakModel';
import { normalizePlayVariant, type PlayVariant } from './game/variantRules';

// v1 web ships offline-first (guest play). When no backend is configured,
// sign-in simply is not available: hide the CTA entirely instead of dead-ending.
export function shouldShowSignInButton(profile: PlayerProfile | null): boolean {
  if (profile?.mode === 'supabase') return false;
  return isSupabaseConfigured();
}

export type RunStatus = 'running' | 'paused' | 'completed' | 'failed';

export function boardProgress(puzzle: readonly number[], givensMask: readonly boolean[]) {
  let blankCount = 0;
  let filled = 0;
  for (let i = 0; i < puzzle.length; i++) {
    if (givensMask[i]) continue;
    blankCount++;
    if (puzzle[i]) filled++;
  }
  return { filled, blankCount, percent: blankCount ? Math.round((filled / blankCount) * 100) : 0 };
}

/** Use a real box containing an entry, or a clue if the player hasn't made a move. */
export function freePlayPreview(serializedPuzzle: string, givensMask: readonly boolean[]) {
  try {
    const puzzle = parseGrid(serializedPuzzle);
    if (puzzle.length !== 81 || givensMask.length !== 81) return null;
    const entry = puzzle.findIndex((digit, index) => digit !== 0 && !givensMask[index]);
    const anchor = entry >= 0 ? entry : Math.max(0, puzzle.findIndex((digit) => digit !== 0));
    const topLeft = Math.floor(anchor / 27) * 27 + Math.floor((anchor % 9) / 3) * 3;
    const cells = [0, 1, 2, 9, 10, 11, 18, 19, 20].map((offset) => ({
      digit: puzzle[topLeft + offset],
      given: givensMask[topLeft + offset],
    }));
    return { cells, ...boardProgress(puzzle, givensMask) };
  } catch {
    // Malformed legacy data must not prevent opening the rest of Home.
    return null;
  }
}

export type DailyCardStatus = 'play' | 'resume' | 'completed';

/** A run is over once it is completed or failed; there is nothing left to resume. */
export function isTerminalRunStatus(status: RunStatus): boolean {
  return status === 'completed' || status === 'failed';
}

/**
 * Which action the Daily card offers.
 *
 * "Resume" must only appear for a daily run that can actually be continued: a
 * failed run (out of lives) would otherwise reload straight into the Game Over
 * overlay, which reads as a stuck state.
 */
export function dailyCardStatus(args: {
  todayKey: string;
  completedToday: boolean;
  saved: { mode: 'free' | 'daily'; dailyDateKey?: string | null; runStatus: RunStatus } | null;
}): DailyCardStatus {
  if (args.completedToday) return 'completed';
  const saved = args.saved;
  const canResume =
    saved != null &&
    saved.mode === 'daily' &&
    saved.dailyDateKey === args.todayKey &&
    !isTerminalRunStatus(saved.runStatus);
  return canResume ? 'resume' : 'play';
}

/**
 * "Abandon and start a new puzzle" records the abandoned run from the saved
 * game (which also covers the app-was-reloaded case). In the same session the
 * player store still holds that very run, and starting the next puzzle would
 * record the SAME run abandoned a second time — doubling the abandon count and
 * adding its play time twice. Returns true when the store's copy of the run
 * must have its "already counted" flag cleared so only one record lands.
 */
export function shouldClearStoreRunStatsFlag(args: {
  savedRunId?: string | null;
  storeRunId: string;
  storeStatsStartedCounted: boolean;
  storeRunStatus: RunStatus;
}): boolean {
  if (!args.storeStatsStartedCounted) return false;
  // Terminal runs are never recorded again by the store, so nothing to suppress.
  if (isTerminalRunStatus(args.storeRunStatus)) return false;
  // Saves written before run ids were persisted: there is only ever one
  // in-progress run, so treat it as the same run.
  if (args.savedRunId == null) return true;
  return args.savedRunId === args.storeRunId;
}

/**
 * Value to feed the menu's Daily Challenge streak chip.
 *
 * Reuses `computeDailyStreak` (the same source of truth as the Daily
 * Challenges screen) so the two numbers can never disagree. Returns `null`
 * — never a fake `0` — while the local completion index has not loaded yet,
 * and also once loaded when the real streak is 0, so the chip only ever
 * renders a genuine "streak >= 1".
 */
export type DailyStreakLoadState =
  | { status: 'loading' }
  | { status: 'ready'; todayKey: string; byDateKey: DailyCompletionMapLike };

export function dailyStreakChipValue(state: DailyStreakLoadState): number | null {
  if (state.status === 'loading') return null;
  const streak = computeDailyStreak({ todayKey: state.todayKey, byDateKey: state.byDateKey });
  return streak > 0 ? streak : null;
}

/**
 * Label for the Free Play resume card's "difficulty • mode" line.
 *
 * The card used to hard-code "Classic", so a saved Sudoku X game was described
 * as Classic on the home screen even though resuming it correctly restored the
 * variant.
 *
 * Normalisation is delegated to `normalizePlayVariant` rather than repeated here,
 * so the label can never disagree with what the save actually restores as — an
 * unrecognised or legacy variant id collapses to Classic in exactly one place.
 * The switch is exhaustive over `PlayVariant`, so adding a variant is a compile
 * error here instead of a card silently mislabelled "Classic".
 */
export function variantShortLabel(variantId: string | null | undefined): string {
  const variant: PlayVariant = normalizePlayVariant(variantId);
  switch (variant) {
    case 'sudoku-x':
      return 'Sudoku X';
    case 'windoku':
      return 'Windoku';
    case 'even-odd':
      return 'Even/Odd';
    case 'killer':
      return 'Killer';
    case 'classic':
      return 'Classic';
  }
}

/**
 * The big title on Home for a saved game. "Classic" reads as "Classic Sudoku"; the other types say
 * the same thing the setup screen does (Sudoku X and Windoku already carry their own name).
 */
export function variantHomeTitle(variantId: string | null | undefined): string {
  const label = variantShortLabel(variantId);
  return label === 'Sudoku X' || label === 'Windoku' ? label : label + ' Sudoku';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December',
] as const;

/** "2026-12-14" -> "Dec 14" (or "December 14" when spoken). Empty when the key is not a date. */
export function dailyDateLabel(dateKey: string, long = false): string {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(dateKey);
  const month = match ? Number(match[1]) - 1 : -1;
  if (!match || month < 0 || month > 11) return '';
  return (long ? MONTHS_LONG : MONTHS)[month] + ' ' + Number(match[2]);
}

/** "9h 12m" -> "9 hours 12 minutes"; "45m" -> "45 minutes". */
export function spokenCountdown(countdown: string): string {
  const plural = (n: number, unit: string) => n + ' ' + unit + (n === 1 ? '' : 's');
  const match = /^(?:(\d+)h\s*)?(?:(\d+)m)?$/.exec(countdown.trim());
  if (!match || (!match[1] && !match[2])) return countdown;
  return [match[1] && plural(Number(match[1]), 'hour'), match[2] && plural(Number(match[2]), 'minute')]
    .filter(Boolean).join(' ');
}

/**
 * What the Daily Challenge button on Home says (rule X4): the date, today's level and the
 * countdown always travel with it. `spoken` is the one sentence a screen reader reads.
 */
export function dailyButtonContent(args: {
  status: DailyCardStatus;
  pending: boolean;
  dateKey: string;
  difficulty?: string | null;
  streak?: number | null;
  countdown: string;
}) {
  const title = args.pending ? 'Opening…'
    : args.status === 'resume' ? 'Resume Daily'
    : args.status === 'completed' ? 'Daily solved' : 'Daily Challenge';
  const level = args.difficulty ? args.difficulty.charAt(0).toUpperCase() + args.difficulty.slice(1) : '';
  const detail = [level, args.streak ? args.streak + '-day streak' : '', 'Next puzzle in ' + args.countdown]
    .filter(Boolean).join(' · ');
  const date = dailyDateLabel(args.dateKey);
  const spoken = [
    title, level, args.streak ? args.streak + '-day streak' : '',
    'next puzzle in ' + spokenCountdown(args.countdown), dailyDateLabel(args.dateKey, true),
  ].filter(Boolean).join(', ');
  return { title, detail, date, spoken };
}
