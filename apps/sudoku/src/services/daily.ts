import { createSaveService, fetchWithTimeout } from '@cynnix-studios/game-foundation';
import { fetchJsonWithEtagCache, type EtagJsonCache } from '@cynnix-studios/game-foundation/http';
import {
  assertDailyManifest,
  assertDailyPayload,
  getLastNUtcDateKeys,
  type DailyManifestV1,
  type DailyPayloadV1,
  type Difficulty,
} from '@cynnix-studios/sudoku-core';

import { upsertDailyIndexForDateKey, warmDailyCacheAndEvict } from './dailyCache';
import { EARLIEST_DAILY_UTC_DATE } from './dailyCalendarModel';

const GAME_KEY = 'sudoku';
const DAILY_SLOT_PREFIX = 'daily:';
const DAILY_MANIFEST_SLOT = 'daily:manifest';

class InvalidDailyData extends Error {}

function dailySlot(dateKey: string) {
  return `${DAILY_SLOT_PREFIX}${dateKey}`;
}

function dailyBaseUrl(): string | null {
  const e2eToken = process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN;
  const base =
    process.env.EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL ??
    (e2eToken
      ? (globalThis as unknown as { __E2E_EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL?: string }).__E2E_EXPO_PUBLIC_SUDOKU_DAILY_BASE_URL
      : undefined);
  if (!base) {
    // Zero-config web default: host daily JSON in the same site under /puzzles/daily.
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      return `${window.location.origin}/puzzles/daily`;
    }
    return null;
  }
  return base.endsWith('/') ? base.slice(0, -1) : base;
}

function isWebRuntime(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

function fallbackWebDailyBaseUrl(): string | null {
  if (!isWebRuntime()) return null;
  return `${window.location.origin}/puzzles/daily`;
}

function dailyBaseUrlCandidates(): string[] {
  const primary = dailyBaseUrl();
  if (!primary) return [];
  const out = [primary];
  const fallback = fallbackWebDailyBaseUrl();
  if (fallback && fallback !== primary) out.push(fallback);
  return out;
}

export type DailyLoadOk = {
  ok: true;
  payload: DailyPayloadV1;
  source: 'remote' | 'cache';
};

export type DailyLoadUnavailable = {
  ok: false;
  reason: 'missing_base_url' | 'offline' | 'invalid_remote_payload';
};

export type DailyLoadResult = DailyLoadOk | DailyLoadUnavailable;

export const dailySaveService = createSaveService();

type ManifestCacheValue = { etag: string | null; json: unknown };

function makeManifestCache(): EtagJsonCache {
  return {
    get: async (key) => {
      const saved = await dailySaveService.local.read<ManifestCacheValue>(GAME_KEY, key);
      if (!saved) return null;
      const raw = saved.data;
      if (!raw || typeof raw !== 'object') return null;
      const obj = raw as Record<string, unknown>;
      const etag = obj.etag;
      const json = obj.json;
      if (etag != null && typeof etag !== 'string') return null;
      return { etag: (etag as string | null) ?? null, json };
    },
    set: async (key, value) => {
      await dailySaveService.local.write({
        gameKey: GAME_KEY,
        slot: key,
        data: value,
      });
    },
  };
}

function resolveUrl(base: string, url: string): string {
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  return `${base}/${url.replace(/^\//, '')}`;
}

export async function readCachedDaily(dateKey: string): Promise<DailyPayloadV1 | null> {
  const saved = await dailySaveService.local.read<Record<string, unknown>>(GAME_KEY, dailySlot(dateKey));
  if (!saved) return null;
  try {
    const payload = assertDailyPayload(normalizeDailyPayloadJson(saved.data));
    return payload.date_key === dateKey ? payload : null;
  } catch {
    return null;
  }
}

export async function writeCachedDaily(payload: DailyPayloadV1): Promise<void> {
  await dailySaveService.local.write({
    gameKey: GAME_KEY,
    slot: dailySlot(payload.date_key),
    data: payload,
  });
  await upsertDailyIndexForDateKey(dailySaveService, payload.date_key);
}

function normalizeDailyPayloadJson(input: unknown): unknown {
  // Back-compat: older daily JSONs used legacy difficulties:
  // `easy|medium|hard|expert|extreme`. Our engine contract uses:
  // `novice|skilled|advanced|expert|fiendish|ultimate`.
  //
  // Make parity requires showing difficulty everywhere; normalize at the boundary
  // so the rest of the app can stay typed against `Difficulty`.
  if (typeof input !== 'object' || input === null) return input;
  const obj = input as Record<string, unknown>;
  const raw = obj.difficulty;
  if (typeof raw !== 'string') return input;

  // If it's already a contract difficulty, keep it.
  if (raw === 'novice' || raw === 'skilled' || raw === 'advanced' || raw === 'expert' || raw === 'fiendish' || raw === 'ultimate') {
    return input;
  }

  const mapped =
    raw === 'easy'
      ? 'novice'
      : raw === 'medium'
        ? 'skilled'
        : raw === 'hard'
          ? 'advanced'
          : raw === 'expert'
            ? 'expert'
            : raw === 'extreme'
              ? 'ultimate'
              : null;

  if (!mapped) return input;
  return { ...obj, difficulty: mapped };
}

export async function fetchDailyManifest(): Promise<DailyManifestV1> {
  const base = dailyBaseUrl();
  if (!base) throw new Error('missing_base_url');
  return await fetchDailyManifestForBase(base);
}

// Released daily puzzles are immutable. Reuse their last checked index offline
// and on repeat visits, without requesting a board for every date on screen.
export async function loadDailyDifficulties(todayKey: string): Promise<Record<string, Difficulty>> {
  const levels: Record<string, Difficulty> = {};
  function addLevels(manifest: DailyManifestV1) {
    for (const entry of manifest.entries) {
      if (entry.difficulty && entry.date_key <= todayKey) levels[entry.date_key] = entry.difficulty;
    }
  }
  try {
    const cached = await makeManifestCache().get(DAILY_MANIFEST_SLOT);
    if (cached) addLevels(assertDailyManifest(cached.json));
  } catch {
    // A damaged local index can still be replaced by the normal network read.
  }
  if (levels[todayKey]) return levels;

  const latest = await fetchDailyManifest().catch(() => null);
  if (latest) addLevels(latest);
  if (!levels[todayKey]) {
    // An older manifest may still have a matching playable puzzle on disk.
    const cached = await readCachedDaily(todayKey).catch(() => null);
    if (cached) levels[todayKey] = cached.difficulty;
  }
  return levels;
}

// The calendar, Home and offline warm-up share one request per base.
const manifestInFlightByBase = new Map<string, Promise<DailyManifestV1>>();

function fetchDailyManifestForBase(base: string): Promise<DailyManifestV1> {
  const existing = manifestInFlightByBase.get(base);
  if (existing) return existing;

  const run = fetchDailyManifestForBaseUncached(base);
  manifestInFlightByBase.set(base, run);
  const clear = () => {
    if (manifestInFlightByBase.get(base) === run) manifestInFlightByBase.delete(base);
  };
  return run.then(
    (v) => {
      clear();
      return v;
    },
    (e: unknown) => {
      clear();
      throw e;
    },
  );
}

async function fetchDailyManifestForBaseUncached(base: string): Promise<DailyManifestV1> {
  const cache = makeManifestCache();
  const res = await fetchJsonWithEtagCache<DailyManifestV1>({
    cache,
    cacheKey: DAILY_MANIFEST_SLOT,
    input: `${base}/manifest.json`,
    init: undefined,
    policy: { timeoutMs: 10_000, maxAttempts: 3, idempotent: true },
    parse: assertDailyManifest,
  });
  if (!res.ok) {
    if (res.error?.code === 'INVALID_JSON' || res.error?.status === 404) throw new InvalidDailyData('invalid_manifest');
    throw new Error('manifest_unavailable');
  }
  return res.json;
}

export async function fetchDailyPayload(url: string): Promise<DailyPayloadV1> {
  const res = await fetchWithTimeout(
    url,
    undefined,
    { timeoutMs: 10_000, maxAttempts: 3, idempotent: true },
  );
  if (res.status === 404) throw new InvalidDailyData('missing_payload');
  if (!res.ok) throw new Error(`payload_http_${res.status}`);
  try {
    const json = (await res.json()) as unknown;
    return assertDailyPayload(normalizeDailyPayloadJson(json));
  } catch {
    throw new InvalidDailyData('invalid_payload');
  }
}

// Concurrent requests for the same day share one load (the Daily screen prefetches a whole month).
const loadInFlightByDateKey = new Map<string, Promise<DailyLoadResult>>();

export function loadDailyByDateKey(dateKey: string): Promise<DailyLoadResult> {
  const existing = loadInFlightByDateKey.get(dateKey);
  if (existing) return existing;

  const run = loadDailyByDateKeyOnce(dateKey);
  loadInFlightByDateKey.set(dateKey, run);
  const clear = () => {
    if (loadInFlightByDateKey.get(dateKey) === run) loadInFlightByDateKey.delete(dateKey);
  };
  return run.then(
    (v) => {
      clear();
      return v;
    },
    (e: unknown) => {
      clear();
      throw e;
    },
  );
}

async function loadDailyByDateKeyOnce(dateKey: string): Promise<DailyLoadResult> {
  // A day's puzzle never changes, so a cached copy is as good as a fresh download — and it keeps
  // the Daily screen from re-downloading every visible day on every visit.
  const cached = await readCachedDaily(dateKey);
  if (cached) return { ok: true, payload: cached, source: 'cache' };

  const bases = dailyBaseUrlCandidates();
  if (bases.length === 0) {
    return { ok: false, reason: 'missing_base_url' };
  }

  let invalidPayload = false;

  for (const base of bases) {
    try {
      const manifest = await fetchDailyManifestForBase(base);
      const entry = manifest.entries.find((e) => e.date_key === dateKey);
      if (!entry) {
        // An installed app can serve yesterday's manifest while the worker refreshes it.
        // Only our own web export guarantees the stable archive path. Never guess a
        // third-party URL or use a path supplied by the caller.
        invalidPayload = true;
        if (
          base !== fallbackWebDailyBaseUrl() ||
          !/^\d{4}-\d{2}-\d{2}$/.test(dateKey) ||
          dateKey < EARLIEST_DAILY_UTC_DATE ||
          dateKey > utcDayKey(Date.now())
        ) {
          continue;
        }
      }

      const payload = await fetchDailyPayload(resolveUrl(base, entry?.url ?? `daily/${dateKey}.json`));
      if (payload.date_key !== dateKey) {
        invalidPayload = true;
        continue;
      }
      await writeCachedDaily(payload);

      // Opportunistic background warm-cache of today + last 30 days so cached dailies keep
      // playing fully offline (offline-first: only ranked submission needs connectivity).
      // Never blocks returning today's requested payload, and runs at most once per UTC day.
      startDailyCacheWarm(base, manifest);

      return { ok: true, payload, source: 'remote' };
    } catch (error) {
      if (error instanceof InvalidDailyData) invalidPayload = true;
      // Try next base (web fallback) before declaring offline.
      continue;
    }
  }

  return { ok: false, reason: invalidPayload ? 'invalid_remote_payload' : 'offline' };
}

// The warm pass downloads the whole 30-day keep set. It used to be spawned by every successful
// load, so opening the Daily screen started a dozen of them at once, each re-downloading the same
// payloads. One at a time, once per UTC day, is enough.
let warmInFlight: Promise<void> | null = null;
let lastWarmedUtcDay: string | null = null;

function utcDayKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function startDailyCacheWarm(base: string, manifest: DailyManifestV1): void {
  const today = utcDayKey(Date.now());
  if (warmInFlight) return;
  if (lastWarmedUtcDay === today) return;

  const keep = getLastNUtcDateKeys(Date.now(), 30);
  const run = warmDailyCacheAndEvict({
    saveService: dailySaveService,
    manifest,
    keepDateKeys: keep,
    fetchPayload: fetchDailyPayload,
    resolveUrl: (u) => resolveUrl(base, u),
  }).then(
    () => {
      // Only mark the day done when it actually completed; a failed warm may retry later.
      lastWarmedUtcDay = today;
    },
    () => {
      // Best-effort background caching; never crash the caller.
    },
  );

  const done: Promise<void> = run.then(() => {
    if (warmInFlight === done) warmInFlight = null;
  });
  warmInFlight = done;
}

export function warmDailyCacheInBackground(): void {
  const bases = dailyBaseUrlCandidates();
  if (bases.length === 0) return;
  const base0 = bases[0];
  if (!base0) return;
  if (warmInFlight) return;
  if (lastWarmedUtcDay === utcDayKey(Date.now())) return;
  void (async () => {
    try {
      const manifest = await fetchDailyManifestForBase(base0);
      startDailyCacheWarm(base0, manifest);
    } catch {
      // Swallow: this is best-effort background caching.
    }
  })();
}



