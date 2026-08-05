import { foldMovesToState, type SudokuMove } from '../src/engine/moveLog';

function m(
  partial: Omit<SudokuMove, 'schemaVersion'> & Partial<Pick<SudokuMove, 'schemaVersion'>>,
): SudokuMove {
  return { schemaVersion: 1, ...partial };
}

/**
 * Regression tests for finding F2: the fold could not represent a failed run,
 * and applied board edits after a run had finished.
 */
describe('move log fold — terminal states and given cells (F2)', () => {
  test('a fail move ends the run as failed', () => {
    const out = foldMovesToState({ startedAtMs: 0 }, [
      m({ device_id: 'a', rev: 1, ts: 10, kind: 'set', cell: 0, value: 3 }),
      m({ device_id: 'a', rev: 2, ts: 20, kind: 'fail' }),
    ]);
    expect(out.runStatus).toBe('failed');
    expect(out.completedAtMs).toBeNull();
  });

  test('a failed run cannot be resurrected by later moves from another device', () => {
    const out = foldMovesToState({ startedAtMs: 0 }, [
      m({ device_id: 'a', rev: 1, ts: 10, kind: 'fail' }),
      // Second device kept playing and its moves merged in with later timestamps.
      m({ device_id: 'b', rev: 1, ts: 20, kind: 'resume' }),
      m({ device_id: 'b', rev: 2, ts: 30, kind: 'set', cell: 5, value: 7 }),
      m({ device_id: 'b', rev: 3, ts: 40, kind: 'complete', clientSubmissionId: 'sub-1' }),
    ]);
    expect(out.runStatus).toBe('failed');
    expect(out.puzzle[5]).toBe(0);
    expect(out.completedAtMs).toBeNull();
    expect(out.completionClientSubmissionId).toBeNull();
  });

  test('board edits after completion are ignored', () => {
    const out = foldMovesToState({ startedAtMs: 0 }, [
      m({ device_id: 'a', rev: 1, ts: 10, kind: 'set', cell: 0, value: 4 }),
      m({ device_id: 'a', rev: 2, ts: 20, kind: 'complete', clientSubmissionId: 'sub-1' }),
      // Later-timestamped edits from a second device must not mutate a finished board.
      m({ device_id: 'b', rev: 1, ts: 30, kind: 'set', cell: 0, value: 9 }),
      m({ device_id: 'b', rev: 2, ts: 40, kind: 'clear', cell: 0 }),
      m({ device_id: 'b', rev: 3, ts: 50, kind: 'note_add', cell: 1, value: 6 }),
    ]);
    expect(out.runStatus).toBe('completed');
    expect(out.completedAtMs).toBe(20);
    expect(out.puzzle[0]).toBe(4);
    expect(out.notes[1]!.size).toBe(0);
  });

  test('mistake and hint counters still stop at completion', () => {
    const out = foldMovesToState({ startedAtMs: 0 }, [
      m({ device_id: 'a', rev: 1, ts: 10, kind: 'mistake' }),
      m({ device_id: 'a', rev: 2, ts: 20, kind: 'hint', hintType: 'check_selected_cell' }),
      m({ device_id: 'a', rev: 3, ts: 30, kind: 'complete' }),
      m({ device_id: 'b', rev: 1, ts: 40, kind: 'mistake' }),
      m({ device_id: 'b', rev: 2, ts: 50, kind: 'hint', hintType: 'check_selected_cell' }),
    ]);
    expect(out.mistakesCount).toBe(1);
    expect(out.hintsUsedCount).toBe(1);
  });

  test('with a givensMask, no move can overwrite or blank a given cell', () => {
    const puzzle = Array.from({ length: 81 }, (_, i) => (i === 0 ? 5 : 0));
    const givensMask = Array.from({ length: 81 }, (_, i) => i === 0);

    const out = foldMovesToState({ startedAtMs: 0, puzzle, givensMask }, [
      m({ device_id: 'evil', rev: 1, ts: 10, kind: 'clear', cell: 0 }),
      m({ device_id: 'evil', rev: 2, ts: 20, kind: 'set', cell: 0, value: 9 }),
      m({ device_id: 'evil', rev: 3, ts: 30, kind: 'note_add', cell: 0, value: 4 }),
      // A normal edit on a non-given cell still applies.
      m({ device_id: 'a', rev: 1, ts: 40, kind: 'set', cell: 1, value: 8 }),
    ]);

    expect(out.puzzle[0]).toBe(5);
    expect(out.notes[0]!.size).toBe(0);
    expect(out.puzzle[1]).toBe(8);
  });

  test('without a givensMask the fold behaves as before (backwards compatible)', () => {
    const out = foldMovesToState({ startedAtMs: 0 }, [
      m({ device_id: 'a', rev: 1, ts: 10, kind: 'set', cell: 0, value: 1 }),
      m({ device_id: 'b', rev: 1, ts: 20, kind: 'set', cell: 0, value: 2 }),
      m({ device_id: 'a', rev: 2, ts: 30, kind: 'clear', cell: 0 }),
      m({ device_id: 'b', rev: 2, ts: 40, kind: 'set', cell: 0, value: 9 }),
    ]);
    expect(out.puzzle[0]).toBe(9);
    expect(out.runStatus).toBe('running');
  });
});
