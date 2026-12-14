// Capture this value before async work. A late write still belongs to the
// account that started it, even if another player is now using this device.
let current: string | null = null;
const listeners = new Set<() => void>();
const changes = new Set<(owner: string) => void>();

export function activeAccountId(): string | null {
  return current;
}

export function setAccountOwner(owner: string | null) {
  if (owner === current) return;
  current = owner;
  listeners.forEach((listener) => listener());
}

export function accountSlot(slot: string, owner = current) {
  // Existing, unlabelled device data always stays in the guest space. In
  // particular, sync_owner_v1 described a previous login, not individual saves.
  return owner ? slot + ':account:' + encodeURIComponent(owner) : slot;
}

export function onAccountChanged(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function onAccountWrite(listener: (owner: string) => void) {
  changes.add(listener);
  return () => { changes.delete(listener); };
}

export function accountWritten(owner: string | null) {
  if (owner && owner === current) changes.forEach((listener) => listener(owner));
}
