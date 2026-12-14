import type { createSaveService } from '@cynnix-studios/game-foundation';
import { accountSlot, accountWritten, activeAccountId, onAccountChanged } from './accountScope';
import { chooseBoard, editBoard, type LocalBoard } from './boardVersions';
import { parseSavedBoard } from './savedBoardPayload';

// Guest storage retains the pre-upgrade main and parked slots verbatim.
// Signed-in players have an independent, versioned set of boards each.
const GAME = 'sudoku';
const PARKED = 'paused_boards_v1';
type Storage = ReturnType<typeof createSaveService>['local'];
type BoardMap = Record<string, object>;
export type AccountBoards = Record<string, LocalBoard>;
const ACCOUNT_BOARDS = 'boards_v2';
let playing: string | null = null;

export function reserveBoard(key: string) { playing = key; }
export function releaseBoard() { playing = null; }
export function boardInUse(key: string) { return playing === key; }

export function boardKey(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as Record<string, unknown>;
  if (data.mode === 'daily' && typeof data.dailyDateKey === 'string')
    return 'daily:' + data.dailyDateKey;
  if (data.mode === 'free' || (!('v' in data) && typeof data.serializedSolution === 'string')) {
    return 'free:' + (data.variantId ?? 'classic');
  }
  return null;
}

export function validBoard(key: string, board: unknown) {
  const data = parseSavedBoard(board);
  return !!data && boardKey(data) === key && /^[.1-9]{81}$/.test(data.serializedPuzzle)
    && data.givensMask.length === 81 && data.givensMask.every((v) => typeof v === 'boolean')
    && (data.mode === 'daily' || /^[1-9]{81}$/.test(data.serializedSolution));
}

function validEntry(key: string, item: LocalBoard) {
  return Number.isSafeInteger(item?.revision) && item.revision >= 0 && typeof item.dirty === 'boolean' &&
    typeof item.document?.version === 'string' && !!item.document.version &&
    validBoard(key, item.document.head) && (item.document.backup === undefined || validBoard(key, item.document.backup)) &&
    (item.document.needsChoice === undefined || typeof item.document.needsChoice === 'boolean') &&
    (!item.document.needsChoice || !!item.document.backup);
}

function validateParked(boards: BoardMap | undefined) {
  if (boards && (Array.isArray(boards) || Object.entries(boards).some(([key, value]) => boardKey(value) !== key))) {
    throw new Error('Cannot read parked puzzles.');
  }
}

// Serialize switches with pending autosaves. Save the old game before replacing
// main, so an interrupted switch never discards the only copy of that puzzle.
let pending = Promise.resolve();

// A cloud pull may finish after Home has already rendered the local save list.
const listeners = new Set<() => void>();
let version = 0;
export function boardVersion() {
  return version;
}
export function subscribeToBoards(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function boardsChanged() {
  version++;
  listeners.forEach((listener) => listener());
}

onAccountChanged(() => {
  releaseBoard();
  boardsChanged();
});

function enqueue<T>(action: () => Promise<T>) {
  const operation = pending.then(action);
  pending = operation.then(() => undefined, () => undefined);
  return operation;
}

async function readAccount(local: Storage, owner: string): Promise<AccountBoards> {
  const saved = await local.read<AccountBoards>(GAME, accountSlot(ACCOUNT_BOARDS, owner), { strict: true });
  if (saved) {
    if (!saved.data || Array.isArray(saved.data) ||
      !Object.entries(saved.data).every(([key, item]) => validEntry(key, item))) {
      throw new Error('Cannot read the saved puzzle collection.');
    }
  }
  return saved?.data ?? {};
}

export async function accountBoards(local: Storage, owner: string) {
  await pending;
  return readAccount(local, owner);
}

// Serialise the local compare and swap with autosaves. Network requests must
// stay outside this queue so offline play never waits on a request timeout.
export function updateAccountBoard(
  local: Storage, owner: string, key: string,
  transform: (previous?: LocalBoard) => LocalBoard | undefined, notifySync = false,
) {
  return enqueue(async () => {
    const boards = await readAccount(local, owner);
    const previous = boards[key];
    const next = transform(previous);
    if (!next || next === previous) return previous;
    if (!validEntry(key, next)) throw new Error('Could not verify the new puzzle.');
    const written = await local.write({
      gameKey: GAME, slot: accountSlot(ACCOUNT_BOARDS, owner), data: { ...boards, [key]: next },
    });
    if (!written.ok) throw new Error('Could not save puzzle on this device.');
    if (owner === activeAccountId() && previous?.document.version !== next.document.version) boardsChanged();
    if (notifySync) accountWritten(owner);
    return next;
  });
}

export async function selectSavedCopy(local: Storage, owner: string, key: string, version: string, useBackup: boolean) {
  await updateAccountBoard(local, owner, key, (previous) => {
    if (activeAccountId() !== owner || previous?.document.version !== version) {
      throw new Error('The saved copies changed. Open Saved games again.');
    }
    return chooseBoard(previous, useBackup);
  }, true);
}

export async function readBoards(local: Storage) {
  const owner = activeAccountId();
  if (owner) {
    const boards = await accountBoards(local, owner);
    if (owner !== activeAccountId()) return [];
    // Legacy saves may lack an attempt ID. Both devices must derive the
    // same one on first open without modifying the immutable cloud version.
    return Object.values(boards).map(({ document: { head, version } }) =>
      head.runId ? head : { ...head, runId: 'import:' + version })
      .sort((a, b) => (b.clientUpdatedAtMs ?? 0) - (a.clientUpdatedAtMs ?? 0));
  }
  await pending;
  const [main, parked] = await Promise.all([
    local.read<object>(GAME, 'main', { strict: true }),
    local.read<BoardMap>(GAME, PARKED, { strict: true }),
  ]);
  validateParked(parked?.data);
  const byKey = { ...parked?.data };
  const activeKey = boardKey(main?.data);
  if (activeKey) delete byKey[activeKey];
  return activeAccountId() ? [] : [main?.data, ...Object.values(byKey).reverse()];
}

export async function unfinishedDailyKeys(local: Storage) {
  const keys: string[] = [];
  for (const board of await readBoards(local)) {
    const data = board as { mode?: string; dailyDateKey?: string; runStatus?: string } | undefined;
    if (
      data?.mode === 'daily' &&
      data.dailyDateKey &&
      (data.runStatus === 'running' || data.runStatus === 'paused')
    ) {
      keys.push(data.dailyDateKey);
    }
  }
  return keys;
}

export function saveBoard(local: Storage, data: object, expectedUpdatedAtMs?: number | null): Promise<void> {
  const owner = activeAccountId();
  if (owner) {
    const key = boardKey(data);
    if (!key) return Promise.reject(new Error('Unrecognised game type.'));
    return updateAccountBoard(local, owner, key, (previous) => editBoard(previous, data), true).then(() => undefined);
  }
  return enqueue(async () => {
    const old = await local.read<object>(GAME, 'main', { strict: true });
    // A delayed sync response must never replace a move made during the request.
    if (expectedUpdatedAtMs !== undefined && (old?.updatedAtMs ?? null) !== expectedUpdatedAtMs)
      return;
    const oldKey = boardKey(old?.data);
    const nextKey = boardKey(data);
    if (old && (!oldKey || ('v' in old.data && !validBoard(oldKey, old.data)))) {
      throw new Error('Cannot replace an unreadable puzzle.');
    }
    if (old && oldKey && oldKey !== nextKey) {
      const parked = await local.read<BoardMap>(GAME, PARKED, { strict: true });
      validateParked(parked?.data);
      const byKey = { ...parked?.data };
      delete byKey[oldKey];
      const status = (old.data as { runStatus?: string }).runStatus;
      if (status !== 'completed' && status !== 'failed') byKey[oldKey] = old.data;
      // If main fails to write, the previous parked copy of the target must
      // still be available. readBoards always prioritizes main over a duplicate.
      const parkedWrite = await local.write({ gameKey: GAME, slot: PARKED, data: byKey });
      if (parkedWrite?.ok === false) throw new Error('Could not save the previous puzzle.');
    }
    const mainWrite = await local.write({ gameKey: GAME, slot: 'main', data });
    if (mainWrite?.ok === false) throw new Error('Could not save puzzle on this device.');
    boardsChanged();
  });
}

export function clearBoards(local: Storage) {
  const owner = activeAccountId();
  return enqueue(async () => {
    if (owner) await local.clear(GAME, accountSlot(ACCOUNT_BOARDS, owner));
    else await Promise.all([local.clear(GAME, 'main'), local.clear(GAME, PARKED)]);
    boardsChanged();
  });
}
