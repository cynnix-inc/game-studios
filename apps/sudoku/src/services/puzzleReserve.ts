import { createSaveService, fetchWithTimeout } from '@cynnix-studios/game-foundation';
import {
  assertFreePlayPack,
  assertKillerPack,
  DIFFICULTIES,
  givensForKillerDifficulty,
  isKillerSolved,
  puzzleSignature,
  validateCages,
  type Difficulty,
  type FreePlayPackPuzzleV1,
  type KillerCage,
} from '@cynnix-studios/sudoku-core';
import { accountSlot, activeAccountId } from './accountScope';
import { puzzleFingerprint } from './achievementsModel';
import { hasSolvedFreePlay } from './progression';

type Variant = 'classic' | 'killer';
type Board = FreePlayPackPuzzleV1 & { cages?: KillerCage[] };
type Generated = Board & { group: string };
type Stock = { ready: Generated[]; recent: string[] };
type Demand = { variant: Variant; difficulty: Difficulty; slot: string; fixed: number };
const LOW = 15;
const TARGET = 40;
const INDEX = 'freeplay:published-signatures:v1';
const slotFor = (variant: Variant, d: Difficulty) => accountSlot('reserve:v1:' + variant + ':' + d);

const fingerprints = new WeakMap<Board, string>();
function fingerprint(variant: Variant, board: Board) {
  let id = fingerprints.get(board);
  if (!id) {
    id = puzzleFingerprint({
      variantId: variant,
      puzzle: board.puzzle,
      givensMask: board.puzzle.map(Boolean),
      killerCages: board.cages,
    });
    fingerprints.set(board, id);
  }
  return id;
}

// A different device can have solved a board that has never been dealt here.
// Keep those wins out of the fresh supply without turning a skipped board into a win.
export function includeSyncedWins(variant: Variant, puzzles: Board[], ranks: Map<string, number>) {
  const owner = activeAccountId();
  for (const p of puzzles) {
    if (!ranks.has(p.puzzle_id) && hasSolvedFreePlay(owner, fingerprint(variant, p))) {
      // Earlier than every local deal, behind genuinely unseen boards.
      ranks.set(p.puzzle_id, -1);
    }
  }
}

function keyFor(variant: Variant, board: Board) {
  // The blank Ultimate Killer grid means nothing without its cage sums.
  return variant === 'classic' ? puzzleSignature(board.puzzle) : fingerprint(variant, board);
}

// The worker proves uniqueness and difficulty. Validate the transport and
// stored board shape without repeating an expensive cage search on the UI.
function parseBoard(raw: unknown, variant: Variant, difficulty: Difficulty): Generated | null {
  try {
    if (!raw || typeof raw !== 'object' || !('group' in raw) || typeof raw.group !== 'string')
      return null;
    const pack = {
      schema_version: 1,
      variant,
      difficulty,
      version: 'reserve',
      puzzles: [{ puzzle_id: 'new', ...raw }],
    };
    const p = (variant === 'killer' ? assertKillerPack(pack) : assertFreePlayPack(pack))
      .puzzles[0]!;
    if (p.puzzle.some((v, i) => v && v !== p.solution[i])) return null;
    if (
      'cages' in p &&
      (!validateCages(p.cages).ok ||
        !isKillerSolved(p.solution, p.cages) ||
        p.puzzle.filter(Boolean).length !== givensForKillerDifficulty(difficulty))
    )
      return null;
    const id = 'reserve:' + keyFor(variant, p);
    if ('puzzle_id' in raw && raw.puzzle_id !== id) return null;
    return { ...p, puzzle_id: id, group: raw.group };
  } catch {
    return null;
  }
}

type Options = {
  saveService?: ReturnType<typeof createSaveService>;
  makeWorker?: () => Worker;
  delayMs?: number;
};

export function createPuzzleReserve(options: Options = {}) {
  const local = (options.saveService ?? createSaveService()).local;
  const stocks = new Map<string, Stock>();
  const blocked = new Set<string>();
  const workerFactory = options.makeWorker ?? (() => new Worker('/puzzle-worker.js'));
  let active: Demand | undefined;
  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let fetchingIndex = false;
  let retryMs = 5_000;
  let indexRetry: ReturnType<typeof setTimeout> | undefined;
  let misses = 0;
  let writing = Promise.resolve();

  function persist(slot: string, stock: Stock) {
    const data = { ready: stock.ready.slice(), recent: stock.recent.slice() };
    writing = writing
      .then(async () => {
        await local.write({ gameKey: 'sudoku', slot, data });
      })
      .catch(() => undefined);
  }

  function rememberSignatures(input: unknown) {
    if (
      !Array.isArray(input) ||
      !input.length ||
      !input.every((x) => typeof x === 'string' && /^[a-f0-9]{16}$/.test(x))
    )
      return false;
    for (const signature of input) blocked.add(signature);
    return true;
  }

  async function loadIndex() {
    const response = await fetchWithTimeout('/puzzles/classic-signatures.json', undefined, {
      timeoutMs: 10000,
      maxAttempts: 1,
      idempotent: true,
    });
    if (!response.ok || !rememberSignatures(await response.json())) return;
    retryMs = 5_000;
    schedule();
    await local.write({ gameKey: 'sudoku', slot: INDEX, data: [...blocked] });
  }

  function refreshIndex() {
    if (typeof window === 'undefined' || fetchingIndex) return;
    clearTimeout(indexRetry);
    indexRetry = undefined;
    fetchingIndex = true;
    void loadIndex()
      .catch(() => undefined)
      .finally(() => {
        fetchingIndex = false;
        if (
          blocked.size ||
          active?.variant !== 'classic' ||
          (typeof document !== 'undefined' && document.hidden)
        )
          return;
        // Only retry while there is a waiting player. Going online bypasses this delay.
        indexRetry = setTimeout(refreshIndex, retryMs);
        retryMs = Math.min(300_000, retryMs * 2);
      });
  }

  function pause() {
    clearTimeout(indexRetry);
    indexRetry = undefined;
    clearTimeout(timer);
    timer = undefined;
    worker?.terminate();
    worker = undefined;
  }

  function stop() {
    pause();
    active = undefined;
    misses = 0;
  }

  function schedule() {
    const job = active;
    if (!job || timer !== undefined || (typeof document !== 'undefined' && document.hidden)) return;
    const stock = stocks.get(job.slot);
    if (
      !stock ||
      job.slot !== slotFor(job.variant, job.difficulty) ||
      stock.ready.length + job.fixed >= TARGET ||
      misses >= 24
    )
      return stop();
    if (job.variant === 'classic' && blocked.size === 0) {
      if (indexRetry === undefined) refreshIndex();
      return;
    }
    timer = setTimeout(() => {
      try {
        const thread = (worker ??= workerFactory());
        thread.onerror = thread.onmessageerror = () => {
          if (thread === worker) stop();
        };
        thread.onmessage = ({ data }) => {
          if (worker !== thread || active !== job) return;
          if (job.slot !== slotFor(job.variant, job.difficulty)) return stop();
          clearTimeout(timer);
          timer = undefined;
          const board = parseBoard(data, job.variant, job.difficulty);
          if (board && !excluded(job, stock, board)) {
            stock.ready.push(board);
            persist(job.slot, stock);
            misses = 0;
          } else {
            misses++;
          }
          schedule();
        };
        timer = setTimeout(stop, 60_000);
        const seed =
          'reserve:' + Date.now().toString(36) + ':' + Math.random().toString(36).slice(2);
        thread.postMessage({ variant: job.variant, difficulty: job.difficulty, seed });
      } catch {
        stop();
      }
    }, options.delayMs ?? 400);
  }

  function excluded(job: Demand, stock: Stock, board: Generated) {
    const signature = keyFor(job.variant, board);
    if (job.variant === 'classic' && blocked.has(signature)) return true;
    if (hasSolvedFreePlay(activeAccountId(), fingerprint(job.variant, board))) return true;
    if (
      stock.ready.some((p) => p.puzzle_id === board.puzzle_id) ||
      stock.recent.includes(signature)
    )
      return true;
    // Prefer another technique after two alike. Bound retries for rare patterns.
    return (
      job.variant === 'classic' &&
      job.difficulty !== 'novice' &&
      misses < 5 &&
      stock.ready.at(-1)?.group === board.group &&
      stock.ready.at(-2)?.group === board.group
    );
  }

  return {
    stop,
    visibilityChanged() {
      if (document.hidden) pause();
      else schedule();
    },
    refreshIndex,
    async init() {
      stop();
      const read = async (variant: Variant, difficulty: Difficulty) => {
        const slot = slotFor(variant, difficulty);
        if (stocks.has(slot)) return;
        const saved = await local.read<Stock>('sudoku', slot).catch(() => null);
        if (stocks.has(slot)) return;
        const recent = saved?.data?.recent;
        const ready = saved?.data?.ready;
        const stock: Stock = {
          ready: [],
          recent: Array.isArray(recent)
            ? recent.filter((x) => typeof x === 'string').slice(-500)
            : [],
        };
        if (Array.isArray(ready)) {
          for (const raw of ready.slice(0, TARGET)) {
            const p = parseBoard(raw, variant, difficulty);
            if (p && !stock.ready.some((other) => other.puzzle_id === p.puzzle_id))
              stock.ready.push(p);
          }
        }
        stocks.set(slot, stock);
      };
      await Promise.all(DIFFICULTIES.flatMap((d) => [read('classic', d), read('killer', d)]));
      if (!blocked.size)
        rememberSignatures((await local.read<string[]>('sudoku', INDEX).catch(() => null))?.data);
      schedule();
    },
    updated(variant: Variant, difficulty: Difficulty, fixed: number) {
      if (active?.slot === slotFor(variant, difficulty)) this.maintain(variant, difficulty, fixed);
    },
    maintain(variant: Variant, difficulty: Difficulty, fixed: number) {
      if (!options.makeWorker && (typeof Worker === 'undefined' || typeof document === 'undefined'))
        return;
      const slot = slotFor(variant, difficulty);
      const stock = stocks.get(slot);
      if (!stock) return;
      if (active?.slot === slot) {
        active.fixed = fixed;
        if (stock.ready.length + fixed >= TARGET) return stop();
      } else if (fixed + stock.ready.length < LOW) {
        stop();
        active = { variant, difficulty, slot, fixed };
      } else return;
      schedule();
    },
    take(
      variant: Variant,
      difficulty: Difficulty,
      prepared: readonly Board[] = [],
    ): Generated | undefined {
      const slot = slotFor(variant, difficulty);
      const stock = stocks.get(slot);
      if (!stock?.ready.length) return;
      while (stock.ready.length) {
        const board = stock.ready.shift()!;
        const key = keyFor(variant, board);
        // A verified Killer pack may have arrived after this board was generated.
        if (prepared.some((p) => p.solution.every((digit, i) => digit === board.solution[i])))
          continue;
        if (
          (variant === 'classic' && blocked.has(key)) ||
          stock.recent.includes(key) ||
          hasSolvedFreePlay(activeAccountId(), fingerprint(variant, board))
        )
          continue;
        stock.recent = [...stock.recent, key].slice(-500);
        persist(slot, stock);
        return board;
      }
      persist(slot, stock);
      return undefined;
    },
  };
}

export type PuzzleReserve = ReturnType<typeof createPuzzleReserve>;
export const puzzleReserve = createPuzzleReserve();
