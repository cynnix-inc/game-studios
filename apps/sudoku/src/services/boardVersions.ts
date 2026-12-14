// A full save is indivisible. Combining individual moves can destroy notes,
// undo/redo, or the rules of a different puzzle in the same variant's slot.
export type BoardData = {
  runId?: string;
  runStatus?: string;
  deviceId?: string | null;
  clientUpdatedAtMs?: number;
  serializedPuzzle?: string;
  givensMask?: boolean[];
  mistakes?: number;
  hintsUsedCount?: number;
  difficulty?: string;
};

export type BoardDocument = {
  version: string;
  head: BoardData;
  backup?: BoardData;
  needsChoice?: boolean;
};

export type LocalBoard = {
  revision: number;
  // The puzzle on which our edits were based, even after a local replacement.
  baseRun?: string;
  dirty: boolean;
  // If a response is lost and another move happens, recognise our own write.
  submitted?: string;
  document: BoardDocument;
};

export type RemoteBoard = { revision: number; value: BoardDocument };

function version(): string {
  return globalThis.crypto?.randomUUID?.() ??
    [Date.now().toString(36), Math.random().toString(36).slice(2), Math.random().toString(36).slice(2)].join('-');
}

export function finished(data: BoardData) {
  return data.runStatus === 'completed' || data.runStatus === 'failed';
}

export function editBoard(previous: LocalBoard | undefined, data: BoardData): LocalBoard {
  return {
    revision: previous?.revision ?? 0,
    baseRun: previous?.baseRun,
    dirty: true,
    submitted: previous?.submitted,
    document: { ...previous?.document, version: version(), head: data },
  };
}

export function chooseBoard(previous: LocalBoard, useBackup: boolean): LocalBoard {
  const { head, backup } = previous.document;
  if (!backup) throw new Error('That copy is no longer available.');
  return {
    ...previous, dirty: true,
    document: { version: version(), head: useBackup ? backup : head, backup: useBackup ? head : backup },
  };
}

export function confirmed(remote: RemoteBoard): LocalBoard {
  return {
    revision: remote.revision, baseRun: remote.value.head.runId, dirty: false, document: remote.value,
  };
}

export function reconcileBoard(local: LocalBoard | undefined, remote: RemoteBoard | undefined): LocalBoard | undefined {
  if (!remote) {
    if (local?.revision) throw new Error('Missing previously confirmed puzzle.');
    return local;
  }
  if (!local) return confirmed(remote);
  if (remote.revision < local.revision) throw new Error('Stale puzzle response.');
  if (remote.value.version === local.document.version) return confirmed(remote);
  if (local.revision === remote.revision) return local;
  if (!local.dirty) return confirmed(remote);
  if (local.submitted === remote.value.version) {
    return { ...local, submitted: undefined, revision: remote.revision, baseRun: remote.value.head.runId };
  }

  // A terminal save or a replacement supersedes stale play. A deliberate
  // recovery is still possible, but Continue cannot revive the old puzzle.
  const theirs = remote.value.head;
  const ours = local.document.head;
  const remoteReplaced = !!local.baseRun && local.baseRun !== theirs.runId;
  const ourReplacement = !!local.baseRun && local.baseRun !== ours.runId;
  const preferOurs = !remoteReplaced && !finished(theirs) && (finished(ours) || ourReplacement);
  const needsChoice = !finished(ours) && !finished(theirs) && !remoteReplaced && !ourReplacement;
  return {
    revision: remote.revision, baseRun: theirs.runId, dirty: true,
    document: {
      version: version(), head: preferOurs ? ours : theirs, backup: preferOurs ? theirs : ours, needsChoice,
    },
  };
}
