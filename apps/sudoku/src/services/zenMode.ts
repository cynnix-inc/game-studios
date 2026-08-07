/**
 * Where Zen is allowed to take effect.
 *
 * Zen is stored as one saved toggle, but it is NOT a global preference and it is NOT a game type.
 * It is a Free Play modifier: unlimited lives, and the time-pressure numbers hidden.
 *
 * It may only apply to Free Play. Daily Challenge is a ranked, comparable run — everyone plays the
 * same board under the same rules, so a saved preference must never quietly disarm it, or two
 * players' "same" result would mean different things. Journey (not built yet) is a designed
 * progression for the same reason.
 *
 * This is an allowlist, not a Daily exclusion, and deliberately so: a run mode added later gets no
 * Zen until someone decides it should, rather than inheriting it by forgetting to exclude it here.
 */
export type RunMode = 'free' | 'daily' | 'journey';

export function zenAppliesToMode(mode: RunMode): boolean {
  return mode === 'free';
}

/** The single question every caller should ask: is Zen actually in force for this run? */
export function zenActiveFor(mode: RunMode, zenToggleOn: boolean): boolean {
  return zenToggleOn && zenAppliesToMode(mode);
}
