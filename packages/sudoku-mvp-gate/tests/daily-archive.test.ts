import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

import { dailyPublicationKeys, parseDailyArgs, refreshDailyLevels } from '../../../scripts/generate-daily-static';

describe('web Daily publication', () => {
  // Exercise the options the export actually passes. A correct generator default
  // alone would not catch a release script reintroducing --daysPast 30.
  const app = JSON.parse(readFileSync(resolve(__dirname, '../../../apps/sudoku/package.json'), 'utf8'));
  const command = (app.scripts['export:web'] as string).split('&&').find((part) => part.includes('generate-daily-static.ts'));
  if (!command) throw new Error('Web export does not generate the Daily archive');
  const args = parseDailyArgs(command.trim().split(/\s+/));

  test.each(['2026-12-12', '2027-12-31', '2028-02-29'])('keeps every day since launch on a clean %s export', (today) => {
    const keys = dailyPublicationKeys(today, args);
    const first = Date.parse('2026-07-06T00:00:00Z');
    const oneDay = 86_400_000;
    expect(keys.length).toBeGreaterThanOrEqual((Date.parse(today) - first) / oneDay + 371);
    expect(keys).toEqual(keys.map((_, i) => new Date(first + i * oneDay).toISOString().slice(0, 10)));
  });

  test('a shortened diagnostic run cannot silently remove published dates', () => {
    const short = parseDailyArgs(['node', 'generate-daily-static.ts', '--daysPast', '30']);
    expect(() => dailyPublicationKeys('2026-12-12', short, ['2026-07-06'])).toThrow('2026-07-06');
  });

  test('refreshing display metadata fails closed on a partial or redirected index', async () => {
    const dir = mkdtempSync(resolve(tmpdir(), 'sudoku-daily-test-'));
    const file = resolve(dir, 'manifest.json');
    try {
      for (const entries of [[], [{ date_key: '2026-07-06', url: '../other.json' }]]) {
        const original = JSON.stringify({ schema_version: 1, entries }, null, 2);
        writeFileSync(file, original);
        await expect(refreshDailyLevels(dir)).rejects.toThrow(/archive/);
        expect(readFileSync(file, 'utf8')).toBe(original);
      }
    } finally {
      unlinkSync(file);
      rmdirSync(dir);
    }
  });
});
