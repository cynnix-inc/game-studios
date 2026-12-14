import { HINT_MODES, hintModeChips, hintModeLabel, oneTimeHelperRows, toolbarHint, hintCost } from './hintDrawerModel';

it('discloses each Daily action and the exact scoring cost before the tap', () => {
  expect(toolbarHint('logic', 0, false)).toEqual({ action: 'logic', label: 'Hint', cost: '+30s' });
  expect(toolbarHint('escalate', 1, false)).toEqual({ action: 'assist', label: 'Assist', cost: '+45s' });
  expect(toolbarHint('escalate', 2, false)).toEqual({ action: 'direct', label: 'Reveal', cost: '+120s' });
  expect(toolbarHint('assist', 0, true).cost).toBe('Free');
  expect(oneTimeHelperRows({checkCellAvailable: true}).map(row => hintCost(row.kind))).toEqual(['+30s', '+90s', '+60s']);
});

describe('hintModeChips: the segmented Hint mode group', () => {
  it('renders the four modes in the locked order with their plain-English labels', () => {
    expect(HINT_MODES).toEqual(['direct', 'logic', 'assist', 'escalate']);
    expect(hintModeChips('direct').map((c) => c.label)).toEqual(['Direct', 'Logic', 'Assist', 'Escalate']);
  });

  it('exactly one chip is selected: the persisted mode', () => {
    for (const mode of HINT_MODES) {
      const chips = hintModeChips(mode);
      expect(chips.filter((c) => c.selected).map((c) => c.mode)).toEqual([mode]);
    }
  });

  it('labels are stable per mode (they double as accessibility labels)', () => {
    expect(hintModeLabel('direct')).toBe('Direct');
    expect(hintModeLabel('logic')).toBe('Logic');
    expect(hintModeLabel('assist')).toBe('Assist');
    expect(hintModeLabel('escalate')).toBe('Escalate');
  });
});

describe('oneTimeHelperRows: the visible one-time helpers group', () => {
  it('lists Check Square, Check Board and Show Next Move, in that order', () => {
    expect(oneTimeHelperRows({ checkCellAvailable: true }).map((r) => r.label)).toEqual([
      'Check Square',
      'Check Board',
      'Show Next Move',
    ]);
  });

  it('every row keeps its honest one-line description (what it does AND what it never reveals)', () => {
    const rows = oneTimeHelperRows({ checkCellAvailable: true });
    const byKind = new Map(rows.map((r) => [r.kind, r] as const));
    expect(byKind.get('check_selected_cell')!.description).toContain('never the value');
    expect(byKind.get('check_whole_board')!.description).toContain('never which ones');
    expect(byKind.get('highlight_next_move')!.description).toContain('No explanation');
  });

  it('only Check Square has a precondition: disabled (not hidden) without a checkable selection', () => {
    const unavailable = oneTimeHelperRows({ checkCellAvailable: false });
    expect(unavailable.find((r) => r.kind === 'check_selected_cell')!.disabled).toBe(true);
    expect(unavailable.find((r) => r.kind === 'check_whole_board')!.disabled).toBe(false);
    expect(unavailable.find((r) => r.kind === 'highlight_next_move')!.disabled).toBe(false);

    const available = oneTimeHelperRows({ checkCellAvailable: true });
    expect(available.every((r) => !r.disabled)).toBe(true);
  });
});
