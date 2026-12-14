import { expect, test } from '@playwright/test';

import {
  assertKillerPuzzleContract,
  givensForKillerDifficulty,
  rate,
  type KillerCage,
} from '@cynnix-studios/sudoku-core';

import killerNovice from '../src/killerPacks/bundled/novice.json';

type Candidate = { puzzle: number[]; solution: number[]; cages?: KillerCage[]; group: string };

test('the installed app can generate its first new puzzles offline', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);

  await context.setOffline(true);
  try {
    const replies = await page.evaluate(async () => {
      const worker = new Worker('/puzzle-worker.js');
      function ask(variant: string, difficulty: string, seed: string) {
        return new Promise<Candidate | null>((resolve, reject) => {
          worker.onmessage = (event) => resolve(event.data);
          worker.onerror = (event) => reject(new Error(event.message || 'Worker failed to load'));
          worker.postMessage({ variant, difficulty, seed });
        });
      }
      try {
        return {
          invalid: await ask('classic', 'invalid', 'test'),
          als: await ask('classic', 'ultimate', 'worker-probe-1'),
          chain: await ask('classic', 'ultimate', 'worker-probe-3'),
          killer: await ask('killer', 'novice', 'worker-probe-0'),
        };
      } finally {
        worker.terminate();
      }
    });
    expect(replies.invalid).toBeNull();
    expect(replies.als?.group).toBe('ALS_XZ');
    expect(replies.chain?.group).toBe('AIC');
    for (const p of [replies.als!, replies.chain!]) {
      const rating = rate(p.puzzle);
      expect(rating.ok).toBe(true);
      expect(rating.tier).toBe('ultimate');
      expect(rating.grid).toEqual(p.solution);
      expect(rating.techniquesUsed.includes('AIC')).toBe(p.group === 'AIC');
    }
    const killer = replies.killer!;
    expect(killer.group).toBe('killer');
    expect(killer.puzzle.filter(Boolean)).toHaveLength(givensForKillerDifficulty('novice'));
    assertKillerPuzzleContract(killer.solution, killer.cages!, killer.puzzle);
  } finally {
    await context.setOffline(false);
  }
});

test('the first offline restart reads play history and refills a low Killer supply automatically', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const slot = 'freeplay:killer:started:v1';
  const queue = 'cynnix.save.sudoku.reserve:v1:killer:novice';
  const used = killerNovice.puzzles.slice(0, -14).map((p) => p.puzzle_id);
  await page.evaluate(
    ({ slot, used }) => {
      localStorage.setItem(
        'lastFreePlaySetup',
        JSON.stringify({ variantId: 'killer', difficulty: 'novice' }),
      );
      localStorage.setItem(
        'cynnix.save.sudoku.' + slot,
        JSON.stringify({
          gameKey: 'sudoku',
          slot,
          updatedAtMs: Date.now(),
          data: {
            schemaVersion: 1,
            kind: 'sudoku_freeplay_started',
            byDifficulty: { novice: used },
          },
        }),
      );
    },
    { slot, used },
  );
  expect(await page.evaluate((key) => localStorage.getItem(key), queue)).toBeNull();

  await context.setOffline(true);
  try {
    const response = await page.reload();
    expect(response?.fromServiceWorker()).toBe(true);
    await page.waitForFunction(
      (key) => JSON.parse(localStorage.getItem(key) ?? 'null')?.data.ready.length > 0,
      queue,
    );
    const first: Candidate = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).data.ready[0],
      queue,
    );
    expect(first.group).toBe('killer');
    expect(first.puzzle.filter(Boolean)).toHaveLength(givensForKillerDifficulty('novice'));
    assertKillerPuzzleContract(first.solution, first.cages!, first.puzzle);
  } finally {
    await context.setOffline(false);
  }
});
