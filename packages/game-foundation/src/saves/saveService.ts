import type { GameSave, SaveWriteResult } from './types';

export type SaveStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

async function loadDefaultStorage(): Promise<SaveStorage> {
  // Lazy import to keep Node-safe typecheck in non-RN contexts.
  const mod = await import('@react-native-async-storage/async-storage');
  const AsyncStorage = mod.default;
  return {
    getItem: (k) => AsyncStorage.getItem(k),
    setItem: (k, v) => AsyncStorage.setItem(k, v),
    removeItem: (k) => AsyncStorage.removeItem(k),
  };
}

export type SaveService = {
  local: {
    read<T extends object>(gameKey: string, slot?: string, options?: { strict?: boolean }): Promise<GameSave<T> | null>;
    write<T extends object>(save: Omit<GameSave<T>, 'updatedAtMs'>): Promise<SaveWriteResult>;
    clear(gameKey: string, slot?: string): Promise<void>;
  };
  cloud: {
    // Placeholder for Supabase-backed sync
    pull(): Promise<void>;
    push(): Promise<void>;
  };
};

function makeKey(gameKey: string, slot: string) {
  return `cynnix.save.${gameKey}.${slot}`;
}

export function createSaveService(opts?: { storage?: SaveStorage; strictReads?: boolean }): SaveService {
  let storagePromise: Promise<SaveStorage> | undefined;
  const getStorage = async () => {
    if (opts?.storage) return opts.storage;
    storagePromise ??= loadDefaultStorage();
    return storagePromise;
  };

  return {
    local: {
      async read<T extends object>(gameKey: string, slot = 'main', options?: { strict?: boolean }) {
        // Caches can still fail soft. A read-modify-write operation must
        // distinguish an absent slot from blocked or damaged storage.
        const strict = opts?.strictReads || options?.strict;
        const key = makeKey(gameKey, slot);
        let storage: SaveStorage;
        let raw: string | null;
        try {
          storage = await getStorage();
          raw = await storage.getItem(key);
        } catch (error) {
          if (strict) throw error;
          return null;
        }
        if (raw === null || (!strict && !raw)) return null;
        try {
          const saved = JSON.parse(raw) as GameSave<T>;
          if (strict && (!saved || saved.gameKey !== gameKey || saved.slot !== slot ||
            !Number.isFinite(saved.updatedAtMs) || !saved.data || typeof saved.data !== 'object')) {
            throw new Error('Unrecognised save format.');
          }
          return saved;
        } catch (error) {
          if (strict) throw error;
          // Corrupt/truncated value (e.g. AsyncStorage truncation on process kill).
          // Drop it so the slot can self-heal on the next write instead of throwing forever.
          try {
            await storage.removeItem(key);
          } catch {
            // Best-effort only.
          }
          return null;
        }
      },
      async write<T extends object>(save: Omit<GameSave<T>, 'updatedAtMs'>) {
        const storage = await getStorage();
        const updatedAtMs = Date.now();
        const full: GameSave<T> = { ...save, updatedAtMs };
        await storage.setItem(makeKey(save.gameKey, save.slot), JSON.stringify(full));
        return { ok: true, updatedAtMs };
      },
      async clear(gameKey: string, slot = 'main') {
        const storage = await getStorage();
        await storage.removeItem(makeKey(gameKey, slot));
      },
    },
    cloud: {
      async pull() {
        // TODO: wire to Supabase later.
      },
      async push() {
        // TODO: wire to Supabase later.
      },
    },
  };
}


