// edge-runtime.d.ts declares ambient globals (Deno) and a URL module declaration;
// an `import` would register neither, so the triple-slash reference is required here.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./types/edge-runtime.d.ts" />
// Behavior tests for the Supabase Edge Function handlers (submit-score, upsert-save).
// The Deno URL import of supabase-js is mapped to tests/helpers/supabaseJsMock.ts via
// jest.config.cjs, and the Deno global is shimmed below, so the handlers run directly in Jest.

import submitScoreHandler from '../../../supabase/functions/submit-score/index';
import upsertSaveHandler from '../../../supabase/functions/upsert-save/index';
import {
  __getGetUserCalls,
  __getQueryCalls,
  __reset,
  __setAuthUser,
  __setDispatcher,
  type MockQueryCall,
  type MockQueryResult,
} from './helpers/supabaseJsMock';

const DAY_MS = 24 * 60 * 60 * 1000;
const todayUtc = () => new Date().toISOString().slice(0, 10);
const yesterdayUtc = () => new Date(Date.now() - DAY_MS).toISOString().slice(0, 10);
const tomorrowUtc = () => new Date(Date.now() + DAY_MS).toISOString().slice(0, 10);

const UUID = '123e4567-e89b-42d3-a456-426614174000';

beforeAll(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: {
      get: (name: string): string | undefined => {
        if (name === 'SUPABASE_URL') return 'http://localhost:54321';
        if (name === 'SUPABASE_SERVICE_ROLE_KEY') return 'service-role-key';
        return undefined;
      },
    },
  };
});

beforeEach(() => {
  __reset();
  __setAuthUser('user-1');
});

function postJson(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-request-id': 'test-request-id',
      authorization: 'Bearer user-jwt',
    },
    body: JSON.stringify(body),
  });
}

function values(call: MockQueryCall): Record<string, unknown> {
  return call.values as Record<string, unknown>;
}

function filterValue(call: MockQueryCall, column: string): unknown {
  return call.filters.find((f) => f.column === column)?.value;
}

// The web game calls these from another address, so the browser asks permission first (OPTIONS)
// and hides any reply that does not grant it.
describe.each([
  ['submit-score', submitScoreHandler],
  ['upsert-save', upsertSaveHandler],
])('%s: browser access and request ids', (name, handler) => {
  const url = `http://localhost/${name}`;

  test('grants the browser permission check without touching sign-in or the database', async () => {
    const res = await handler(new Request(url, { method: 'OPTIONS', headers: { 'x-request-id': 'preflight-id' } }));
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-methods')).toContain('POST');
    // Leave out a header the app sends and the browser blocks the call.
    const allowed = (res.headers.get('access-control-allow-headers') ?? '').split(/\s*,\s*/);
    expect(allowed).toEqual(expect.arrayContaining(['authorization', 'apikey', 'content-type', 'x-request-id']));
    expect(res.headers.get('x-request-id')).toBe('preflight-id');
    expect(__getGetUserCalls()).toHaveLength(0);
    expect(__getQueryCalls()).toHaveLength(0);
  });

  test('a refusal is readable by the browser and carries the request id it was sent', async () => {
    const res = await handler(postJson(url, {}));
    expect(res.status).toBe(400);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(await res.json()).toMatchObject({ ok: false, requestId: 'test-request-id' });
  });

  test('makes up a request id when none was sent', async () => {
    const res = await handler(new Request(url, { method: 'GET' }));
    expect(res.status).toBe(405);
    expect(((await res.json()) as { requestId: string }).requestId).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  });
});

describe('submit-score handler', () => {
  function validBody(overrides?: Record<string, unknown>): Record<string, unknown> {
    return {
      utc_date: todayUtc(),
      raw_time_ms: 300_000,
      mistakes_count: 1,
      hint_breakdown: { reveal_cell_value: 1 },
      client_submission_id: UUID,
      ...overrides,
    };
  }

  function happyDispatcher(opts?: { existingPlayer?: boolean }): (call: MockQueryCall) => MockQueryResult {
    const existingPlayer = opts?.existingPlayer ?? true;
    return (call) => {
      if (call.table === 'players' && call.op === 'select') {
        return existingPlayer ? { data: { id: 'p1', display_name: 'Player-TEST' }, error: null } : { data: null, error: null };
      }
      if (call.table === 'players' && call.op === 'insert') {
        const v = values(call);
        return { data: { id: 'p1', display_name: v.display_name }, error: null };
      }
      if (call.table === 'daily_runs' && call.op === 'insert') {
        const v = values(call);
        return {
          data: {
            utc_date: v.utc_date,
            ranked_submission: v.ranked_submission,
            display_name: v.display_name,
            raw_time_ms: v.raw_time_ms,
            score_ms: v.score_ms,
            mistakes_count: v.mistakes_count,
            hints_used_count: v.hints_used_count,
            client_submission_id: v.client_submission_id,
          },
          error: null,
        };
      }
      return { data: null, error: { message: `unexpected query ${call.table}/${call.op}` } };
    };
  }

  test('performs DB writes on the service-role client, scoped to the authenticated player', async () => {
    __setDispatcher(happyDispatcher());

    const res = await submitScoreHandler(postJson('http://localhost/submit-score', validBody()));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; data: { ranked_submission: boolean; score_ms: number } };
    expect(json.ok).toBe(true);
    expect(json.data.ranked_submission).toBe(true);
    // raw 300000 + 1 mistake * 30000 + 1 reveal_cell_value * 120000
    expect(json.data.score_ms).toBe(450_000);

    // Auth check runs on the client that forwards the caller's JWT...
    expect(__getGetUserCalls()).toEqual([{ clientForwardsAuthHeader: true }]);
    // ...but every DB query runs on the service-role client (no forwarded Authorization header).
    const calls = __getQueryCalls();
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) expect(call.clientForwardsAuthHeader).toBe(false);

    // Ownership is enforced in code (service role bypasses RLS).
    const playerSelect = calls.find((c) => c.table === 'players' && c.op === 'select');
    expect(playerSelect).toBeDefined();
    expect(filterValue(playerSelect as MockQueryCall, 'user_id')).toBe('user-1');
    const runInsert = calls.find((c) => c.table === 'daily_runs' && c.op === 'insert');
    expect(runInsert).toBeDefined();
    expect(values(runInsert as MockQueryCall).player_id).toBe('p1');
  });

  test('creates the missing player row for the authenticated user via service role', async () => {
    __setDispatcher(happyDispatcher({ existingPlayer: false }));

    const res = await submitScoreHandler(postJson('http://localhost/submit-score', validBody()));
    expect(res.status).toBe(200);

    const playerInsert = __getQueryCalls().find((c) => c.table === 'players' && c.op === 'insert');
    expect(playerInsert).toBeDefined();
    expect(values(playerInsert as MockQueryCall).user_id).toBe('user-1');
    expect((playerInsert as MockQueryCall).clientForwardsAuthHeader).toBe(false);
  });

  test('rejects utc_date that is not the current UTC date (past and future)', async () => {
    for (const utcDate of ['2020-01-01', tomorrowUtc()]) {
      __reset();
      __setAuthUser('user-1');
      const res = await submitScoreHandler(postJson('http://localhost/submit-score', validBody({ utc_date: utcDate })));
      expect(res.status).toBe(400);
      const json = (await res.json()) as { ok: boolean; error: { code: string } };
      expect(json.ok).toBe(false);
      expect(json.error.code).toBe('VALIDATION_ERROR');
      // Rejected before any auth or DB access.
      expect(__getQueryCalls()).toHaveLength(0);
      expect(__getGetUserCalls()).toHaveLength(0);
    }
  });

  test('accepts yesterday (UTC) to tolerate the midnight boundary and offline flushes', async () => {
    __setDispatcher(happyDispatcher());

    const res = await submitScoreHandler(postJson('http://localhost/submit-score', validBody({ utc_date: yesterdayUtc() })));
    expect(res.status).toBe(200);
  });

  test('keeps the existing raw_time_ms sanity bounds (negative rejected)', async () => {
    const res = await submitScoreHandler(postJson('http://localhost/submit-score', validBody({ raw_time_ms: -1 })));
    expect(res.status).toBe(400);
  });

  test('idempotency lookup is scoped by player_id and a foreign client_submission_id yields 409', async () => {
    __setDispatcher((call) => {
      if (call.table === 'players' && call.op === 'select') {
        return { data: { id: 'p1', display_name: 'Player-TEST' }, error: null };
      }
      if (call.table === 'daily_runs' && call.op === 'insert') {
        // Unique violation on client_submission_id (id already used by ANOTHER player).
        return { data: null, error: { code: '23505', message: 'duplicate key value' } };
      }
      if (call.table === 'daily_runs' && call.op === 'select') {
        // Scoped lookup finds nothing for this player.
        return { data: null, error: null };
      }
      return { data: null, error: { message: `unexpected query ${call.table}/${call.op}` } };
    });

    const res = await submitScoreHandler(postJson('http://localhost/submit-score', validBody()));
    expect(res.status).toBe(409);
    const json = (await res.json()) as { ok: boolean; error: { code: string } };
    expect(json.error.code).toBe('CONFLICT');

    const lookups = __getQueryCalls().filter((c) => c.table === 'daily_runs' && c.op === 'select');
    expect(lookups.length).toBeGreaterThan(0);
    for (const lookup of lookups) {
      expect(filterValue(lookup, 'client_submission_id')).toBe(UUID);
      expect(filterValue(lookup, 'player_id')).toBe('p1');
    }
  });

  test('returns the previously inserted own row on idempotent resubmission', async () => {
    const ownRow = {
      utc_date: todayUtc(),
      ranked_submission: true,
      display_name: 'Player-TEST',
      raw_time_ms: 300_000,
      score_ms: 450_000,
      mistakes_count: 1,
      hints_used_count: 1,
      client_submission_id: UUID,
    };
    __setDispatcher((call) => {
      if (call.table === 'players' && call.op === 'select') {
        return { data: { id: 'p1', display_name: 'Player-TEST' }, error: null };
      }
      if (call.table === 'daily_runs' && call.op === 'insert') {
        return { data: null, error: { code: '23505', message: 'duplicate key value' } };
      }
      if (call.table === 'daily_runs' && call.op === 'select') {
        return { data: ownRow, error: null };
      }
      return { data: null, error: { message: `unexpected query ${call.table}/${call.op}` } };
    });

    const res = await submitScoreHandler(postJson('http://localhost/submit-score', validBody()));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; data: { ranked_submission: boolean } };
    expect(json.ok).toBe(true);
    expect(json.data.ranked_submission).toBe(true);

    // Ranked insert conflicted and the scoped lookup answered; no replay insert was attempted.
    const inserts = __getQueryCalls().filter((c) => c.table === 'daily_runs' && c.op === 'insert');
    expect(inserts).toHaveLength(1);
  });
});

describe('upsert-save handler', () => {
  const settingsDoc = {
    schemaVersion: 1,
    kind: 'sudoku_settings',
    updatedAtMs: 10,
    updatedByDeviceId: 'dev-1',
    extra: {},
  };

  const freeMainSave = {
    v: 1,
    mode: 'free',
    runId: 'run-1',
    deviceId: 'dev-1',
    revision: 3,
    moves: [{ schemaVersion: 1, device_id: 'dev-1', rev: 1, ts: 1000, kind: 'set', cell: 0, value: 5 }],
    undoStack: [],
    redoStack: [],
    serializedPuzzle: '5'.repeat(81),
    serializedSolution: '1'.repeat(81),
    givensMask: new Array(81).fill(false),
    mistakes: 1,
    hintsUsedCount: 2,
    hintBreakdown: { reveal_cell_value: 2 },
    runTimer: { startedAtMs: 1000, totalPausedMs: 0, pausedAtMs: 2000 },
    runStatus: 'paused',
    difficulty: 'skilled',
    clientUpdatedAtMs: 5000,
  };

  const dailyMainSave = {
    v: 1,
    mode: 'daily',
    dailyDateKey: '2026-08-04',
    serializedPuzzle: '5'.repeat(81),
    givensMask: new Array(81).fill(true),
    mistakes: 0,
    hintsUsedCount: 0,
    hintBreakdown: {},
    runTimer: { startedAtMs: 1000, totalPausedMs: 500, pausedAtMs: null },
    runStatus: 'running',
    clientUpdatedAtMs: 6000,
  };

  const pendingSubmissionsDoc = {
    byUtcDate: {
      '2026-08-03': {
        utc_date: '2026-08-03',
        raw_time_ms: 300_000,
        mistakes_count: 0,
        hint_breakdown: {},
        client_submission_id: UUID,
        createdAtMs: 123,
      },
    },
    clientUpdatedAtMs: 5000,
  };

  const statsV3Doc = {
    schemaVersion: 3,
    kind: 'sudoku_stats',
    updatedAtMs: 100,
    updatedByDeviceId: 'dev-1',
    devices: {
      'dev-1': { updatedAtMs: 100, buckets: {}, daily: { rankedCount: 1, replayCount: 0 } },
    },
  };

  function upsertDispatcher(opts?: { existingData?: unknown }): (call: MockQueryCall) => MockQueryResult {
    return (call) => {
      if (call.table === 'players' && call.op === 'select') {
        return { data: { id: 'p1' }, error: null };
      }
      if (call.table === 'saves' && call.op === 'select') {
        return { data: opts?.existingData === undefined ? null : { data: opts.existingData }, error: null };
      }
      if (call.table === 'saves' && call.op === 'upsert') {
        const v = values(call);
        return {
          data: { player_id: v.player_id, game_key: v.game_key, slot: v.slot, updated_at: v.updated_at, data: v.data },
          error: null,
        };
      }
      return { data: null, error: { message: `unexpected query ${call.table}/${call.op}` } };
    };
  }

  function saveBody(slot: string, data: unknown): Record<string, unknown> {
    return { game_key: 'sudoku', slot, data };
  }

  function upsertedData(): unknown {
    const upsert = __getQueryCalls().find((c) => c.table === 'saves' && c.op === 'upsert');
    expect(upsert).toBeDefined();
    return values(upsert as MockQueryCall).data;
  }

  test('runs all DB access on the service-role client, scoped to the player', async () => {
    __setDispatcher(upsertDispatcher());

    const res = await upsertSaveHandler(postJson('http://localhost/upsert-save', saveBody('settings', settingsDoc)));
    expect(res.status).toBe(200);

    expect(__getGetUserCalls()).toEqual([{ clientForwardsAuthHeader: true }]);
    const calls = __getQueryCalls();
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) expect(call.clientForwardsAuthHeader).toBe(false);

    const playerSelect = calls.find((c) => c.table === 'players' && c.op === 'select');
    expect(filterValue(playerSelect as MockQueryCall, 'user_id')).toBe('user-1');
    const saveSelect = calls.find((c) => c.table === 'saves' && c.op === 'select');
    expect(filterValue(saveSelect as MockQueryCall, 'player_id')).toBe('p1');
    const upsert = calls.find((c) => c.table === 'saves' && c.op === 'upsert');
    expect(values(upsert as MockQueryCall).player_id).toBe('p1');
  });

  test.each([
    ['main in-progress save (free)', 'main', freeMainSave],
    ['main in-progress save (daily)', 'main', dailyMainSave],
    ['pending daily submissions queue', 'pending_daily_submissions', pendingSubmissionsDoc],
    ['stats schemaVersion 3', 'stats', statsV3Doc],
    ['settings v1', 'settings', settingsDoc],
  ])('accepts the %s payload the app pushes', async (_name, slot, data) => {
    __setDispatcher(upsertDispatcher());

    const res = await upsertSaveHandler(postJson('http://localhost/upsert-save', saveBody(slot, data)));
    expect(res.status).toBe(200);
    expect(upsertedData()).toEqual(data);
  });

  test('still rejects unsupported shapes (including the stale server-only stats v1 shape)', async () => {
    __setDispatcher(upsertDispatcher());
    const staleStatsV1 = {
      schemaVersion: 1,
      kind: 'sudoku_stats',
      updatedAtMs: 10,
      updatedByDeviceId: 'dev-1',
      daily: { completedCount: 0, rankedCount: 0, replayCount: 0 },
      free: { completedCount: 0 },
    };

    for (const data of [{ foo: 1 }, staleStatsV1]) {
      __reset();
      __setAuthUser('user-1');
      __setDispatcher(upsertDispatcher());
      const res = await upsertSaveHandler(postJson('http://localhost/upsert-save', saveBody('stats', data)));
      expect(res.status).toBe(400);
      const json = (await res.json()) as { ok: boolean; error: { code: string; message: string } };
      expect(json.error.code).toBe('VALIDATION_ERROR');
      expect(json.error.message).toBe('Unsupported save data shape');
    }
  });

  test('merges the main save by clientUpdatedAtMs (last write wins)', async () => {
    const newerExisting = { ...freeMainSave, clientUpdatedAtMs: 9000, mistakes: 4 };

    // Existing cloud doc is newer: it stays canonical.
    __setDispatcher(upsertDispatcher({ existingData: newerExisting }));
    let res = await upsertSaveHandler(postJson('http://localhost/upsert-save', saveBody('main', freeMainSave)));
    expect(res.status).toBe(200);
    expect(upsertedData()).toEqual(newerExisting);

    // Incoming doc is newer: it replaces the cloud doc.
    __reset();
    __setAuthUser('user-1');
    const olderExisting = { ...freeMainSave, clientUpdatedAtMs: 1000 };
    __setDispatcher(upsertDispatcher({ existingData: olderExisting }));
    res = await upsertSaveHandler(postJson('http://localhost/upsert-save', saveBody('main', freeMainSave)));
    expect(res.status).toBe(200);
    expect(upsertedData()).toEqual(freeMainSave);
  });

  test('merges stats per device (device map union, newest per device)', async () => {
    const existing = {
      ...statsV3Doc,
      updatedAtMs: 200,
      devices: {
        'dev-a': { updatedAtMs: 10, buckets: {}, daily: { rankedCount: 5, replayCount: 0 } },
        'dev-b': { updatedAtMs: 20, buckets: {}, daily: { rankedCount: 2, replayCount: 1 } },
      },
    };
    const incoming = {
      ...statsV3Doc,
      updatedAtMs: 300,
      devices: {
        // Stale copy of dev-a: must NOT clobber the newer existing entry.
        'dev-a': { updatedAtMs: 5, buckets: {}, daily: { rankedCount: 99, replayCount: 99 } },
        'dev-c': { updatedAtMs: 30, buckets: {}, daily: { rankedCount: 1, replayCount: 0 } },
      },
    };

    __setDispatcher(upsertDispatcher({ existingData: existing }));
    const res = await upsertSaveHandler(postJson('http://localhost/upsert-save', saveBody('stats', incoming)));
    expect(res.status).toBe(200);

    const canonical = upsertedData() as {
      updatedAtMs: number;
      devices: Record<string, { updatedAtMs: number; daily: { rankedCount: number } }>;
    };
    expect(canonical.updatedAtMs).toBe(300);
    expect(Object.keys(canonical.devices).sort()).toEqual(['dev-a', 'dev-b', 'dev-c']);
    expect(canonical.devices['dev-a']?.daily.rankedCount).toBe(5);
    expect(canonical.devices['dev-b']?.daily.rankedCount).toBe(2);
    expect(canonical.devices['dev-c']?.daily.rankedCount).toBe(1);
  });
});
