import { createSaveService } from '@cynnix-studios/game-foundation';
import { accountSlot, accountWritten, activeAccountId, onAccountChanged } from './accountScope';
import { parseAchievementsState, type CompletedRunFacts } from './achievementsModel';
import type { RankedDaily } from './dailyCompletion';
import { trimOldTimes } from './insights';
import type { Skill } from './journey';
import {
  awardProgress, emptyProgress, includeCalendar, includePriorStats, includeRun, mergeProgress,
  rewardMessage, sceneChange, type ProgressData,
} from './progressionModel';

export type { ProgressData } from './progressionModel';

const storage = createSaveService({ strictReads: true }).local;
const listeners = new Set<() => void>();
const slot = (owner: string | null) => accountSlot('progress_v2', owner);
let revision = 0;
function notify() {
  revision++;
  listeners.forEach(listener => listener());
}
onAccountChanged(notify);
export const progressVersion = () => revision;
export function subscribeProgress(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

let pending = Promise.resolve();
function serialize<T>(task: () => Promise<T>) {
  const next = pending.then(task);
  pending = next.then(() => undefined, () => undefined);
  return next;
}

const solved = new Map<string | null, Set<string>>();
function cacheSolved(owner: string | null, data: ProgressData) {
  solved.set(owner, new Set(Object.keys(data.solves).filter(key => key.startsWith('free:'))));
}

export function hasSolvedFreePlay(owner: string | null, fingerprint: string) {
  const key = 'free:' + fingerprint;
  return !!solved.get(owner)?.has(key) || !!failedWins.get(slot(owner))?.solves[key];
}

function parseProgress(raw: unknown) {
  const record = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value);
  const invalid = () => new Error('Unrecognised progress record.');
  if (!record(raw) || raw.v !== 2 || !record(raw.solves)) throw invalid();
  const parsed = mergeProgress(raw);
  for (const field of ['solves', 'passes', 'practised', 'prior', 'claims'] as const) {
    const values = raw[field];
    if (values !== undefined && (!record(values) || Object.keys(values).length !== Object.keys(parsed[field]).length)) throw invalid();
  }
  if (raw.badges !== undefined && (!record(raw.badges) || raw.badges.v !== 1 || !record(raw.badges.unlocked) ||
      Object.keys(raw.badges.unlocked).length !== Object.keys(parsed.badges.unlocked).length)) throw invalid();
  if (raw.display !== undefined && (!record(raw.display) || raw.display.at !== parsed.display.at ||
      raw.display.pinned !== parsed.display.pinned || !Array.isArray(raw.display.rotation) ||
      raw.display.rotation.length !== parsed.display.rotation.length)) throw invalid();
  return parsed;
}

async function load(owner: string | null) {
  const result = await storage.read<ProgressData>('sudoku', slot(owner));
  const data = result == null ? emptyProgress() : parseProgress(result.data);
  // The v1 slot never identified its owner. Keep it on-device even after sign-in.
  if (!owner && result == null) {
    const legacy = await storage.read<Record<string, unknown>>('sudoku', 'achievements_v1');
    data.badges = parseAchievementsState(legacy?.data) ?? data.badges;
  }
  cacheSolved(owner, data);
  return data;
}

export async function readProgressData(owner = activeAccountId()) {
  await pending;
  return load(owner);
}

const failedWins = new Map<string, ProgressData>();
export function retainUnsavedRun(owner: string | null, run: CompletedRunFacts) {
  const data = failedWins.get(slot(owner)) ?? emptyProgress();
  includeRun(data, run);
  if (!owner) data.guestBaseline = true;
  failedWins.set(slot(owner), data);
}
export function hasUnsavedProgress(owner = activeAccountId()) {
  return failedWins.has(slot(owner));
}

/** One local transaction for any combination of lesson, board, art or account changes. */
export function updateProgress(
  owner: string | null,
  apply: (data: ProgressData) => void | Promise<void>,
  options: { nowMs?: number; retainOnFailure?: boolean; fromCloud?: boolean } = {},
) {
  return serialize(async () => {
    const key = slot(owner);
    const before = await load(owner);
    const data = mergeProgress(before, failedWins.get(key));
    await apply(data);
    const now = options.nowMs ?? Date.now();
    awardProgress(data, now);
    trimOldTimes(data);
    const after = mergeProgress(data);
    const changed = JSON.stringify(after) !== JSON.stringify(before);
    if (changed) {
      try {
        const saved = await storage.write({ gameKey: 'sudoku', slot: key, data: after });
        if (!saved.ok) throw new Error('Progress could not be saved.');
      } catch (error) {
        if (!options.retainOnFailure) throw error;
        failedWins.set(key, after);
        return { before, after, saved: false };
      }
    }
    failedWins.delete(key);
    cacheSolved(owner, after);
    if (changed) {
      notify();
      if (!options.fromCloud) accountWritten(owner);
    }
    return { before, after, saved: true };
  });
}

export function getAccountProgress(userId: string) {
  if (!userId) throw new Error('Missing progress owner.');
  return readProgressData(userId);
}

export async function mergeAccountProgress(userId: string, remote: unknown) {
  if (!userId) throw new Error('Missing progress owner.');
  const verified = remote == null ? null : parseProgress(remote);
  const result = await updateProgress(userId, data => {
    Object.assign(data, mergeProgress(data, verified));
  }, { fromCloud: true });
  return result.after;
}

type HistoricalDaily = Pick<RankedDaily, 'utc_date' | 'raw_time_ms' | 'created_at'> & Partial<RankedDaily>;
export async function importAccountHistory(userId: string, stats: unknown, daily: HistoricalDaily[]) {
  if (!userId) throw new Error('Missing progress owner.');
  await updateProgress(userId, data => {
    includePriorStats(data, stats, Date.now());
    includeCalendar(data, {
      v: 1, byDateKey: Object.fromEntries(daily.map(row => [row.utc_date, {
        unknownCompletionTime: true, completedAtMs: 0,
        hintsUsedCount: row.hints_used_count, mistakesCount: row.mistakes_count,
      }])),
    });
  }, { fromCloud: true });
}

export async function saveSkill(owner: string | null, skill: Skill, independent: boolean) {
  const at = Date.now();
  const result = await updateProgress(owner, data => {
    const target = independent ? data.passes : data.practised;
    target[skill] ??= at;
  });
  return { data: result.after, reward: rewardMessage(result.before, result.after, at) };
}

export async function changeScene(owner: string | null, action: Parameters<typeof sceneChange>[1]) {
  if (owner !== activeAccountId()) return false;
  let allowed = false;
  try {
    await updateProgress(owner, data => { allowed = sceneChange(data, action, Date.now()); });
    return allowed;
  } catch {
    return false;
  }
}
