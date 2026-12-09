import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sealBytes, openBytes } from '../encryption';

/** Stand-in for IndexedDB, which jsdom lacks; it keeps a CryptoKey as is, as structured clone does */
const idb = new Map<string, unknown>();
/** Storage failing on demand: private browsing, quota, corruption */
const idbFailure = { onGet: false, onSet: false };

vi.mock('idb-keyval', () => ({
  get: async (key: string): Promise<unknown> => {
    if (idbFailure.onGet) {
      throw new Error('IndexedDB unavailable');
    }
    return idb.get(key);
  },
  set: async (key: string, value: unknown): Promise<void> => {
    if (idbFailure.onSet) {
      throw new Error('Quota exceeded');
    }
    idb.set(key, value);
  },
}));

const generateKey = (): Promise<CryptoKey> =>
  crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

describe('sealBytes / openBytes', () => {
  it('round-trips without additionalData (regression: WebCrypto rejects an explicit `additionalData: undefined`)', async () => {
    const key = await generateKey();
    const sealed = await sealBytes(key, 'hello world');
    await expect(openBytes(key, sealed)).resolves.toBe('hello world');
  });

  it('round-trips with additionalData', async () => {
    const key = await generateKey();
    const aad = new TextEncoder().encode('protocol-label');
    const sealed = await sealBytes(key, 'hello world', aad);
    await expect(openBytes(key, sealed, aad)).resolves.toBe('hello world');
  });

  it('rejects when additionalData does not match on open', async () => {
    const key = await generateKey();
    const sealed = await sealBytes(key, 'hello world', new TextEncoder().encode('label-a'));
    await expect(openBytes(key, sealed, new TextEncoder().encode('label-b'))).rejects.toThrow();
  });
});

describe('openBytes on damaged input', () => {
  it('rejects a payload too short to hold a nonce', async () => {
    const key = await generateKey();
    await expect(openBytes(key, btoa('short'))).rejects.toThrow('too short');
  });

  it('rejects a payload changed after sealing', async () => {
    const key = await generateKey();
    const sealed = await sealBytes(key, 'hello world');
    const bytes = Uint8Array.from(atob(sealed), (char) => char.charCodeAt(0));
    bytes[bytes.length - 1] = (bytes.at(-1) ?? 0) ^ 1;
    await expect(openBytes(key, btoa(String.fromCharCode(...bytes)))).rejects.toThrow();
  });

  it('rejects a payload sealed under another key', async () => {
    const sealed = await sealBytes(await generateKey(), 'hello world');
    await expect(openBytes(await generateKey(), sealed)).rejects.toThrow();
  });
});

describe('session encryption', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('refuses to work before it is set up', async () => {
    const { encryptString, decryptString, isEncryptionAvailable } = await import('../encryption');

    expect(isEncryptionAvailable()).toBe(false);
    await expect(encryptString('secret')).rejects.toThrow('not initialized');
    await expect(decryptString('AAAA')).rejects.toThrow('not initialized');
  });

  it('round-trips under a key of its own, set up once', async () => {
    const { decryptString, encryptString, initSessionEncryption, isEncryptionAvailable } = await import('../encryption');

    await initSessionEncryption();
    const sealed = await encryptString('secret');
    await initSessionEncryption();

    expect(isEncryptionAvailable()).toBe(true);
    await expect(decryptString(sealed)).resolves.toBe('secret');
  });

  it('round-trips under a key it is given, and never seals the same text twice the same', async () => {
    const { decryptString, encryptString, initEncryption } = await import('../encryption');

    await initEncryption(btoa(String.fromCharCode(...new Uint8Array(32).fill(7))));
    const first = await encryptString('secret');
    const second = await encryptString('secret');

    expect(first).not.toBe(second);
    await expect(decryptString(second)).resolves.toBe('secret');
  });
});

describe('persistent encryption', () => {
  const KEY_STORAGE = 'sic-persistent-key';
  const LEGACY_KEY_STORAGE = 'sic-ek';

  /** Seals `text` the way the app did while it kept the key in localStorage, and leaves that key there */
  const sealUnderLegacyKey = async (text: string): Promise<string> => {
    const rawKey = crypto.getRandomValues(new Uint8Array(32));
    localStorage.setItem(LEGACY_KEY_STORAGE, btoa(String.fromCharCode(...rawKey)));
    const key = await crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    return sealBytes(key, text);
  };

  /** A fresh copy of the module, as after a page reload */
  const reload = async (): Promise<typeof import('../encryption')> => {
    vi.resetModules();
    return import('../encryption');
  };

  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    idb.clear();
    idbFailure.onGet = false;
    idbFailure.onSet = false;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates on first use a key nobody can read out, kept in IndexedDB', async () => {
    const { encryptPersistent, decryptPersistent } = await import('../encryption');

    const sealed = await encryptPersistent('password');

    const stored = idb.get(KEY_STORAGE);
    expect(stored).toBeInstanceOf(CryptoKey);
    expect((stored as CryptoKey).extractable).toBe(false);
    expect(localStorage.getItem(LEGACY_KEY_STORAGE)).toBeNull();
    await expect(decryptPersistent(sealed)).resolves.toBe('password');
  });

  it('opens after a reload what was sealed before it', async () => {
    const sealed = await (await import('../encryption')).encryptPersistent('password');

    const after = await reload();

    await expect(after.decryptPersistent(sealed)).resolves.toBe('password');
  });

  it('cannot open what was sealed under a key since lost', async () => {
    const sealed = await (await import('../encryption')).encryptPersistent('password');
    idb.clear();

    const after = await reload();

    await expect(after.decryptPersistent(sealed)).rejects.toThrow();
  });

  it('moves a key kept in localStorage into IndexedDB, still opening what it sealed', async () => {
    const sealed = await sealUnderLegacyKey('password');
    const { decryptPersistent } = await import('../encryption');

    await expect(decryptPersistent(sealed)).resolves.toBe('password');
    expect(localStorage.getItem(LEGACY_KEY_STORAGE)).toBeNull();
    expect((idb.get(KEY_STORAGE) as CryptoKey).extractable).toBe(false);
    await expect((await reload()).decryptPersistent(sealed)).resolves.toBe('password');
  });

  it('keeps using a key in localStorage it could not move, so saved passwords still open', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sealed = await sealUnderLegacyKey('password');
    idbFailure.onSet = true;
    const { decryptPersistent } = await import('../encryption');

    await expect(decryptPersistent(sealed)).resolves.toBe('password');
    expect(localStorage.getItem(LEGACY_KEY_STORAGE)).not.toBeNull();
  });

  it.each([
    ['not base64', '%%% not a key %%%'],
    ['of the wrong length', btoa('too short')],
  ])('replaces a key in localStorage %s, so saving works again', async (_case, damaged) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem(LEGACY_KEY_STORAGE, damaged);
    const { encryptPersistent, decryptPersistent } = await import('../encryption');

    const sealed = await encryptPersistent('password');

    expect(localStorage.getItem(LEGACY_KEY_STORAGE)).toBeNull();
    await expect(decryptPersistent(sealed)).resolves.toBe('password');
  });

  it('refuses to seal under a key it cannot keep, rather than save a password no reload can open', async () => {
    idbFailure.onSet = true;
    const { encryptPersistent } = await import('../encryption');

    await expect(encryptPersistent('password')).rejects.toThrow();
  });

  it('does not replace the key when IndexedDB cannot be read, and uses it once it can', async () => {
    const sealed = await (await import('../encryption')).encryptPersistent('password');
    idbFailure.onGet = true;
    const after = await reload();

    await expect(after.decryptPersistent(sealed)).rejects.toThrow();
    idbFailure.onGet = false;

    await expect(after.decryptPersistent(sealed)).resolves.toBe('password');
  });

  it('settles on one key when several callers at once find none', async () => {
    const { encryptPersistent } = await import('../encryption');

    const sealed = await Promise.all([encryptPersistent('a'), encryptPersistent('b'), encryptPersistent('c')]);

    const { decryptPersistent } = await reload();
    await expect(Promise.all(sealed.map((one) => decryptPersistent(one)))).resolves.toEqual(['a', 'b', 'c']);
  });
});
