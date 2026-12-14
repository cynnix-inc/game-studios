import type { SaveService } from '@cynnix-studios/game-foundation';
import { computeDailyCacheKeysToEvict, type DailyManifestV1, type DailyPayloadV1 } from '@cynnix-studios/sudoku-core';

import { unfinishedDailyKeys } from './boardSlots';

const GAME_KEY = 'sudoku';
const DAILY_SLOT_PREFIX = 'daily:';
const DAILY_INDEX_SLOT = 'daily:index';

function dailySlot(dateKey: string) {
  return `${DAILY_SLOT_PREFIX}${dateKey}`;
}

export type DailyCacheIndexV1 = {
  v: 1;
  cachedDateKeys: string[];
};

function normalizeUniqueDateKeys(keys: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const k of keys) {
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(k);
  }
  return out;
}

export async function readDailyCacheIndex(saveService: SaveService): Promise<DailyCacheIndexV1> {
  const saved = await saveService.local.read<Record<string, unknown>>(GAME_KEY, DAILY_INDEX_SLOT);
  if (!saved) return { v: 1, cachedDateKeys: [] };
  const raw = saved.data as Record<string, unknown>;
  if (raw.v !== 1 || !Array.isArray(raw.cachedDateKeys)) return { v: 1, cachedDateKeys: [] };
  const keys = raw.cachedDateKeys.filter((x): x is string => typeof x === 'string');
  return { v: 1, cachedDateKeys: normalizeUniqueDateKeys(keys) };
}

export async function writeDailyCacheIndex(saveService: SaveService, index: DailyCacheIndexV1): Promise<void> {
  await saveService.local.write({
    gameKey: GAME_KEY,
    slot: DAILY_INDEX_SLOT,
    data: { v: 1, cachedDateKeys: normalizeUniqueDateKeys(index.cachedDateKeys) },
  });
}

/**
 * The cache index is a single stored list, and several cache passes can run at once (a warm pass
 * plus whatever the Daily screen is loading). Read-modify-write on it must not interleave, or
 * index entries are lost and the payloads they point at are never evicted. Every mutation below
 * runs through this chain, and re-reads the index inside it.
 */
let indexMutationChain: Promise<unknown> = Promise.resolve();

function withDailyIndexLock<T>(task: () => Promise<T>): Promise<T> {
  const run = indexMutationChain.then(task, task);
  indexMutationChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function upsertDailyIndexForDateKey(saveService: SaveService, dateKey: string): Promise<void> {
  await withDailyIndexLock(async () => {
    const idx = await readDailyCacheIndex(saveService);
    if (idx.cachedDateKeys.includes(dateKey)) return;
    await writeDailyCacheIndex(saveService, { v: 1, cachedDateKeys: [...idx.cachedDateKeys, dateKey] });
  });
}

export async function evictDailiesNotInKeepSet(saveService: SaveService, keepDateKeys: string[]): Promise<string[]> {
  return withDailyIndexLock(async () => {
    const idx = await readDailyCacheIndex(saveService);
    const evict = computeDailyCacheKeysToEvict({ cachedKeys: idx.cachedDateKeys, keepKeys: keepDateKeys });
    if (evict.length === 0) return [];

    for (const dateKey of evict) {
      await saveService.local.clear(GAME_KEY, dailySlot(dateKey));
    }

    // Re-read: another pass may have added keys while we were clearing payloads.
    const latest = await readDailyCacheIndex(saveService);
    await writeDailyCacheIndex(saveService, {
      v: 1,
      cachedDateKeys: latest.cachedDateKeys.filter((k) => !evict.includes(k)),
    });

    return evict;
  });
}

/**
 * Opportunistically ensure the keep set is cached locally and evict older cached dailies beyond the keep set.
 * Pure IO orchestration: callers should run it in the background (non-blocking).
 */
export async function warmDailyCacheAndEvict(args: {
  saveService: SaveService;
  manifest: DailyManifestV1;
  keepDateKeys: string[];
  fetchPayload: (url: string) => Promise<DailyPayloadV1>;
  resolveUrl: (entryUrl: string) => string;
}): Promise<{ downloaded: string[]; evicted: string[] }> {
  const downloaded: string[] = [];

  // Index updates go through upsertDailyIndexForDateKey so they stay atomic against any other
  // pass running at the same time (holding a local copy of the index here lost writes).
  for (const dateKey of args.keepDateKeys) {
    const slot = dailySlot(dateKey);
    const existing = await args.saveService.local.read<Record<string, unknown>>(GAME_KEY, slot);
    if (existing) {
      await upsertDailyIndexForDateKey(args.saveService, dateKey);
      continue;
    }

    const entry = args.manifest.entries.find((e) => e.date_key === dateKey);
    if (!entry) continue;

    const payload = await args.fetchPayload(args.resolveUrl(entry.url));
    if (payload.date_key !== dateKey) continue;
    await args.saveService.local.write({
      gameKey: GAME_KEY,
      slot,
      data: payload,
    });
    downloaded.push(dateKey);

    await upsertDailyIndexForDateKey(args.saveService, dateKey);
  }

  // Resume needs the original solution. Keep it available offline for unfinished
  // archive games even once their date falls outside the rolling cache.
  const paused = await unfinishedDailyKeys(args.saveService.local);
  const evicted = await evictDailiesNotInKeepSet(args.saveService, [...args.keepDateKeys, ...paused]);
  return { downloaded, evicted };
}


