import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { get, set, del } from 'idb-keyval';
import { createServerScopedStorage } from '../idbStorage';

vi.mock('idb-keyval', () => ({
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
}));

const WRITE_DEBOUNCE_MS = 2000;
const MAX_WRITE_DELAY_MS = 10_000;

interface TestState {
  value: string;
}

const settings = (network: string, servers: string[], index: number): string =>
  JSON.stringify({ state: { server: { network, servers, default: index } } });

describe('idbStorage', () => {
  const created: { dispose: () => void }[] = [];

  /** Tracked so no test inherits another's page listeners or queued write */
  const createStorage = () => {
    const storage = createServerScopedStorage<TestState>();
    created.push(storage);
    return storage;
  };

  /** Writes only go to a key the storage has read, as the store does when it hydrates */
  const createLoadedStorage = async () => {
    const storage = createStorage();
    await storage.getItem('sic-channels');
    return storage;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    localStorage.clear();
    vi.mocked(get).mockResolvedValue(undefined);
    vi.mocked(set).mockResolvedValue(undefined);
    vi.mocked(del).mockResolvedValue(undefined);
  });

  afterEach(() => {
    for (const storage of created.splice(0)) {
      storage.dispose();
    }
    vi.useRealTimers();
  });

  describe('storage key', () => {
    it('should scope the key to the network and the selected server', async () => {
      localStorage.setItem('sic-settings', settings('PIrc', ['a.pirc.pl', 'b.pirc.pl'], 1));
      const storage = createStorage();

      await storage.getItem('sic-channels');

      expect(vi.mocked(get)).toHaveBeenCalledWith('sic-channels:PIrc:b.pirc.pl');
    });

    it('should keep each network on a bouncer apart', async () => {
      const stored = JSON.parse(settings('soju', ['bouncer.example.net'], 0)) as { state: { server: Record<string, unknown> } };
      stored.state.server.bouncer = { account: 'alice', encryptedPassword: 'x', networkId: '3' };
      localStorage.setItem('sic-settings', JSON.stringify(stored));
      const storage = createStorage();

      await storage.getItem('sic-channels');

      expect(vi.mocked(get)).toHaveBeenCalledWith('sic-channels:soju:bouncer.example.net:3');
    });

    it('should fall back to the bare name when no settings are stored', async () => {
      const storage = createStorage();

      await storage.getItem('sic-channels');

      expect(vi.mocked(get)).toHaveBeenCalledWith('sic-channels');
    });

    it('should fall back to the bare name when the settings are corrupt', async () => {
      localStorage.setItem('sic-settings', '{not json');
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const storage = createStorage();

      await storage.getItem('sic-channels');

      expect(vi.mocked(get)).toHaveBeenCalledWith('sic-channels');
    });
  });

  describe('getItem', () => {
    it('should parse the stored payload', async () => {
      vi.mocked(get).mockResolvedValue(JSON.stringify({ state: { value: 'hello' }, version: 2 }));
      const storage = createStorage();

      await expect(storage.getItem('sic-channels')).resolves.toEqual({ state: { value: 'hello' }, version: 2 });
    });

    it('should return null when nothing is stored', async () => {
      const storage = createStorage();

      await expect(storage.getItem('sic-channels')).resolves.toBeNull();
    });

    it('should return null instead of throwing on truncated data', async () => {
      vi.mocked(get).mockResolvedValue('{"state":{"value":"hel');
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const storage = createStorage();

      await expect(storage.getItem('sic-channels')).resolves.toBeNull();
    });

    it('should reject when IndexedDB cannot be read, rather than report nothing stored', async () => {
      vi.mocked(get).mockRejectedValue(new Error('Connection to Indexed Database server lost'));
      const storage = createStorage();

      await expect(storage.getItem('sic-channels')).rejects.toThrow('Connection to Indexed Database server lost');
    });
  });

  describe('setItem', () => {
    it('should not touch storage before the debounce elapses', async () => {
      const storage = await createLoadedStorage();

      storage.setItem('sic-channels', { state: { value: 'a' }, version: 2 });

      expect(vi.mocked(set)).not.toHaveBeenCalled();
    });

    it('should write the payload once the debounce elapses', async () => {
      const storage = await createLoadedStorage();

      storage.setItem('sic-channels', { state: { value: 'a' }, version: 2 });
      await vi.advanceTimersByTimeAsync(WRITE_DEBOUNCE_MS);

      expect(vi.mocked(set)).toHaveBeenCalledExactlyOnceWith('sic-channels', JSON.stringify({ state: { value: 'a' }, version: 2 }));
    });

    it('should collapse a burst of updates into a single write of the last value', async () => {
      const storage = await createLoadedStorage();

      for (const value of ['a', 'b', 'c']) {
        storage.setItem('sic-channels', { state: { value }, version: 2 });
      }
      await vi.advanceTimersByTimeAsync(WRITE_DEBOUNCE_MS);

      expect(vi.mocked(set)).toHaveBeenCalledExactlyOnceWith('sic-channels', JSON.stringify({ state: { value: 'c' }, version: 2 }));
    });

    it('should serialize only at flush time, so superseded states are never encoded', async () => {
      const storage = await createLoadedStorage();
      let encoded = 0;
      const state = { get value() { encoded++; return 'a'; } };

      for (let i = 0; i < 10; i++) {
        storage.setItem('sic-channels', { state, version: 2 });
      }
      expect(encoded).toBe(0);

      await vi.advanceTimersByTimeAsync(WRITE_DEBOUNCE_MS);

      expect(encoded).toBe(1);
    });

    it('should keep working when the write fails', async () => {
      vi.mocked(set).mockRejectedValue(new Error('quota exceeded'));
      const storage = await createLoadedStorage();

      storage.setItem('sic-channels', { state: { value: 'a' }, version: 2 });
      await expect(vi.advanceTimersByTimeAsync(WRITE_DEBOUNCE_MS)).resolves.not.toThrow();
    });

    it('should skip a value that cannot be serialized', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const storage = await createLoadedStorage();
      const circular: Record<string, unknown> = {};
      circular.self = circular;

      storage.setItem('sic-channels', { state: circular as unknown as TestState, version: 2 });
      await vi.advanceTimersByTimeAsync(WRITE_DEBOUNCE_MS);

      expect(vi.mocked(set)).not.toHaveBeenCalled();
    });

    it('should write again after a flush', async () => {
      const storage = await createLoadedStorage();

      storage.setItem('sic-channels', { state: { value: 'a' }, version: 2 });
      await vi.advanceTimersByTimeAsync(WRITE_DEBOUNCE_MS);
      storage.setItem('sic-channels', { state: { value: 'b' }, version: 2 });
      await vi.advanceTimersByTimeAsync(WRITE_DEBOUNCE_MS);

      expect(vi.mocked(set)).toHaveBeenCalledTimes(2);
      expect(vi.mocked(set)).toHaveBeenLastCalledWith('sic-channels', JSON.stringify({ state: { value: 'b' }, version: 2 }));
    });
  });

  describe('flush before the page goes away', () => {
    const setVisibility = (state: 'visible' | 'hidden'): void => {
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    };

    it('should write a queued snapshot when the page is hidden', async () => {
      const storage = await createLoadedStorage();

      storage.setItem('sic-channels', { state: { value: 'a' }, version: 2 });
      setVisibility('hidden');

      expect(vi.mocked(set)).toHaveBeenCalledExactlyOnceWith('sic-channels', JSON.stringify({ state: { value: 'a' }, version: 2 }));
    });

    it('should not write again when the debounce would have fired', async () => {
      const storage = await createLoadedStorage();

      storage.setItem('sic-channels', { state: { value: 'a' }, version: 2 });
      setVisibility('hidden');
      await vi.advanceTimersByTimeAsync(WRITE_DEBOUNCE_MS);

      expect(vi.mocked(set)).toHaveBeenCalledTimes(1);
    });

    it('should ignore the page becoming visible', async () => {
      const storage = await createLoadedStorage();

      storage.setItem('sic-channels', { state: { value: 'a' }, version: 2 });
      setVisibility('visible');

      expect(vi.mocked(set)).not.toHaveBeenCalled();
    });

    it('should do nothing when hidden with no queued write', () => {
      createStorage();

      setVisibility('hidden');

      expect(vi.mocked(set)).not.toHaveBeenCalled();
    });

    it('should write a queued snapshot on pagehide', async () => {
      const storage = await createLoadedStorage();

      storage.setItem('sic-channels', { state: { value: 'a' }, version: 2 });
      globalThis.dispatchEvent(new Event('pagehide'));

      expect(vi.mocked(set)).toHaveBeenCalledExactlyOnceWith('sic-channels', JSON.stringify({ state: { value: 'a' }, version: 2 }));
    });

    it('should keep persisting normally after a hidden flush', async () => {
      const storage = await createLoadedStorage();

      storage.setItem('sic-channels', { state: { value: 'a' }, version: 2 });
      setVisibility('hidden');
      setVisibility('visible');
      storage.setItem('sic-channels', { state: { value: 'b' }, version: 2 });
      await vi.advanceTimersByTimeAsync(WRITE_DEBOUNCE_MS);

      expect(vi.mocked(set)).toHaveBeenCalledTimes(2);
      expect(vi.mocked(set)).toHaveBeenLastCalledWith('sic-channels', JSON.stringify({ state: { value: 'b' }, version: 2 }));
    });
  });

  describe('writing only to a key that was read', () => {
    const queueWrite = (storage: ReturnType<typeof createStorage>, value: string): void => {
      storage.setItem('sic-channels', { state: { value }, version: 2 });
    };

    it('should not overwrite what it could not read', async () => {
      vi.mocked(get).mockRejectedValueOnce(new Error('Connection to Indexed Database server lost'));
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const storage = createStorage();
      await storage.getItem('sic-channels').catch(() => undefined);

      queueWrite(storage, 'empty');
      await vi.advanceTimersByTimeAsync(WRITE_DEBOUNCE_MS);

      expect(vi.mocked(set)).not.toHaveBeenCalled();
    });

    it('should write again once a later read succeeds', async () => {
      vi.mocked(get).mockRejectedValueOnce(new Error('Connection to Indexed Database server lost'));
      const storage = createStorage();
      await storage.getItem('sic-channels').catch(() => undefined);
      await storage.getItem('sic-channels');

      queueWrite(storage, 'a');
      await vi.advanceTimersByTimeAsync(WRITE_DEBOUNCE_MS);

      expect(vi.mocked(set)).toHaveBeenCalledOnce();
    });

    it('should not write over another server that was never read', async () => {
      localStorage.setItem('sic-settings', settings('PIrc', ['a.pirc.pl', 'b.pirc.pl'], 0));
      const storage = await createLoadedStorage();
      localStorage.setItem('sic-settings', settings('PIrc', ['a.pirc.pl', 'b.pirc.pl'], 1));

      queueWrite(storage, 'from a');
      await vi.advanceTimersByTimeAsync(WRITE_DEBOUNCE_MS);

      expect(vi.mocked(set)).not.toHaveBeenCalled();
    });

    it('should save the queued value and then stop writing when released', async () => {
      const storage = await createLoadedStorage();
      queueWrite(storage, 'windows');

      storage.release();
      queueWrite(storage, 'cleared');
      await vi.advanceTimersByTimeAsync(WRITE_DEBOUNCE_MS);

      expect(vi.mocked(set)).toHaveBeenCalledExactlyOnceWith('sic-channels', JSON.stringify({ state: { value: 'windows' }, version: 2 }));
    });

    it('should say whether the current key has been read', async () => {
      const storage = createStorage();
      expect(storage.isLoaded()).toBe(false);

      await storage.getItem('sic-channels');
      expect(storage.isLoaded()).toBe(true);

      storage.release();
      expect(storage.isLoaded()).toBe(false);
    });
  });

  describe('write under constant changes', () => {
    it('should write at least every few seconds even when changes never pause', async () => {
      const storage = await createLoadedStorage();

      for (let elapsed = 0; elapsed <= MAX_WRITE_DELAY_MS; elapsed += WRITE_DEBOUNCE_MS / 2) {
        storage.setItem('sic-channels', { state: { value: String(elapsed) }, version: 2 });
        await vi.advanceTimersByTimeAsync(WRITE_DEBOUNCE_MS / 2);
      }

      expect(vi.mocked(set)).toHaveBeenCalled();
    });
  });

  describe('removeItem', () => {
    it('should delete the scoped key', async () => {
      localStorage.setItem('sic-settings', settings('PIrc', ['a.pirc.pl'], 0));
      const storage = createStorage();

      await storage.removeItem('sic-channels');

      expect(vi.mocked(del)).toHaveBeenCalledWith('sic-channels:PIrc:a.pirc.pl');
    });

    it('should drop a queued write so it cannot resurrect the removed data', async () => {
      const storage = await createLoadedStorage();

      storage.setItem('sic-channels', { state: { value: 'a' }, version: 2 });
      await storage.removeItem('sic-channels');
      await vi.advanceTimersByTimeAsync(WRITE_DEBOUNCE_MS);

      expect(vi.mocked(set)).not.toHaveBeenCalled();
    });
  });
});
