import type { createSaveService } from '@cynnix-studios/game-foundation';
import type { Difficulty } from '@cynnix-studios/sudoku-core';
import { accountSlot } from './accountScope';

const GAME_KEY = 'sudoku';
const MAX_STARTED_PER_DIFFICULTY = 500;

type FreePlayStartedV1 = {
  schemaVersion: 1;
  kind: 'sudoku_freeplay_started';
  byDifficulty: Partial<Record<Difficulty, string[]>>;
};

function isStringArray(x: unknown): x is string[] {
  return Array.isArray(x) && x.every((v) => typeof v === 'string');
}

function isFreePlayStartedV1(x: unknown): x is FreePlayStartedV1 {
  if (typeof x !== 'object' || x == null) return false;
  const r = x as Record<string, unknown>;
  if (r.schemaVersion !== 1) return false;
  if (r.kind !== 'sudoku_freeplay_started') return false;
  if (typeof r.byDifficulty !== 'object' || r.byDifficulty == null || Array.isArray(r.byDifficulty)) return false;
  for (const v of Object.values(r.byDifficulty as Record<string, unknown>)) {
    if (v == null) continue;
    if (!isStringArray(v)) return false;
  }
  return true;
}

/** Oldest deal first. This queue is for rotation only. It cannot prove a solve. */
export function createPlayHistory(
  saveService: ReturnType<typeof createSaveService>,
  variant: 'classic' | 'killer',
) {
  // Unlabelled v1 queues remain in the device's guest space.
  const base = variant === 'classic' ? 'freeplay:started:v1' : 'freeplay:killer:started:v1';
  type History = FreePlayStartedV1['byDifficulty'];
  const queues = new Map<string, History>();
  const loading = new Map<string, Promise<void>>();

  function persist(slot: string, byDifficulty: History) {
    const data: FreePlayStartedV1 = { schemaVersion: 1, kind: 'sudoku_freeplay_started', byDifficulty };
    // Blocked browser storage must not prevent play or lose this session's history.
    void saveService.local.write({ gameKey: GAME_KEY, slot, data }).catch(() => undefined);
  }

  return {
    async initFromStorage() {
      const slot = accountSlot(base);
      if (loading.has(slot)) return loading.get(slot);
      if (queues.has(slot)) return;
      const read = saveService.local.read(GAME_KEY, slot).then(saved => {
        loading.delete(slot);
        const previous = isFreePlayStartedV1(saved?.data) ? saved.data.byDifficulty : {};
        // The player can start immediately after switching accounts. Keep any
        // deals made while reading the old queue at the end, in the same slot.
        const recent = queues.get(slot);
        const merged = { ...previous };
        for (const difficulty of Object.keys(recent ?? {}) as Difficulty[]) {
          const ids = recent![difficulty]!;
          const older = (previous[difficulty] ?? []).filter(id => !ids.includes(id));
          merged[difficulty] = [...older, ...ids].slice(-MAX_STARTED_PER_DIFFICULTY);
        }
        queues.set(slot, merged);
        if (recent) persist(slot, merged);
      }).catch(() => { loading.delete(slot); });
      loading.set(slot, read);
      return read;
    },

    ranks(difficulty: Difficulty) {
      return new Map((queues.get(accountSlot(base))?.[difficulty] ?? []).map((id, index) => [id, index]));
    },

    record(difficulty: Difficulty, puzzleId: string) {
      const slot = accountSlot(base);
      const byDifficulty = queues.get(slot) ?? {};
      const ids = (byDifficulty[difficulty] ?? []).filter((id) => id !== puzzleId);
      ids.push(puzzleId);
      const updated = { ...byDifficulty, [difficulty]: ids.slice(-MAX_STARTED_PER_DIFFICULTY) };
      queues.set(slot, updated);
      if (!loading.has(slot)) persist(slot, updated);
    },
  };
}


