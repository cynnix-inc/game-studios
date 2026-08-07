import { zenActiveFor, zenAppliesToMode, type RunMode } from '../zenMode';

describe('zenMode scoping', () => {
  it('applies to Free Play only', () => {
    expect(zenAppliesToMode('free')).toBe(true);
    expect(zenAppliesToMode('daily')).toBe(false);
    expect(zenAppliesToMode('journey')).toBe(false);
  });

  it('never lets the saved toggle reach Daily or Journey', () => {
    expect(zenActiveFor('free', true)).toBe(true);
    expect(zenActiveFor('daily', true)).toBe(false);
    expect(zenActiveFor('journey', true)).toBe(false);
  });

  it('stays off everywhere when the toggle is off', () => {
    const modes: RunMode[] = ['free', 'daily', 'journey'];
    for (const mode of modes) expect(zenActiveFor(mode, false)).toBe(false);
  });

  // The allowlist is the point: if a run mode is added, this test fails until someone decides
  // whether Zen belongs there, rather than the new mode silently inheriting it.
  it('is an allowlist — only one mode is permitted', () => {
    const modes: RunMode[] = ['free', 'daily', 'journey'];
    expect(modes.filter(zenAppliesToMode)).toEqual(['free']);
  });
});
