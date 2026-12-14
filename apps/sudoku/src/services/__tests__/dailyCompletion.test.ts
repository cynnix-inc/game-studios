const mockRead = jest.fn();
const mockWrite = jest.fn();
jest.mock('@cynnix-studios/game-foundation', () => ({
  createSaveService: () => ({ local: { read: mockRead, write: mockWrite } }),
}));
import { markDailyCompleted } from '../dailyCompletion';

test('a rejected device write cannot be reported as a saved Daily', async () => {
  mockRead.mockResolvedValueOnce(null);
  mockWrite.mockResolvedValueOnce({ ok: false });
  await expect(markDailyCompleted({ dateKey: '2026-10-03' })).rejects.toThrow('Could not save the Daily result');
});

test('saving a result keeps previous dates and stores the actual score and time separately', async () => {
  mockRead.mockResolvedValueOnce({ data: { byDateKey: { '2026-10-02': { completedAtMs: 100 } } } });
  mockWrite.mockResolvedValueOnce({ ok: true });
  await markDailyCompleted({ dateKey: '2026-10-03', completedAtMs: 200, rawTimeMs: 42000, scoreMs: 72000 });
  expect(mockWrite).toHaveBeenLastCalledWith({
    gameKey: 'sudoku', slot: 'daily:completion_index_v1',
    data: { v: 1, byDateKey: {
      '2026-10-02': { completedAtMs: 100 },
      '2026-10-03': { completedAtMs: 200, rawTimeMs: 42000, scoreMs: 72000 },
    } },
  });
});
