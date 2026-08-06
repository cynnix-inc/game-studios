import { cloudSyncRowValue, formatRelativeSyncTime } from '../cloudSyncModel';

// Fixed clock so every relative-time expectation is deterministic.
const NOW = 1_754_000_000_000;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('cloudSyncRowValue: every tracked state maps to an honest label', () => {
  test('idle + never synced (fresh guest) reads as not signed in', () => {
    expect(cloudSyncRowValue({ status: 'idle', lastSyncAtMs: null, nowMs: NOW })).toBe('Not signed in');
  });

  test('idle keeps "Not signed in" even when an old sync timestamp survives (signed out after syncing)', () => {
    // services/settings.ts sets status back to 'idle' when a signed-out sync attempt
    // returns not_authenticated, but it never clears lastSyncAtMs. The stale timestamp
    // must not resurface as "Synced".
    expect(cloudSyncRowValue({ status: 'idle', lastSyncAtMs: NOW - 2 * HOUR, nowMs: NOW })).toBe('Not signed in');
  });

  test('syncing shows the in-flight label, with or without a previous sync', () => {
    expect(cloudSyncRowValue({ status: 'syncing', lastSyncAtMs: null, nowMs: NOW })).toBe('Syncing…');
    expect(cloudSyncRowValue({ status: 'syncing', lastSyncAtMs: NOW - 5 * MINUTE, nowMs: NOW })).toBe('Syncing…');
  });

  test('error shows the retry label, whether or not a sync ever succeeded', () => {
    // Never synced, then the first attempt failed:
    expect(cloudSyncRowValue({ status: 'error', lastSyncAtMs: null, nowMs: NOW })).toBe('Offline — will retry');
    // Synced before, latest attempt failed — the old timestamp must not soften the message:
    expect(cloudSyncRowValue({ status: 'error', lastSyncAtMs: NOW - 10 * MINUTE, nowMs: NOW })).toBe('Offline — will retry');
  });

  test('ok + fresh timestamp reads "Synced · just now"', () => {
    expect(cloudSyncRowValue({ status: 'ok', lastSyncAtMs: NOW - 3_000, nowMs: NOW })).toBe('Synced · just now');
  });

  test('ok ages through minutes, hours, and days', () => {
    expect(cloudSyncRowValue({ status: 'ok', lastSyncAtMs: NOW - 5 * MINUTE, nowMs: NOW })).toBe('Synced · 5m ago');
    expect(cloudSyncRowValue({ status: 'ok', lastSyncAtMs: NOW - 3 * HOUR, nowMs: NOW })).toBe('Synced · 3h ago');
    expect(cloudSyncRowValue({ status: 'ok', lastSyncAtMs: NOW - 2 * DAY, nowMs: NOW })).toBe('Synced · 2d ago');
  });

  test('ok with a missing timestamp falls back to plain "Synced" instead of inventing a time', () => {
    expect(cloudSyncRowValue({ status: 'ok', lastSyncAtMs: null, nowMs: NOW })).toBe('Synced');
  });
});

describe('formatRelativeSyncTime: unit boundaries', () => {
  test('under a minute is "just now" (0s and 59s)', () => {
    expect(formatRelativeSyncTime(NOW, NOW)).toBe('just now');
    expect(formatRelativeSyncTime(NOW - 59_000, NOW)).toBe('just now');
  });

  test('minutes from exactly 1m up to 59m', () => {
    expect(formatRelativeSyncTime(NOW - MINUTE, NOW)).toBe('1m ago');
    expect(formatRelativeSyncTime(NOW - (59 * MINUTE + 59_000), NOW)).toBe('59m ago');
  });

  test('hours from exactly 1h up to 23h', () => {
    expect(formatRelativeSyncTime(NOW - HOUR, NOW)).toBe('1h ago');
    expect(formatRelativeSyncTime(NOW - (23 * HOUR + 59 * MINUTE), NOW)).toBe('23h ago');
  });

  test('days from exactly 24h, with no upper cap', () => {
    expect(formatRelativeSyncTime(NOW - DAY, NOW)).toBe('1d ago');
    expect(formatRelativeSyncTime(NOW - 40 * DAY, NOW)).toBe('40d ago');
  });

  test('a timestamp in the future clamps to "just now" (device clock moved, or stale now-snapshot)', () => {
    expect(formatRelativeSyncTime(NOW + 10 * MINUTE, NOW)).toBe('just now');
  });
});
