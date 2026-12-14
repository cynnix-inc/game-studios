// If storage is blocked even a retry journal may be unwritable. Keep the
// individual operations in this session, scoped to their original owner.
// Re-read the current records on retry so newer local/cloud changes survive.
type Owner = string | null;
type Kind = 'stats' | 'best';
type Failure = { kind: Kind; save: () => Promise<unknown> };
const failures = new Map<Owner, Set<Failure>>();
const retries = new Map<Owner, Promise<void>>();
const listeners = new Set<() => void>();

export function hasPendingRecords() {
  return failures.size > 0;
}

export function observeRecordSaves(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function unsavedRecords(owner: Owner) {
  const queue = failures.get(owner);
  if (!queue?.size) return '';
  const kinds = new Set([...queue].map(item => item.kind));
  return kinds.size === 2 ? 'Stats and best time' : kinds.has('stats') ? 'Stats' : 'Best time';
}

export async function saveOrRetain<T>(owner: Owner, kind: Kind, save: () => Promise<T>): Promise<T | null> {
  try {
    return await save();
  } catch {
    const queue = failures.get(owner) ?? new Set<Failure>();
    queue.add({ kind, save });
    failures.set(owner, queue);
    listeners.forEach(listener => listener());
    return null;
  }
}

export function retryRecordSaves(owner: Owner): Promise<void> {
  const running = retries.get(owner);
  if (running) return running;
  const queue = failures.get(owner);
  if (!queue?.size) return Promise.resolve();
  const task = (async () => {
    for (const item of [...queue]) {
      try {
        await item.save();
        queue.delete(item);
      } catch {
        // Keep this operation for another attempt. Other records may be writable.
      }
    }
    if (!queue.size) failures.delete(owner);
    listeners.forEach(listener => listener());
  })().finally(() => { retries.delete(owner); });
  retries.set(owner, task);
  return task;
}
