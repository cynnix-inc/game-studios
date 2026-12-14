const slots = new Map<string, unknown>();
const write = jest.fn(async (input: { slot: string; data: object }) => {
  slots.set(input.slot, input.data);
  return { ok: true };
});
const read = jest.fn(async (_gameKey: string, slot: string) => ({ data: slots.get(slot) }));

jest.mock('@cynnix-studios/game-foundation', () => ({
  createSaveService: () => ({ local: { read, write } }),
}));

import { personalBestVersion, readPersonalBests, recordPersonalBest, subscribeToPersonalBests } from '../personalBests';

const run = {
  profile: null,
  mode: 'free',
  variantId: 'classic',
  difficulty: 'novice',
  rawTimeMs: 123_456,
  completedAtMs: 1_795_111_200_000,
  clientSubmissionId: 'completed-id',
  zen: false,
  isReplay: false,
} as const;

beforeEach(() => {
  slots.clear();
});

test('a first result, a new best, a tie and a slower solve only persist genuine records', async () => {
  expect(await recordPersonalBest(run)).toEqual({ kind: 'first', rawTimeMs: 123_456, previousMs: null });
  expect(await recordPersonalBest(run)).toBeNull();
  expect(await recordPersonalBest({ ...run, rawTimeMs: 135_000 })).toBeNull();
  expect(await recordPersonalBest({ ...run, rawTimeMs: 65_000 })).toEqual({
    kind: 'improved', rawTimeMs: 65_000, previousMs: 123_456,
  });
  expect(write).toHaveBeenCalledTimes(2);
  expect(await readPersonalBests(null)).toEqual([{
    mode: 'free', variantId: 'classic', difficulty: 'novice', rawTimeMs: 65_000, completedAtMs: run.completedAtMs,
  }]);
});

test('records compare only within mode, variant and difficulty, newest records first', async () => {
  const attempts = [
    recordPersonalBest(run),
    recordPersonalBest({ ...run, mode: 'daily', completedAtMs: run.completedAtMs + 2 }),
    recordPersonalBest({ ...run, difficulty: 'expert', completedAtMs: run.completedAtMs + 3 }),
    recordPersonalBest({ ...run, variantId: 'killer', completedAtMs: run.completedAtMs + 1 }),
    recordPersonalBest({ ...run, rawTimeMs: 123_455 }),
  ];
  const records = await readPersonalBests(null);
  expect(records.map((r) => [r.mode, r.variantId, r.difficulty, r.rawTimeMs])).toEqual([
    ['free', 'classic', 'expert', 123_456],
    ['daily', 'classic', 'novice', 123_456],
    ['free', 'killer', 'novice', 123_456],
    ['free', 'classic', 'novice', 123_455],
  ]);
  expect((await Promise.all(attempts)).map((item) => item?.kind)).toEqual(['first', 'first', 'first', 'first', 'improved']);
});

test.each([
  { zen: true }, { isReplay: true }, { mode: 'daily' as const, isReplay: true },
  { mode: 'daily' as const, variantId: 'killer' as const }, { completedAtMs: null },
  { clientSubmissionId: null }, { rawTimeMs: -1 }, { rawTimeMs: 0 }, { rawTimeMs: Number.NaN },
])('ineligible or unfinished runs never establish a record %p', async (patch) => {
  expect(await recordPersonalBest({ ...run, ...patch })).toBeNull();
  expect(write).not.toHaveBeenCalled();
});

test('guest and signed-in players on the same device see only their own records', async () => {
  const guest = { mode: 'guest', guestId: 'example', displayName: 'Guest' } as const;
  const player = { mode: 'supabase', userId: 'example' } as const;
  await recordPersonalBest({ ...run, profile: player, rawTimeMs: 50_000 });
  await recordPersonalBest({ ...run, profile: guest, rawTimeMs: 80_000 });
  expect(await readPersonalBests(null)).toEqual([]);
  expect(await readPersonalBests({ ...player, userId: 'other' })).toEqual([]);
  expect((await readPersonalBests(player))[0]?.rawTimeMs).toBe(50_000);
  expect((await readPersonalBests(guest))[0]?.rawTimeMs).toBe(80_000);
});

test('Progress refreshes only for a saved improvement, even if Daily finishes after navigation', async () => {
  const onChange = jest.fn();
  const previousVersion = personalBestVersion();
  const unsubscribe = subscribeToPersonalBests(onChange);
  const daily = { ...run, mode: 'daily' as const };
  write.mockResolvedValueOnce({ ok: false });
  await recordPersonalBest(daily);
  expect(onChange).not.toHaveBeenCalled();
  await recordPersonalBest(daily);
  await recordPersonalBest(daily);
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(personalBestVersion()).toBe(previousVersion + 1);
  unsubscribe();
  await recordPersonalBest({ ...daily, rawTimeMs: 45_000 });
  expect(onChange).toHaveBeenCalledTimes(1);
});

test('rejects malformed records while preserving valid times', async () => {
  read.mockResolvedValueOnce({ data: { records: [null, { ...run, difficulty: 'easy' }, { ...run, rawTimeMs: -1 },
    { ...run, variantId: 'unknown' }, { ...run, mode: 'invalid' }, { ...run, rawTimeMs: 2_000 }, run] } });
  expect(await readPersonalBests(null)).toEqual([expect.objectContaining({ rawTimeMs: 2_000 })]);
});

test('failed reads and failed writes do not break play or announce an unsaved record', async () => {
  read.mockRejectedValueOnce(new Error('blocked'));
  expect(await readPersonalBests(null)).toEqual([]);
  read.mockRejectedValueOnce(new Error('blocked'));
  expect(await recordPersonalBest(run)).toBeNull();
  write.mockRejectedValueOnce(new Error('full'));
  expect(await recordPersonalBest(run)).toBeNull();
  write.mockResolvedValueOnce({ ok: false });
  expect(await recordPersonalBest(run)).toBeNull();
  expect(await readPersonalBests(null)).toEqual([]);
  expect((await recordPersonalBest(run))?.kind).toBe('first');
});
