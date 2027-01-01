import { expect, test } from '@playwright/test';
import { prepareForVisualSnapshot } from './visual/visualHarness';

test.describe('Progress', () => {
  test.beforeEach(async ({ page }) => {
    await prepareForVisualSnapshot(page, 'mobile', { ultimateState: { screen: 'stats' } });
    await page.setViewportSize({ width: 320, height: 568 });
  });

  test('a new player can see how to earn their first achievement', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Progress', exact: true })).toBeVisible();
    await expect(page.getByText('Finish a new timed puzzle to set a record on this device.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'By difficulty' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Practice techniques' })).toBeInViewport();
    await page.getByRole('button', { name: 'Achievements' }).click();
    await expect(page.getByText('Finish any puzzle.')).toBeVisible();
    await expect(page.getByText('0 of 45 badges')).toBeVisible();
    await page.getByRole('button', { name: 'Lifetime Honours', exact: true }).click();
    await expect(page.getByText('Five Thousand Club')).toBeVisible();
    await page.getByRole('tab', { name: 'Earned', exact: true }).click();
    await expect(page.getByText('Finish any puzzle to earn First Victory.')).toBeVisible();
  });

  test('Journey offers immediate tests and coached retries, with the same chapter reward', async ({ page }) => {
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const answer = async () => {
      const question = await page.getByText(/^These two cells total/).innerText();
      const digits = question.match(/\d+/g)!.map(Number);
      return digits[0]! - digits[1]!;
    };
    await page.goto('/');
    await button('Journey').click();
    await button('Cage Solver').click();
    await expect(button('Take chapter test')).toBeVisible();
    await button('Start lesson').click();
    await button('Show a hint').click();
    await expect(page.getByText('Subtract the given digit from the cage total.')).toBeVisible();
    const initial = await answer();
    await button(String(initial)).click();
    await button('Start independent check').click();
    const check = await answer();
    expect(check).not.toBe(initial);
    const wrong = (await page.getByRole('button', { name: /^[1-9]$/ }).allInnerTexts()).find(v => Number(v) !== check)!;
    await button(wrong).click();
    await button('Try again').click();
    const retry = await answer();
    expect(retry).not.toBe(check);
    await page.keyboard.press(String(retry));
    await expect(page.getByText('Chapter complete')).toBeVisible();
    await button('Back to Journey').click();
    await expect(page.getByText('1 of 6 chapters complete')).toBeVisible();
    await page.reload();
    await button('Journey').click();
    await expect(page.getByText('1 of 6 chapters complete')).toBeVisible();
    await button('Beyond the Box').click();
    await button('Take chapter test').click();
    for (const group of ['diagonal', 'window']) {
      const label = await page.getByLabel(new RegExp('^Highlighted ' + group)).getAttribute('aria-label');
      const digits = label!.match(/\d/g)!.map(Number);
      expect(digits).toHaveLength(8);
      const missing = 45 - digits.reduce((sum, digit) => sum + digit, 0);
      await button(String(missing)).click();
      if (group === 'diagonal') await button('Next question').click();
    }
    await button('Back to Journey').click();
    await expect(page.getByText('2 of 6 chapters complete')).toBeVisible();
    await button('Back to Progress').click();
    await button('Achievements').click();
    await expect(page.getByText('2 of 45 badges')).toBeVisible();
    await expect(page.getByText(/^0 qualifying solves/)).toBeVisible();
  });

  test('Weekly shows a single medal for the week and keeps the goal list readable on a small phone', async ({ page }) => {
    await page.addInitScript(() => {
      const slot = 'progress_v2';
      const solves = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [
        'free:board' + i, {
          at: Date.UTC(2026, 6, 27 + i), variant: ['classic', 'killer', 'windoku'][i % 3],
          level: ['novice', 'skilled', 'expert'][i % 3], unaided: true, flawless: true,
        },
      ]));
      localStorage.setItem('cynnix.save.sudoku.' + slot, JSON.stringify({ gameKey: 'sudoku', slot, updatedAtMs: 1, data: { v: 2, solves } }));
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Weekly Challenges' }).click();
    await expect(page.getByText('Gold this week')).toBeVisible();
    await expect(page.getByText('1 week won')).toBeVisible();
    await expect(page.getByText('Gold', { exact: true })).toHaveCount(1);
    await expect(page.getByText(/Resets .*local time/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Progress', exact: true })).toBeVisible();
  });

  test('practice gives a second try, teaches three techniques and leaves records untouched', async ({ page }) => {
    await page.goto('/');
    const practice = page.getByRole('button', { name: 'Practice techniques' });
    const lesson = page.getByRole('dialog');
    const button = (name: string) => lesson.getByRole('button', { name, exact: true });
    const records = () => page.evaluate(() => [
      localStorage.getItem('cynnix.save.sudoku.stats'),
      localStorage.getItem('cynnix.save.sudoku.personal_bests_v1:local'),
      localStorage.getItem('cynnix.save.sudoku.daily:completion_index_v1'),
      localStorage.getItem('cynnix.save.sudoku.main'),
    ]);
    await expect(practice).toBeVisible();
    const before = await records();
    await practice.click();
    await expect(lesson.getByText('Step 1 of 3', { exact: true })).toBeVisible();
    await button('Back to Progress').click();
    await expect(lesson).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Progress', exact: true })).toBeVisible();

    await practice.click();
    await expect(page.getByText('Find the missing digit')).toBeVisible();
    await button('Answer 3').click();
    await expect(page.getByText('3 is already in the box. Try another digit.')).toBeVisible();
    await button('Answer 5').click();
    await button('Next lesson').click();
    await expect(page.getByText('Read the circles')).toBeVisible();
    await button('Answer 4').click();
    await button('Next lesson').click();
    await expect(page.getByText('Finish a cage')).toBeVisible();
    await button('Answer 7').click();
    await button('Done').click();
    await expect(lesson).toHaveCount(0);
    await expect(practice).toBeVisible();
    expect(await records()).toEqual(before);
  });

  test('mode and Zen filters keep records separate from totals and unfinished boards', async ({ page }) => {
    await page.addInitScript(() => {
      const save = (slot: string, data: object) => {
        localStorage.setItem('cynnix.save.sudoku.' + slot, JSON.stringify({ gameKey: 'sudoku', slot, updatedAtMs: 1, data }));
      };
      const bucket = (solves: number, totalTimeMs: number, startedCount = solves) => {
        const run = {
          totalTimeMs: 0, totalSetCount: 0, totalClearCount: 0, totalNoteAddCount: 0, totalNoteRemoveCount: 0,
          totalMistakesCount: 0, totalHintsUsedCount: 0, hintBreakdown: {},
        };
        return { startedCount, completedCount: solves, abandonedCount: 0, completed: { ...run, totalTimeMs }, abandoned: run };
      };
      save('stats', {
        kind: 'sudoku_stats', schemaVersion: 3, updatedAtMs: 1, updatedByDeviceId: 'test',
        devices: {
          test: {
            updatedAtMs: 1, daily: { rankedCount: 0, replayCount: 0 },
            buckets: {
              'free::classic::none::novice::0': bucket(2, 240_000),
              'free::killer::none::expert::0': bucket(1, 540_000),
              'free::classic::none::skilled::1': bucket(1, 300_000),
              'daily::classic::none::expert::0': bucket(1, 420_000, 2),
            },
          },
        },
      });
      save('personal_bests_v1:local', {
        records: [
          { mode: 'daily', variantId: 'classic', difficulty: 'expert', rawTimeMs: 420_000, completedAtMs: 3000 },
          { mode: 'free', variantId: 'classic', difficulty: 'novice', rawTimeMs: 80_000, completedAtMs: 2000 },
          { mode: 'free', variantId: 'killer', difficulty: 'expert', rawTimeMs: 540_000, completedAtMs: 1000 },
        ],
      });
      save('main', { v: 1, mode: 'daily', dailyDateKey: '2026-07-31', runStatus: 'paused' });
    });

    await page.goto('/');
    await expect(page.getByText('Average solve 05:00', { exact: false })).toBeVisible();
    await expect(page.getByText('Classic · Novice')).toBeVisible();
    await expect(page.getByText('01:20', { exact: true })).toBeVisible();
    await expect(page.getByText('Killer · Expert')).toHaveCount(0);
    await page.getByRole('button', { name: 'Show all 3 records' }).click();
    await expect(page.getByText('Killer · Expert')).toBeVisible();

    const zen = page.getByRole('switch', { name: 'Include Zen runs' });
    await page.getByRole('tab', { name: 'Free Play', exact: true }).click();
    await expect(page.getByText('Daily · Expert')).toHaveCount(0);
    await expect(zen).not.toBeChecked();
    await zen.press('Space');
    await expect(zen).toBeChecked();
    await expect(page.getByText('Average solve 04:30', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'By difficulty' }).click();
    await expect(page.getByText('Skilled', { exact: true })).toBeVisible();
    await expect(page.getByText('Classic · Skilled')).toHaveCount(0);

    await page.getByRole('tab', { name: 'Daily', exact: true }).click();
    await expect(zen).toHaveCount(0);
    await expect(page.getByText('Daily · Expert')).toBeVisible();
    await expect(page.getByText('Classic · Novice')).toHaveCount(0);
    await expect(page.getByText('1 of 2 solved')).toBeVisible();
    await page.getByRole('button', { name: 'Play details' }).click();
    await expect(page.getByText('50%', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Saved on this device, 1')).toBeVisible();
    await expect(page.getByLabel('Ended unsolved, 0')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
});
