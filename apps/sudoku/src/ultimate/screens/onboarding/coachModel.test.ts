import { COACH_TIP_ORDER, activeCoachTip, coachFlagKey, coachTipContent, doneMapFromFlags, type CoachTipId } from './coachModel';
import { FLAGS_ALL_SEEN, FLAGS_NONE_SEEN } from './onboardingFlagsModel';

describe('activeCoachTip: one tip at a time, fixed order', () => {
  it('fresh player: digit pad first', () => {
    expect(activeCoachTip({ digitPad: false, notes: false, hint: false })).toBe('digitPad');
  });

  it('digit pad done → notes; notes done → hint', () => {
    expect(activeCoachTip({ digitPad: true, notes: false, hint: false })).toBe('notes');
    expect(activeCoachTip({ digitPad: true, notes: true, hint: false })).toBe('hint');
  });

  it('all done → nothing renders ever again', () => {
    expect(activeCoachTip({ digitPad: true, notes: true, hint: true })).toBeNull();
  });

  it('out-of-order dismissal skips ahead (interactions retire tips that never showed)', () => {
    // Player toggled Notes while the digit-pad tip was up: notes never shows.
    expect(activeCoachTip({ digitPad: true, notes: true, hint: false })).toBe('hint');
    expect(activeCoachTip({ digitPad: false, notes: true, hint: true })).toBe('digitPad');
  });
});

describe('flag mapping', () => {
  it('every tip maps to a distinct persisted flag', () => {
    const keys = COACH_TIP_ORDER.map(coachFlagKey);
    expect(keys).toEqual(['coachDigitPadDone', 'coachNotesDone', 'coachHintDone']);
    expect(new Set(keys).size).toBe(COACH_TIP_ORDER.length);
  });

  it('doneMapFromFlags round-trips both extremes', () => {
    expect(doneMapFromFlags(FLAGS_NONE_SEEN)).toEqual({ digitPad: false, notes: false, hint: false });
    expect(doneMapFromFlags(FLAGS_ALL_SEEN)).toEqual({ digitPad: true, notes: true, hint: true });
  });
});

describe('tip content', () => {
  it('every tip has copy and a unique dismiss label', () => {
    const ids: CoachTipId[] = [...COACH_TIP_ORDER];
    const labels = ids.map((id) => {
      const c = coachTipContent(id);
      expect(c.title.length).toBeGreaterThan(0);
      expect(c.body.length).toBeGreaterThan(0);
      return c.dismissLabel;
    });
    expect(new Set(labels).size).toBe(ids.length);
  });

  it('the hint tip sells the actual differentiator: named techniques', () => {
    expect(coachTipContent('hint').body.toLowerCase()).toContain('techniques');
  });
});
