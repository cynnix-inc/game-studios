import {
  boardVersion,
  subscribeToBoards,
  boardKey,
  clearBoards,
  readBoards,
  saveBoard,
} from '../boardSlots';

function memoryStorage() {
  let clock = 0;
  const slots = new Map<string, { data: object; updatedAtMs: number }>();
  let failNextMainWrite = false;
  const local = {
    read: async (_game: string, slot: string) => slots.get(slot) ?? null,
    clear: async (_game: string, slot: string) => {
      slots.delete(slot);
    },
    write: async ({ slot, data }: { slot: string; data: object }) => {
      if (slot === 'main' && failNextMainWrite) {
        failNextMainWrite = false;
        throw new Error('storage full');
      }
      slots.set(slot, { data, updatedAtMs: ++clock });
    },
  } as unknown as Parameters<typeof saveBoard>[0];
  return {
    local,
    slots,
    failMain: () => {
      failNextMainWrite = true;
    },
  };
}

const classic = { mode: 'free', variantId: 'classic', runStatus: 'paused' };
const killer = { ...classic, variantId: 'killer' };
const daily = { mode: 'daily', dailyDateKey: '2026-12-10', runStatus: 'paused' };

describe('local save slots', () => {
  it('parks an original Classic save on the first switch', async () => {
    const { local } = memoryStorage();
    const legacy = { serializedSolution: 'saved' };
    expect(boardKey(legacy)).toBe('free:classic');
    await saveBoard(local, legacy);
    await saveBoard(local, daily);
    expect(await readBoards(local)).toEqual([daily, legacy]);
  });

  it('serializes overlapping switches and keeps each date and variant once', async () => {
    const { local } = memoryStorage();
    const tomorrow = { ...daily, dailyDateKey: '2026-12-11' };
    const changed = { ...classic, revision: 9 };
    await Promise.all(
      [classic, daily, killer, tomorrow, changed].map((board) => saveBoard(local, board)),
    );
    expect(await readBoards(local)).toEqual([changed, tomorrow, killer, daily]);
  });

  it.each(['failed', 'completed'])('never resurrects a %s game', async (runStatus) => {
    const { local } = memoryStorage();
    await saveBoard(local, killer);
    await saveBoard(local, daily);
    await saveBoard(local, { ...killer, runStatus });
    await saveBoard(local, daily);
    expect(await readBoards(local)).toEqual([daily]);
  });

  it('keeps both copies if switching fails, then allows retry', async () => {
    const { local, failMain } = memoryStorage();
    await saveBoard(local, daily);
    await saveBoard(local, killer);
    failMain();
    await expect(saveBoard(local, daily)).rejects.toThrow('storage full');
    expect(await readBoards(local)).toEqual([killer, daily]);
    await saveBoard(local, daily);
    expect(await readBoards(local)).toEqual([daily, killer]);
  });

  it('notifies an already open menu after a cloud pull or logout, never a stale pull', async () => {
    const { local } = memoryStorage();
    const versions: number[] = [];
    const version = boardVersion();
    const stop = subscribeToBoards(() => versions.push(boardVersion()));
    await saveBoard(local, classic, null);
    await saveBoard(local, killer, null);
    await clearBoards(local);
    stop();
    await saveBoard(local, daily);
    expect(versions).toEqual([version + 1, version + 2]);
  });

  it('rejects delayed cloud pulls after edits or logout and clears every slot', async () => {
    const { local, slots } = memoryStorage();
    await saveBoard(local, classic);
    const stamp = slots.get('main')!.updatedAtMs;
    await saveBoard(local, daily, stamp);
    await saveBoard(local, killer, stamp);
    expect(await readBoards(local)).toEqual([daily, classic]);
    await clearBoards(local);
    await saveBoard(local, killer, stamp);
    expect(slots.size).toBe(0);
  });
});
