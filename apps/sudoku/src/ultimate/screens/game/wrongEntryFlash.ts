/**
 * Wrong-entry flash (owner ruling 2026-08-05): when a counted mistake happens, the offending cell
 * briefly shows the existing error treatment (board.errorCell ground + board.errorDigit) and then
 * reverts. It exists for the wrong-but-CONSISTENT entry — a digit that breaks no visible row,
 * column, box or diagonal, which until now cost a life in complete silence. A genuinely
 * conflicting entry already shows red through the conflict path; for that case the flash is a
 * visual no-op (the union of "conflict" and "flash" is still just red).
 *
 * Deliberately a steady, timed highlight with NO animation, so the treatment is identical under
 * reduced motion — there is nothing to reduce.
 *
 * The flash is transient only. It is stamped when the mistake is counted, retired on a timer, and
 * additionally stops rendering the moment the cell no longer holds a wrong entry (undone, cleared
 * or corrected) — the red means "this entry is wrong", so it must never outlive that being true.
 * Restore-from-save must never fire it: a save records that mistakes happened, not that one is
 * happening right now.
 */

export const WRONG_ENTRY_FLASH_MS = 1500;

export type WrongEntryFlash = {
  /** The cell whose entry was counted as the mistake. */
  cell: number;
  /** Absolute time the flash retires (stamp time + WRONG_ENTRY_FLASH_MS). */
  untilMs: number;
};

/** The flash to stamp for a mistake counted at `nowMs` in `cell`. */
export function flashForMistake(cell: number, nowMs: number): WrongEntryFlash {
  return { cell, untilMs: nowMs + WRONG_ENTRY_FLASH_MS };
}

/**
 * Whether a flash's time is up. Used as the clear guard: a stale timer scheduled for an EARLIER
 * flash passes an earlier `nowMs`, fails this check against a newer flash, and so can never cut
 * the newer flash short.
 */
export function isFlashExpired(flash: WrongEntryFlash | null, nowMs: number): boolean {
  if (!flash) return true;
  return nowMs >= flash.untilMs;
}

/**
 * The cell to paint this frame, or null when the flash no longer applies: no flash, or the cell no
 * longer holds a wrong non-given entry (the player undid, cleared or corrected it — or the state
 * is somehow inconsistent, e.g. pointing at a given, in which case honesty says paint nothing).
 * Time-based retirement is the store's job (see isFlashExpired); this only checks the board.
 */
export function wrongEntryFlashCell(args: {
  flash: WrongEntryFlash | null;
  puzzle: ReadonlyArray<number>;
  solution: ReadonlyArray<number>;
  givensMask: ReadonlyArray<boolean>;
}): number | null {
  const flash = args.flash;
  if (!flash) return null;
  const i = flash.cell;
  if (i < 0 || i > 80) return null;
  if (args.givensMask[i]) return null;
  const v = args.puzzle[i] ?? 0;
  if (v === 0) return null;
  if (v === args.solution[i]) return null;
  return i;
}
