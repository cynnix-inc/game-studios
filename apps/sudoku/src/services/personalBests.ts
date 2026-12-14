import { createSaveService, type PlayerProfile } from '@cynnix-studios/game-foundation';
import { DIFFICULTIES, type Difficulty } from '@cynnix-studios/sudoku-core';
import { normalizePlayVariant, type PlayVariant } from '../ultimate/screens/game/variantRules';
import { accountWritten } from './accountScope';
import { saveOrRetain } from './recordRecovery';

export type PersonalBest = {
  mode: 'daily' | 'free';
  variantId: PlayVariant;
  difficulty: Difficulty;
  rawTimeMs: number;
  completedAtMs: number;
};

type FinishedRun = Omit<PersonalBest, 'completedAtMs'> & {
  profile: PlayerProfile | null;
  completedAtMs: number | null;
  clientSubmissionId: string | null;
  zen: boolean;
  isReplay: boolean;
};

export type PersonalBestUpdate = {
  kind: 'first' | 'improved';
  previousMs: number | null;
  rawTimeMs: number;
};

const storage = createSaveService({ strictReads: true }).local;
const gameKey = 'sudoku';

// Bests are separate from stats. Only eligible timed finishes qualify.
function recordSlot(profile: PlayerProfile | null): string {
  const owner = profile?.mode === 'supabase'
    ? 'account:' + encodeURIComponent(profile.userId)
    : profile ? 'guest:' + encodeURIComponent(profile.guestId) : 'local';
  return 'personal_bests_v1:' + owner;
}

function isRecord(input: unknown): input is PersonalBest {
  if (!input || typeof input !== 'object') return false;
  const item = input as PersonalBest;
  return (item.mode === 'free' || (item.mode === 'daily' && item.variantId === 'classic')) &&
    normalizePlayVariant(item.variantId) === item.variantId &&
    DIFFICULTIES.includes(item.difficulty) &&
    Number.isFinite(item.rawTimeMs) && item.rawTimeMs > 0 &&
    Number.isSafeInteger(item.completedAtMs) && item.completedAtMs > 0 && Number.isFinite(new Date(item.completedAtMs).getTime());
}

function category(item: PersonalBest): string {
  return [item.mode, item.variantId, item.difficulty].join(':');
}

async function readRecords(slot: string, forUpdate = false) {
  const save = await storage.read<{ records?: unknown }>(gameKey, slot);
  if (forUpdate && save?.data && (!Array.isArray(save.data.records) || !save.data.records.every(isRecord))) {
    throw new Error('Cannot read personal records.');
  }
  const results = new Map<string, PersonalBest>();
  if (Array.isArray(save?.data?.records)) {
    for (const item of save.data.records) {
      if (!isRecord(item)) continue;
      const previous = results.get(category(item));
      if (!previous || item.rawTimeMs < previous.rawTimeMs) results.set(category(item), item);
    }
  }
  return results;
}

// Serialize local reads and writes. A fast return to Progress should already show
// the result, and two nearly simultaneous completions should retain both records.
let pending = Promise.resolve();

// A signed-in Daily submission can resolve after the player has already opened Progress.
const listeners = new Set<() => void>();
let revision = 0;
export function personalBestVersion() {
  return revision;
}
export function subscribeToPersonalBests(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function readPersonalBests(profile: PlayerProfile | null): Promise<PersonalBest[]> {
  await pending;
  try {
    const records = await readRecords(recordSlot(profile));
    return [...records.values()].sort((a, b) => b.completedAtMs - a.completedAtMs);
  } catch {
    return [];
  }
}

/** Called for a real completed board. The Daily pipeline determines first attempts. */
export async function recordPersonalBest(run: FinishedRun, onSaved?: (update: PersonalBestUpdate) => void): Promise<PersonalBestUpdate | null> {
  if (run.zen || run.isReplay || !run.clientSubmissionId || run.completedAtMs == null) return null;
  const { mode, variantId, difficulty, rawTimeMs, completedAtMs } = run;
  const best = { mode, variantId, difficulty, rawTimeMs, completedAtMs };
  if (!isRecord(best)) return null;
  const slot = recordSlot(run.profile);
  const owner = run.profile?.mode === 'supabase' ? run.profile.userId : null;
  return saveOrRetain(owner, 'best', async () => {
    const update = await saveBest(slot, owner, best);
    if (update) onSaved?.(update);
    return update;
  });
}

function saveBest(slot: string, owner: string | null, best: PersonalBest) {
  const operation = pending.then(async (): Promise<PersonalBestUpdate | null> => {
    const { rawTimeMs } = best;
    const records = await readRecords(slot, true);
    const key = category(best);
    const previous = records.get(key);
    if (previous && previous.rawTimeMs <= rawTimeMs) return null;

    records.set(key, best);
    const saved = await storage.write({ gameKey, slot, data: { records: [...records.values()] } });
    if (!saved.ok) throw new Error('Could not save best time.');
    accountWritten(owner);
    revision++;
    listeners.forEach((listener) => listener());
    return {
      kind: previous ? 'improved' : 'first',
      previousMs: previous?.rawTimeMs ?? null,
      rawTimeMs,
    };
  });
  pending = operation.then(() => undefined, () => undefined);
  return operation;
}

export function mergePersonalBests(owner: string, remote: unknown) {
  const operation = pending.then(async () => {
    const slot = 'personal_bests_v1:account:' + encodeURIComponent(owner);
    const records = await readRecords(slot, true);
    const incoming = (remote as { records?: unknown } | null)?.records;
    if (remote != null && (!Array.isArray(incoming) || !incoming.every(isRecord))) {
      throw new Error('Unrecognised personal bests.');
    }
    let changed = false;
    if (Array.isArray(incoming)) for (const best of incoming as PersonalBest[]) {
      const key = category(best);
      const previous = records.get(key);
      if (!previous || best.rawTimeMs < previous.rawTimeMs ||
          (best.rawTimeMs === previous.rawTimeMs && best.completedAtMs < previous.completedAtMs)) {
        changed = true;
        records.set(key, best);
      }
    }
    const data = { records: [...records.values()].sort((a, b) => category(a).localeCompare(category(b))) };
    if (changed) {
      const result = await storage.write({ gameKey, slot, data });
      if (!result.ok) throw new Error('Could not save personal bests.');
      revision++;
      listeners.forEach((listener) => listener());
    }
    return data;
  });
  pending = operation.then(() => undefined, () => undefined);
  return operation;
}
