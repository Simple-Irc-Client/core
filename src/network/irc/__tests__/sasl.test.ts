import { describe, it, expect, beforeEach, vi } from 'vitest';

// Mock encryption module before importing sasl
const mockIsEncryptionAvailable = vi.fn().mockReturnValue(true);
const mockInitSessionEncryption = vi.fn().mockResolvedValue(undefined);
const mockEncryptString = vi.fn().mockImplementation((str: string) => Promise.resolve(`encrypted:${str}`));
const mockDecryptString = vi.fn().mockImplementation((str: string) => Promise.resolve(str.replace('encrypted:', '')));

vi.mock('@/network/encryption', () => ({
  isEncryptionAvailable: () => mockIsEncryptionAvailable(),
  initSessionEncryption: () => mockInitSessionEncryption(),
  encryptString: (str: string) => mockEncryptString(str),
  decryptString: (str: string) => mockDecryptString(str),
}));

import {
  encodeSaslPlain,
  chunkSaslPayload,
  handleSaslChallenge,
  getSaslState,
  setSaslState,
  setSaslCredentials,
  clearSaslCredentials,
  getSaslAccount,
  getSaslPassword,
  getAuthenticatedAccount,
  setAuthenticatedAccount,
  resetSaslState,
  isSaslInProgress,
  isSaslComplete,
  getNickServFallbackCredentials,
  restoreSaslCredentials,
  forgetSessionCredentials,
  isIdentifySent,
  markIdentifySent,
  beginSaslExchange,
  canFallBackToPlain,
  chooseSaslMechanism,
  collectSaslChunk,
  fallBackToPlain,
} from '../sasl';

describe('sasl', () => {
  beforeEach(() => {
    resetSaslState();
    forgetSessionCredentials();
    mockIsEncryptionAvailable.mockReturnValue(true);
    mockInitSessionEncryption.mockClear();
    mockEncryptString.mockClear().mockImplementation((str: string) => Promise.resolve(`encrypted:${str}`));
    mockDecryptString.mockClear().mockImplementation((str: string) => Promise.resolve(str.replace('encrypted:', '')));
  });

  describe('encodeSaslPlain', () => {
    it('should encode credentials correctly', () => {
      // PLAIN format: [authzid] NUL authcid NUL passwd
      // Base64 of "\0testuser\0testpass"
      const encoded = encodeSaslPlain('testuser', 'testpass');

      // Decode to verify
      const decoded = atob(encoded);
      expect(decoded).toBe('\0testuser\0testpass');
    });

    it('should handle special characters', () => {
      const encoded = encodeSaslPlain('user@example.com', 'p@ss!word#123');
      const decoded = atob(encoded);
      expect(decoded).toBe('\0user@example.com\0p@ss!word#123');
    });

    it('should support authzid', () => {
      const encoded = encodeSaslPlain('authcid', 'password', 'authzid');
      const decoded = atob(encoded);
      expect(decoded).toBe('authzid\0authcid\0password');
    });

    it.each(['zażółć gęślą jaźń', 'ó', '🔑'])('should send the password %s as UTF-8', (password) => {
      const encoded = encodeSaslPlain('user', password);

      const bytes = Uint8Array.from(atob(encoded), (character) => character.codePointAt(0) ?? 0);
      expect(new TextDecoder().decode(bytes)).toBe(`\0user\0${password}`);
    });

    it('should handle empty authzid by default', () => {
      const encoded = encodeSaslPlain('user', 'pass');
      const decoded = atob(encoded);
      expect(decoded.startsWith('\0')).toBe(true);
    });
  });

  describe('chunkSaslPayload', () => {
    it('should not chunk small payloads', () => {
      const payload = btoa('small');
      const chunks = chunkSaslPayload(payload);
      expect(chunks).toEqual([payload]);
    });

    it('should chunk large payloads at 400 bytes', () => {
      // Create a payload larger than 400 bytes
      const largeString = 'a'.repeat(500);
      const chunks = chunkSaslPayload(largeString);

      expect(chunks.length).toBe(2);
      expect(chunks[0]?.length).toBe(400);
      expect(chunks[1]?.length).toBe(100);
    });

    it('should add + when payload is exactly divisible by 400', () => {
      const exactPayload = 'a'.repeat(400);
      const chunks = chunkSaslPayload(exactPayload);

      expect(chunks.length).toBe(2);
      expect(chunks[0]).toBe(exactPayload);
      expect(chunks[1]).toBe('+');
    });

    it('should handle empty payload', () => {
      const chunks = chunkSaslPayload('');
      expect(chunks).toEqual(['+']);
    });
  });

  describe('credentials management', () => {
    it('should store and retrieve credentials', () => {
      setSaslCredentials('myaccount', 'mypassword');

      expect(getSaslAccount()).toBe('myaccount');
      expect(getSaslPassword()).toBe('mypassword');
    });

    it('should clear credentials', () => {
      setSaslCredentials('account', 'password');
      clearSaslCredentials();

      expect(getSaslAccount()).toBeNull();
      expect(getSaslPassword()).toBeNull();
    });

    it('should clear plaintext credentials when SASL succeeds', () => {
      setSaslCredentials('account', 'password');
      setSaslState('success');

      expect(getSaslAccount()).toBeNull();
      expect(getSaslPassword()).toBeNull();
    });

    it('should clear plaintext credentials when SASL fails', () => {
      setSaslCredentials('account', 'password');
      setSaslState('failed');

      expect(getSaslAccount()).toBeNull();
      expect(getSaslPassword()).toBeNull();
    });
  });

  describe('SASL state management', () => {
    it('should track state transitions', () => {
      expect(getSaslState()).toBe('none');

      setSaslState('requested');
      expect(getSaslState()).toBe('requested');

      setSaslState('authenticating');
      expect(getSaslState()).toBe('authenticating');

      setSaslState('success');
      expect(getSaslState()).toBe('success');
    });

    it('should track authenticated account', () => {
      expect(getAuthenticatedAccount()).toBeNull();

      setAuthenticatedAccount('myaccount');
      expect(getAuthenticatedAccount()).toBe('myaccount');

      setAuthenticatedAccount(null);
      expect(getAuthenticatedAccount()).toBeNull();
    });

    it('should reset state correctly', () => {
      setSaslState('success');
      setAuthenticatedAccount('account');
      markIdentifySent();

      resetSaslState();

      expect(getSaslState()).toBe('none');
      expect(getAuthenticatedAccount()).toBeNull();
      expect(isIdentifySent()).toBe(false);
    });

    it('should remember an IDENTIFY sent on this connection', () => {
      expect(isIdentifySent()).toBe(false);

      markIdentifySent();

      expect(isIdentifySent()).toBe(true);
    });
  });

  describe('isSaslInProgress', () => {
    it('should return true when requested', () => {
      setSaslState('requested');
      expect(isSaslInProgress()).toBe(true);
    });

    it('should return true when authenticating', () => {
      setSaslState('authenticating');
      expect(isSaslInProgress()).toBe(true);
    });

    it('should return false for other states', () => {
      expect(isSaslInProgress()).toBe(false);

      setSaslState('success');
      expect(isSaslInProgress()).toBe(false);

      setSaslState('failed');
      expect(isSaslInProgress()).toBe(false);
    });
  });

  describe('isSaslComplete', () => {
    it('should return true when success', () => {
      setSaslState('success');
      expect(isSaslComplete()).toBe(true);
    });

    it('should return true when failed', () => {
      setSaslState('failed');
      expect(isSaslComplete()).toBe(true);
    });

    it('should return false for other states', () => {
      expect(isSaslComplete()).toBe(false);

      setSaslState('requested');
      expect(isSaslComplete()).toBe(false);

      setSaslState('authenticating');
      expect(isSaslComplete()).toBe(false);
    });
  });

  describe('handleSaslChallenge', () => {
    it('should return credentials for PLAIN mechanism with + challenge', async () => {
      setSaslCredentials('testuser', 'testpass');

      const answer = await handleSaslChallenge('+', 'PLAIN');

      expect(answer).toEqual({ kind: 'respond', lines: [btoa('\0testuser\0testpass')] });
    });

    it('should abort when no credentials stored', async () => {
      await expect(handleSaslChallenge('+', 'PLAIN')).resolves.toEqual({ kind: 'abort', reason: 'noCredentials' });
    });

    it('should abort for a mechanism it does not speak', async () => {
      setSaslCredentials('user', 'pass');

      await expect(handleSaslChallenge('+', 'EXTERNAL')).resolves.toEqual({ kind: 'abort', reason: 'unexpected' });
    });

    it('should abort for non-+ challenge in PLAIN', async () => {
      setSaslCredentials('user', 'pass');

      await expect(handleSaslChallenge('some-challenge', 'PLAIN')).resolves.toEqual({ kind: 'abort', reason: 'unexpected' });
    });

    it('should start SCRAM with the client-first message', async () => {
      setSaslCredentials('user', 'pencil');

      const answer = await handleSaslChallenge('+', 'SCRAM-SHA-256');

      expect(answer.kind).toBe('respond');
      expect(answer.kind === 'respond' && atob(answer.lines[0] ?? '')).toMatch(/^n,,n=user,r=\S+$/);
    });

    it('should abort SCRAM when a server-first message comes before the client-first', async () => {
      setSaslCredentials('user', 'pencil');

      await expect(handleSaslChallenge(btoa('r=abc,s=c2FsdA==,i=4096'), 'SCRAM-SHA-256')).resolves.toEqual({ kind: 'abort', reason: 'unexpected' });
    });
  });

  describe('choosing the mechanism', () => {
    it('should choose SCRAM-SHA-256 when listed', () => {
      expect(chooseSaslMechanism('PLAIN,EXTERNAL,SCRAM-SHA-256')).toBe('SCRAM-SHA-256');
    });

    it('should choose PLAIN when SCRAM is not listed', () => {
      expect(chooseSaslMechanism('PLAIN,EXTERNAL')).toBe('PLAIN');
    });

    it.each([undefined, ''])('should choose PLAIN when the server lists none (%s)', (advertised) => {
      expect(chooseSaslMechanism(advertised)).toBe('PLAIN');
    });

    it('should fall back to PLAIN only once per connection, and start with SCRAM again on the next one', () => {
      expect(beginSaslExchange('PLAIN,SCRAM-SHA-256')).toBe('SCRAM-SHA-256');
      expect(canFallBackToPlain()).toBe(true);

      expect(fallBackToPlain()).toBe('PLAIN');
      expect(canFallBackToPlain()).toBe(false);
      expect(beginSaslExchange('PLAIN,SCRAM-SHA-256')).toBe('PLAIN');

      resetSaslState();
      expect(beginSaslExchange('PLAIN,SCRAM-SHA-256')).toBe('SCRAM-SHA-256');
    });

    it('should not fall back from PLAIN', () => {
      beginSaslExchange('PLAIN');

      expect(canFallBackToPlain()).toBe(false);
    });
  });

  describe('collectSaslChunk', () => {
    it('should join a payload split into 400-byte chunks', () => {
      const first = 'a'.repeat(400);

      expect(collectSaslChunk(first)).toBeUndefined();
      expect(collectSaslChunk('bc')).toBe(`${first}bc`);
    });

    it('should end a payload of exactly 400 bytes on +', () => {
      const whole = 'a'.repeat(400);

      expect(collectSaslChunk(whole)).toBeUndefined();
      expect(collectSaslChunk('+')).toBe(whole);
    });

    it('should pass a lone + through', () => {
      expect(collectSaslChunk('+')).toBe('+');
    });
  });

  describe('credentials kept for reconnects', () => {
    it('should keep an encrypted copy as soon as they are given', async () => {
      setSaslCredentials('myaccount', 'mypassword');
      clearSaslCredentials();

      await expect(restoreSaslCredentials()).resolves.toBe(true);
      expect(mockEncryptString).toHaveBeenCalledWith('myaccount');
      expect(mockEncryptString).toHaveBeenCalledWith('mypassword');
    });

    it('should start session encryption when there is none yet', async () => {
      mockIsEncryptionAvailable.mockReturnValue(false);
      setSaslCredentials('account', 'password');

      await restoreSaslCredentials();

      expect(mockInitSessionEncryption).toHaveBeenCalled();
    });

    it('should survive the plaintext being wiped when SASL succeeds', async () => {
      setSaslCredentials('account', 'password');
      setSaslState('success');

      await expect(restoreSaslCredentials()).resolves.toBe(true);
      expect(getSaslAccount()).toBe('account');
      expect(getSaslPassword()).toBe('password');
    });

    it('should last for every reconnect of the session, not just the first', async () => {
      setSaslCredentials('user', 'pass');

      for (let reconnect = 0; reconnect < 3; reconnect++) {
        setSaslState('success');
        resetSaslState();
        await expect(restoreSaslCredentials()).resolves.toBe(true);
      }
      expect(getSaslAccount()).toBe('user');
      expect(getSaslPassword()).toBe('pass');
    });

    it('should wait for the copy still being encrypted', async () => {
      let resolveEncrypt!: (value: string) => void;
      mockEncryptString.mockImplementationOnce(() => new Promise<string>((resolve) => { resolveEncrypt = resolve; }));
      setSaslCredentials('stsUser', 'stsPass');
      clearSaslCredentials();

      const restoring = restoreSaslCredentials();
      resolveEncrypt('encrypted:stsUser');

      await expect(restoring).resolves.toBe(true);
      expect(getSaslAccount()).toBe('stsUser');
    });

    it('should keep the newest credentials when they change while the older ones are encrypted', async () => {
      let resolveEncrypt!: (value: string) => void;
      mockEncryptString.mockImplementationOnce(() => new Promise<string>((resolve) => { resolveEncrypt = resolve; }));
      setSaslCredentials('old', 'oldpass');
      setSaslCredentials('new', 'newpass');
      resolveEncrypt('encrypted:old');

      await restoreSaslCredentials();

      expect(getSaslAccount()).toBe('new');
      expect(getSaslPassword()).toBe('newpass');
    });

    it('should report nothing to restore when none were given', async () => {
      await expect(restoreSaslCredentials()).resolves.toBe(false);
      expect(getSaslAccount()).toBeNull();
    });

    it('should report nothing to restore without encryption', async () => {
      setSaslCredentials('account', 'password');
      await restoreSaslCredentials();
      clearSaslCredentials();
      mockIsEncryptionAvailable.mockReturnValue(false);

      await expect(restoreSaslCredentials()).resolves.toBe(false);
    });

    it('should report nothing to restore when decryption fails', async () => {
      setSaslCredentials('account', 'password');
      await restoreSaslCredentials();
      clearSaslCredentials();
      mockDecryptString.mockRejectedValue(new Error('Decryption failed'));
      vi.spyOn(console, 'error').mockImplementation(() => {});

      await expect(restoreSaslCredentials()).resolves.toBe(false);
      expect(getSaslAccount()).toBeNull();
    });

    it('should report nothing to restore when encrypting the copy failed', async () => {
      mockEncryptString.mockRejectedValueOnce(new Error('no crypto'));
      vi.spyOn(console, 'error').mockImplementation(() => {});
      setSaslCredentials('account', 'password');
      clearSaslCredentials();

      await expect(restoreSaslCredentials()).resolves.toBe(false);
    });

    it('should forget both copies when the session ends', async () => {
      setSaslCredentials('account', 'password');

      forgetSessionCredentials();

      await expect(restoreSaslCredentials()).resolves.toBe(false);
      expect(getSaslAccount()).toBeNull();
      expect(getSaslPassword()).toBeNull();
    });

    it('should not let a copy still being encrypted come back after the session ended', async () => {
      let resolveEncrypt!: (value: string) => void;
      mockEncryptString.mockImplementationOnce(() => new Promise<string>((resolve) => { resolveEncrypt = resolve; }));
      setSaslCredentials('account', 'password');

      forgetSessionCredentials();
      resolveEncrypt('encrypted:account');

      await expect(restoreSaslCredentials()).resolves.toBe(false);
    });
  });

  describe('getNickServFallbackCredentials', () => {
    it('should return credentials when SASL was not used', () => {
      setSaslCredentials('testaccount', 'testpassword');
      // SASL state is 'none' by default after reset

      const result = getNickServFallbackCredentials();

      expect(result).toEqual({ account: 'testaccount', password: 'testpassword' });
    });

    it('should return null when SASL failed (credentials cleared from memory)', () => {
      setSaslCredentials('testaccount', 'testpassword');
      setSaslState('failed');

      const result = getNickServFallbackCredentials();

      // Plaintext credentials are cleared when SASL completes (success or failed)
      expect(result).toBeNull();
    });

    it('should return null when SASL succeeded', () => {
      setSaslCredentials('testaccount', 'testpassword');
      setSaslState('success');

      const result = getNickServFallbackCredentials();

      expect(result).toBeNull();
    });

    it('should return null when no credentials are stored', () => {
      // No credentials set

      const result = getNickServFallbackCredentials();

      expect(result).toBeNull();
    });

    it('should return null when only account is set', () => {
      setSaslCredentials('testaccount', '');

      const result = getNickServFallbackCredentials();

      expect(result).toBeNull();
    });
  });
});
