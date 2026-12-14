import type { createSaveService } from '@cynnix-studios/game-foundation';
import { activeAccountId } from './accountScope';
import { boardInUse, updateAccountBoard, validBoard } from './boardSlots';
import { type BoardDocument, type LocalBoard, type RemoteBoard, editBoard, reconcileBoard } from './boardVersions';
import { type AccountSnapshot, type AccountTransport, sameValue } from './accountSyncTransport';
import { parseSavedBoard } from './savedBoardPayload';

type Storage = ReturnType<typeof createSaveService>['local'];
export function accountBoardKeys(today: string) {
  return ['free:classic', 'free:sudoku-x', 'free:killer', 'free:even-odd', 'free:windoku', 'daily:' + today];
}

function checkedRemote(snapshot: AccountSnapshot, key: string): RemoteBoard | undefined {
  const row = snapshot.slots[key];
  if (!row) return undefined;
  const doc = row.value as BoardDocument;
  if (!doc || typeof doc.version !== 'string' || !doc.version || !validBoard(key, doc.head) ||
      (doc.backup && !validBoard(key, doc.backup)) || (doc.needsChoice && !doc.backup)) {
    throw new Error('Invalid saved puzzle.');
  }
  return { revision: row.revision, value: doc };
}

// The v1 server row is bound to this account. Unidentified device records
// never enter this path. Import only before a first successful v2 save.
function migrateMain(snapshot: AccountSnapshot, key: string, local?: LocalBoard) {
  const board = parseSavedBoard(snapshot.legacy.main);
  if (!board || !validBoard(key, board)) return local;
  const legacy = board.runId ? board : { ...board, runId: 'legacy:' + key + ':' + board.runTimer.startedAtMs };
  if (!local) return editBoard(undefined, legacy);
  if (local.revision || local.document.backup || local.document.head.runId === legacy.runId) return local;
  return { ...local, document: { ...local.document, backup: legacy, needsChoice: true } };
}

export async function syncBoards(
  storage: Storage, owner: string, snapshot: AccountSnapshot, api: AccountTransport,
) {
  let pending = false;
  for (const key of accountBoardKeys(snapshot.today)) {
    if (activeAccountId() !== owner) throw new Error('Account changed.');
    const remote = checkedRemote(snapshot, key);
    let deferred = false;
    const proposed = await updateAccountBoard(storage, owner, key, (current) => {
      // Keep the base revision of a puzzle being played. A network response
      // may arrive after the user has opened a board but before autosave.
      if (boardInUse(key) && remote && current?.revision !== remote.revision &&
          current?.submitted !== remote.value.version) {
        deferred = true;
        return current;
      }
      if (current && remote && (current.document.version === remote.value.version ||
        (!current.dirty && current.revision === remote.revision))) {
        if (!sameValue(current.document, remote.value)) throw new Error('Saved puzzle changed without a new revision.');
        if (!current.dirty && current.revision === remote.revision) return current;
      }
      const next = remote ? reconcileBoard(current, remote) : migrateMain(snapshot, key, current);
      if (!remote && current?.revision) throw new Error('Missing previously saved puzzle.');
      if (!next?.dirty) return next;
      if (!validBoard(key, next.document.head)) throw new Error('Invalid local puzzle.');
      return { ...next, submitted: next.document.version };
    });
    if (deferred) {
      pending = true;
      continue;
    }
    if (!proposed?.dirty) continue;
    const revision = await api.compareAndSwap(key, proposed.revision, proposed.document);
    const after = await updateAccountBoard(storage, owner, key, (current) => {
      if (!current || current.submitted !== proposed.document.version) return current;
      return {
        ...current, revision, baseRun: proposed.document.head.runId, submitted: undefined,
        dirty: current.document.version !== proposed.document.version,
      };
    });
    if (!after || after.dirty) pending = true;
  }
  return !pending;
}
