import { get, set, del } from 'idb-keyval';
import type { PersistStorage, StateStorage, StorageValue } from 'zustand/middleware';

const WRITE_DEBOUNCE_MS = 2000;
const MAX_WRITE_DELAY_MS = 10_000;

const getServerStorageKey = (baseName: string): string => {
  try {
    const settingsJson = localStorage.getItem('sic-settings');
    if (settingsJson) {
      const settings = JSON.parse(settingsJson) as { state?: { server?: { network: string; servers: string[]; default: number; bouncer?: { networkId?: string } } } };
      const server = settings?.state?.server;
      if (server) {
        // Each network on a bouncer is a server of its own
        const bouncerNetwork = server.bouncer?.networkId;
        return `${baseName}:${server.network}:${server.servers[server.default]}${bouncerNetwork === undefined ? '' : `:${bouncerNetwork}`}`;
      }
    }
  } catch (error) {
    console.warn('Failed to parse settings for storage key:', error);
  }
  return baseName;
};

export const globalIdbStorage: StateStorage = {
  // A failed read rejects: reporting "nothing stored" would let the next write replace what is there
  getItem: async (name: string): Promise<string | null> => (await get(name)) ?? null,
  setItem: async (name: string, value: string): Promise<void> => {
    try {
      await set(name, value);
    } catch (error) {
      // The app works without persistence (private browsing, quota exceeded)
      console.warn('Failed to persist state:', error);
    }
  },
  removeItem: async (name: string): Promise<void> => {
    try {
      await del(name);
    } catch (error) {
      console.warn('Failed to remove persisted state:', error);
    }
  },
};

export interface ServerScopedStorage<S> extends PersistStorage<S> {
  /** Rejects when the saved state cannot be read. */
  getItem: (name: string) => Promise<StorageValue<S> | null>;
  /** Whether the selected server's saved state has been read, so writes may replace it. */
  isLoaded: () => boolean;
  /** Saves the queued state now and stops writing until the next read, so clearing the store keeps what is saved. */
  release: () => void;
  /** Only needed by tests; the app keeps one storage for its lifetime. */
  dispose: () => void;
}

/**
 * Writes go only to the key last read: a key that failed to read, or another server's key, is never overwritten
 * with state that did not come from it.
 *
 * Debounces JSON serialization too, not just the write (createJSONStorage re-encoded everything per mutation).
 * Holding the state object is safe because the stores update immutably.
 */
export const createServerScopedStorage = <S>(): ServerScopedStorage<S> => {
  let loaded: { name: string; key: string } | null = null;
  let pendingWrite: ReturnType<typeof setTimeout> | null = null;
  let pendingValue: StorageValue<S> | null = null;
  let pendingKey: string | null = null;
  let firstPendingAt = 0;

  const cancelPendingWrite = (): void => {
    if (pendingWrite !== null) {
      clearTimeout(pendingWrite);
      pendingWrite = null;
    }
    pendingKey = null;
    pendingValue = null;
  };

  // Fire-and-forget: it also runs during page teardown, and globalIdbStorage.setItem never rejects
  const flush = (): void => {
    const key = pendingKey;
    const value = pendingValue;
    cancelPendingWrite();

    if (key === null || value === null) {
      return;
    }

    let encoded: string;
    try {
      encoded = JSON.stringify(value);
    } catch (error) {
      // A value that cannot be encoded would throw on every later write too
      console.warn('Failed to serialize state for persistence:', error);
      return;
    }

    void globalIdbStorage.setItem(key, encoded);
  };

  // Flush pending writes on hide/pagehide: closed or discarded tabs may never get `unload`
  const onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      flush();
    }
  };
  const onPageHide = (): void => {
    flush();
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
    globalThis.addEventListener('pagehide', onPageHide);
  }

  return {
    isLoaded: (): boolean => loaded !== null && loaded.key === getServerStorageKey(loaded.name),
    release: (): void => {
      flush();
      loaded = null;
    },
    dispose: (): void => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
        globalThis.removeEventListener('pagehide', onPageHide);
      }
      cancelPendingWrite();
    },
    getItem: async (name: string): Promise<StorageValue<S> | null> => {
      const key = getServerStorageKey(name);
      const raw = await globalIdbStorage.getItem(key);
      loaded = { name, key };
      if (raw === null) {
        return null;
      }

      try {
        return JSON.parse(raw) as StorageValue<S>;
      } catch (error) {
        // Truncated or hand-edited data: start clean rather than break the app
        console.warn('Failed to parse persisted state:', error);
        return null;
      }
    },
    setItem: (name: string, value: StorageValue<S>): void => {
      const key = getServerStorageKey(name);
      if (key !== loaded?.key) {
        return;
      }
      if (pendingWrite === null) {
        firstPendingAt = Date.now();
      } else {
        clearTimeout(pendingWrite);
      }
      pendingKey = key;
      pendingValue = value;
      // Changes that never pause for the debounce still reach disk every MAX_WRITE_DELAY_MS
      const delay = Math.min(WRITE_DEBOUNCE_MS, firstPendingAt + MAX_WRITE_DELAY_MS - Date.now());
      pendingWrite = setTimeout(flush, Math.max(0, delay));
    },
    removeItem: async (name: string): Promise<void> => {
      // A queued write would otherwise resurrect what was just removed
      cancelPendingWrite();
      await globalIdbStorage.removeItem(getServerStorageKey(name));
    },
  };
};
