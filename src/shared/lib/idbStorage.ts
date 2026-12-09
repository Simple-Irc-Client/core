import { get, set, del } from 'idb-keyval';
import { type NetworkId } from '@features/networks/networkId';

const WRITE_DEBOUNCE_MS = 2000;
const MAX_WRITE_DELAY_MS = 10_000;

export interface NetworkStorage<Saved> {
  /** What was saved for the network; rejects when it cannot be read, as nothing saved would let the next save replace it */
  load: (networkId: NetworkId) => Promise<Saved | undefined>;
  /** Like load, for a key an older version saved under */
  loadKey: (key: string) => Promise<Saved | undefined>;
  /** Debounced; serialized only when written */
  save: (networkId: NetworkId, value: Saved) => void;
  /** Written at once; resolves once it is */
  saveNow: (networkId: NetworkId, value: Saved) => Promise<void>;
  removeKey: (key: string) => Promise<void>;
  /** Only needed by tests; the app keeps one storage for its lifetime. */
  dispose: () => void;
}

const readKey = async <Saved>(key: string): Promise<Saved | undefined> => {
  const raw: unknown = await get(key);
  if (typeof raw !== 'string') {
    return undefined;
  }

  try {
    return JSON.parse(raw) as Saved;
  } catch (error) {
    // Truncated or hand-edited data: start clean rather than break the app
    console.warn('Failed to parse persisted state:', error);
    return undefined;
  }
};

/** One value per network in IndexedDB, under `baseName:networkId` */
export const createNetworkStorage = <Saved>(baseName: string): NetworkStorage<Saved> => {
  const keyOf = (networkId: NetworkId): string => `${baseName}:${networkId}`;
  const pendingValues = new Map<string, Saved>();
  const pendingWrites = new Map<string, ReturnType<typeof setTimeout>>();
  const firstPendingAt = new Map<string, number>();

  const write = async (key: string, value: Saved): Promise<void> => {
    let encoded: string;
    try {
      encoded = JSON.stringify(value);
    } catch (error) {
      // A value that cannot be encoded would throw on every later write too
      console.warn('Failed to serialize state for persistence:', error);
      return;
    }

    try {
      await set(key, encoded);
    } catch (error) {
      // Private browsing or quota exceeded: the app works without persistence
      console.warn('Failed to persist state:', error);
    }
  };

  const cancel = (key: string): void => {
    clearTimeout(pendingWrites.get(key));
    pendingWrites.delete(key);
    pendingValues.delete(key);
    firstPendingAt.delete(key);
  };

  // Fire-and-forget: it also runs during page teardown
  const flush = (key: string): void => {
    const value = pendingValues.get(key);
    cancel(key);
    if (value !== undefined) {
      void write(key, value);
    }
  };

  const flushAll = (): void => {
    for (const key of [...pendingValues.keys()]) {
      flush(key);
    }
  };

  // Flush pending writes on hide/pagehide: closed or discarded tabs may never get `unload`
  const onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      flushAll();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
    globalThis.addEventListener('pagehide', flushAll);
  }

  return {
    load: (networkId: NetworkId) => readKey<Saved>(keyOf(networkId)),
    loadKey: (key: string) => readKey<Saved>(key),
    save: (networkId: NetworkId, value: Saved): void => {
      const key = keyOf(networkId);
      pendingValues.set(key, value);
      clearTimeout(pendingWrites.get(key));
      const firstPending = firstPendingAt.get(key) ?? Date.now();
      firstPendingAt.set(key, firstPending);
      // Changes that never pause for the debounce still reach disk every MAX_WRITE_DELAY_MS
      const delay = Math.min(WRITE_DEBOUNCE_MS, firstPending + MAX_WRITE_DELAY_MS - Date.now());
      pendingWrites.set(key, setTimeout(() => flush(key), Math.max(0, delay)));
    },
    saveNow: (networkId: NetworkId, value: Saved): Promise<void> => {
      const key = keyOf(networkId);
      cancel(key);
      return write(key, value);
    },
    removeKey: async (key: string): Promise<void> => {
      // A queued write would otherwise resurrect what was just removed
      cancel(key);
      try {
        await del(key);
      } catch (error) {
        console.warn('Failed to remove persisted state:', error);
      }
    },
    dispose: (): void => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
        globalThis.removeEventListener('pagehide', flushAll);
      }
      for (const timer of pendingWrites.values()) {
        clearTimeout(timer);
      }
      pendingWrites.clear();
      pendingValues.clear();
      firstPendingAt.clear();
    },
  };
};
