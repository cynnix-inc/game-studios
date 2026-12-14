/**
 * Check an existing archive without regenerating it:
 *   node --require tsx/cjs scripts/check-puzzle-equivalence.ts [--write]
 * On a clean checkout the normal Daily export does this in memory before
 * publishing any new dates. --write only refreshes the web exclusion list.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  EARLIEST_DAILY_UTC_DATE,
  shiftUtcDateKey,
} from '../apps/sudoku/src/services/dailyCalendarModel';
import {
  assertDailyManifest,
  assertDailyPayload,
  assertFreePlayManifest,
  assertFreePlayPack,
  DIFFICULTIES,
  type Difficulty,
} from '../packages/sudoku-core/src/index';
import { PuzzleEquivalenceIndex } from '../packages/sudoku-core/src/engine/puzzleEquivalence';

const app = path.resolve(__dirname, '../apps/sudoku');
const puzzlesDir = (root: string) => path.join(root, 'public/puzzles');
const readJson = async (file: string): Promise<unknown> =>
  JSON.parse(await fs.readFile(file, 'utf8'));

/** Load both active sets first so historical carryovers cannot hide a live duplicate. */
export async function loadClassicIndex(root = app) {
  const index = new PuzzleEquivalenceIndex();
  const known = new Map<string, string>();
  const refills = path.join(puzzlesDir(root), 'freeplay');
  const manifest = assertFreePlayManifest(await readJson(path.join(refills, 'manifest.json')));
  const active = new Set<string>();

  async function include(
    file: string,
    difficulty: Difficulty,
    version?: string,
    historical = false,
  ) {
    const pack = assertFreePlayPack(await readJson(file));
    if (pack.difficulty !== difficulty || (version && pack.version !== version)) {
      throw new Error(`Unexpected Classic difficulty or version in ${file}`);
    }
    const ids = new Set<string>();
    for (const p of pack.puzzles) {
      const source = `${path.relative(root, file)} (${p.puzzle_id})`;
      const identity = JSON.stringify([difficulty, p.puzzle, p.solution, p.rating]);
      if (known.has(p.puzzle_id)) {
        if (!historical || ids.has(p.puzzle_id) || known.get(p.puzzle_id) !== identity) {
          throw new Error(`Duplicate or changed Classic ID in ${source}`);
        }
      } else {
        index.add(source, p.puzzle);
        known.set(p.puzzle_id, identity);
      }
      ids.add(p.puzzle_id);
    }
  }

  for (const d of DIFFICULTIES) {
    await include(path.join(root, 'src/freeplayPacks/bundled', `${d}.json`), d);
    const entry = manifest.packs[d];
    if (
      !entry ||
      !/^[a-z0-9][a-z0-9_-]*$/i.test(entry.version) ||
      entry.url !== `${entry.version}/${d}.json`
    ) {
      throw new Error(`Expected a local versioned Classic pack for ${d}`);
    }
    await include(path.join(refills, entry.url), d, entry.version);
    active.add(entry.url);
  }
  // Prior packs stay downloadable and may still be in a player's cache.
  for (const version of await fs.readdir(refills, { withFileTypes: true })) {
    if (!version.isDirectory()) continue;
    const names = await fs.readdir(path.join(refills, version.name));
    for (const d of DIFFICULTIES) {
      const url = `${version.name}/${d}.json`;
      if (!active.has(url) && names.includes(`${d}.json`)) {
        await include(path.join(refills, url), d, version.name, true);
      }
    }
  }
  return { index, classic: known.size };
}

export async function writeClassicSignatures(
  index: PuzzleEquivalenceIndex,
  dailyDir: string,
  root = app,
) {
  // A diagnostic --out must never change the real web assets or its siblings.
  if (path.resolve(dailyDir) !== path.join(puzzlesDir(root), 'daily')) return;
  await fs.writeFile(
    path.join(puzzlesDir(root), 'classic-signatures.json'),
    JSON.stringify(index.signatures()),
  );
}

export async function checkExistingPuzzles(root = app, write = false) {
  const { index, classic } = await loadClassicIndex(root);
  const dir = path.join(puzzlesDir(root), 'daily');
  const manifest = assertDailyManifest(await readJson(path.join(dir, 'manifest.json')));
  if (!manifest.entries.length) throw new Error('Empty Daily archive');
  let expected = EARLIEST_DAILY_UTC_DATE;
  for (const entry of manifest.entries) {
    if (entry.date_key !== expected || entry.url !== `daily/${expected}.json`) {
      throw new Error(`Expected a complete Daily archive at ${expected}`);
    }
    const payload = assertDailyPayload(await readJson(path.join(dir, entry.url)));
    if (payload.date_key !== expected) throw new Error(`Unexpected Daily payload for ${expected}`);
    index.add(`Daily ${expected}`, payload.puzzle);
    expected = shiftUtcDateKey(expected, 1);
  }
  if (write) await writeClassicSignatures(index, dir, root);
  return { daily: manifest.entries.length, classic, signatures: index.signatures().length };
}

if (require.main === module) {
  void checkExistingPuzzles(app, process.argv.includes('--write')).then(
    ({ daily, classic, signatures }) => {
      console.log(
        `Checked ${daily} Daily and ${classic} Classic boards. No equivalent puzzles. ${signatures} signatures.`,
      );
    },
  );
}
