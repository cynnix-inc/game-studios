import {
  INTRO_PANEL_COUNT,
  introPanelAnnouncement,
  introStartAction,
  nextIntroPanel,
  prevIntroPanel,
  type IntroPanel,
} from './introModel';

describe('intro panel navigation', () => {
  it('has exactly three panels', () => {
    expect(INTRO_PANEL_COUNT).toBe(3);
  });

  it('next walks 1 → 2 → 3 and clamps at 3', () => {
    expect(nextIntroPanel(1)).toBe(2);
    expect(nextIntroPanel(2)).toBe(3);
    expect(nextIntroPanel(3)).toBe(3);
  });

  it('back walks 3 → 2 → 1 and clamps at 1', () => {
    expect(prevIntroPanel(3)).toBe(2);
    expect(prevIntroPanel(2)).toBe(1);
    expect(prevIntroPanel(1)).toBe(1);
  });
});

describe('panel 3 start routing (owner-approved variants)', () => {
  it("\"I'm new\" starts a Novice classic Free Play game", () => {
    expect(introStartAction('new')).toEqual({ kind: 'freePlay', difficulty: 'novice' });
  });

  it('"I play sometimes" starts Skilled', () => {
    expect(introStartAction('sometimes')).toEqual({ kind: 'freePlay', difficulty: 'skilled' });
  });

  it('"Bring it on" starts today\'s daily', () => {
    expect(introStartAction('daily')).toEqual({ kind: 'daily' });
  });
});

describe('screen-reader announcements', () => {
  it('every panel announces its own step, and the three are distinct', () => {
    const panels: IntroPanel[] = [1, 2, 3];
    const texts = panels.map(introPanelAnnouncement);
    for (const [i, text] of texts.entries()) {
      expect(text).toContain(`${panels[i]} of 3`);
      expect(text.length).toBeGreaterThan(10);
    }
    expect(new Set(texts).size).toBe(3);
  });
});
