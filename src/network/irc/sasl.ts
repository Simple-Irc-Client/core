// https://ircv3.net/specs/extensions/sasl-3.1.html, https://ircv3.net/specs/extensions/sasl-3.2.html

import { encryptString, decryptString, isEncryptionAvailable, initSessionEncryption } from '@/network/encryption';
import { parseSaslMechanisms } from '@/network/irc/capabilities';
import { createScramClient, ScramError, type ScramClient } from '@/network/irc/scram';

export type SaslMechanism = 'PLAIN' | 'EXTERNAL' | 'SCRAM-SHA-256';

/** Lines to send back, or why the exchange stops */
export type SaslAnswer =
  | { kind: 'respond'; lines: string[] }
  | { kind: 'abort'; reason: 'noCredentials' | 'unexpected' | 'serverNotVerified' };

/** AUTHENTICATE payloads come in chunks of this size; a shorter one (or "+") ends the payload */
const SASL_CHUNK_SIZE = 400;

export type SaslState = 'none' | 'requested' | 'authenticating' | 'success' | 'failed';

let saslState: SaslState = 'none';
let saslMechanism: SaslMechanism = 'PLAIN';
/** PLAIN was tried after SCRAM failed on this connection: it gets no second fallback */
let hasFallenBackToPlain = false;
let scramClient: ScramClient | undefined;
/** The server's AUTHENTICATE chunks received so far */
let receivedPayload = '';
/** Moves on with every new exchange, so an answer computed for an earlier one is dropped */
let exchange = 0;
let saslAccount: string | null = null;
let saslPassword: string | null = null;
let authenticatedAccount: string | null = null;
/** NickServ IDENTIFY went out on this connection, as SASL's fallback or by the user */
let identifySent = false;

let savedEncryptedAccount: string | null = null;
let savedEncryptedPassword: string | null = null;

// Tracks an in-flight save so restoreSaslCredentials can await it
let pendingSave: Promise<void> | null = null;

export const getSaslState = (): SaslState => saslState;

export const setSaslState = (state: SaslState): void => {
  saslState = state;

  // Plaintext leaves memory once SASL completes; the encrypted copy survives for reconnects
  if (state === 'success' || state === 'failed') {
    saslAccount = null;
    saslPassword = null;
    scramClient = undefined;
  }
};

export const getSaslMechanism = (): SaslMechanism => saslMechanism;

export const chooseSaslMechanism = (advertised: string | undefined): 'SCRAM-SHA-256' | 'PLAIN' =>
  parseSaslMechanisms(advertised ?? '').includes('SCRAM-SHA-256') ? 'SCRAM-SHA-256' : 'PLAIN';

/** Starts an exchange with the best mechanism the server offers; PLAIN once SCRAM has failed on this connection */
export const beginSaslExchange = (advertised: string | undefined): SaslMechanism => {
  saslMechanism = hasFallenBackToPlain ? 'PLAIN' : chooseSaslMechanism(advertised);
  saslState = 'requested';
  scramClient = undefined;
  receivedPayload = '';
  exchange += 1;
  return saslMechanism;
};

/** A SCRAM login the server refused can still go through with PLAIN, once (accounts without SCRAM credentials) */
export const canFallBackToPlain = (): boolean => saslMechanism === 'SCRAM-SHA-256' && !hasFallenBackToPlain && isSaslInProgress();

export const fallBackToPlain = (): SaslMechanism => {
  hasFallenBackToPlain = true;
  return beginSaslExchange(undefined);
};

export const getSaslExchange = (): number => exchange;

/** The whole payload once its last chunk is in, undefined while more are to come */
export const collectSaslChunk = (chunk: string): string | undefined => {
  if (chunk.length === SASL_CHUNK_SIZE) {
    receivedPayload += chunk;
    return undefined;
  }
  const payload = chunk === '+' && receivedPayload !== '' ? receivedPayload : receivedPayload + chunk;
  receivedPayload = '';
  return payload;
};

export const getAuthenticatedAccount = (): string | null => authenticatedAccount;

export const setAuthenticatedAccount = (account: string | null): void => {
  authenticatedAccount = account;
};

export const setSaslCredentials = (account: string, password: string): void => {
  saslAccount = account;
  saslPassword = password;
};

export const clearSaslCredentials = (): void => {
  saslAccount = null;
  saslPassword = null;
};

export const markIdentifySent = (): void => {
  identifySent = true;
};

export const isIdentifySent = (): boolean => identifySent;

export const getSaslAccount = (): string | null => saslAccount;

export const getSaslPassword = (): string | null => saslPassword;

export const resetSaslState = (): void => {
  saslState = 'none';
  saslMechanism = 'PLAIN';
  hasFallenBackToPlain = false;
  scramClient = undefined;
  receivedPayload = '';
  exchange += 1;
  authenticatedAccount = null;
  identifySent = false;
  // Credentials are kept for reconnect
};

/** SASL sends text as UTF-8; btoa alone takes only Latin-1 */
const encodeBase64Utf8 = (text: string): string => btoa(String.fromCodePoint(...new TextEncoder().encode(text)));

/** base64(authzid NUL authcid NUL password) */
export const encodeSaslPlain = (account: string, password: string, authzid = ''): string => {
  return encodeBase64Utf8(`${authzid}\0${account}\0${password}`);
};

/** 400-byte AUTHENTICATE chunks, leaving room under the 512-byte line limit. */
export const chunkSaslPayload = (payload: string): string[] => {
  const chunks: string[] = [];
  const chunkSize = 400;

  for (let i = 0; i < payload.length; i += chunkSize) {
    chunks.push(payload.substring(i, i + chunkSize));
  }

  // A trailing '+' ends a payload that's empty or a multiple of 400
  if (payload.length === 0 || payload.length % chunkSize === 0) {
    chunks.push('+');
  }

  return chunks;
};

const decodeBase64Utf8 = (base64: string): string => new TextDecoder().decode(Uint8Array.from(atob(base64), (character) => character.codePointAt(0) ?? 0));

const respondWith = (text: string): SaslAnswer => ({ kind: 'respond', lines: chunkSaslPayload(encodeBase64Utf8(text)) });

const answerPlain = (challenge: string): SaslAnswer => {
  if (challenge !== '+') {
    return { kind: 'abort', reason: 'unexpected' };
  }
  if (!saslAccount || !saslPassword) {
    return { kind: 'abort', reason: 'noCredentials' };
  }
  return { kind: 'respond', lines: chunkSaslPayload(encodeSaslPlain(saslAccount, saslPassword)) };
};

/** client-first on "+", the proof on server-first, an empty response once server-final proves the server */
const answerScram = async (challenge: string): Promise<SaslAnswer> => {
  if (challenge === '+') {
    if (!saslAccount || !saslPassword) {
      return { kind: 'abort', reason: 'noCredentials' };
    }
    scramClient = createScramClient(saslAccount, saslPassword);
    return respondWith(scramClient.clientFirst);
  }
  if (scramClient === undefined) {
    return { kind: 'abort', reason: 'unexpected' };
  }
  try {
    const message = decodeBase64Utf8(challenge);
    if (message.startsWith('v=') || message.startsWith('e=')) {
      return scramClient.verify(message) ? { kind: 'respond', lines: ['+'] } : { kind: 'abort', reason: 'serverNotVerified' };
    }
    return respondWith(await scramClient.respond(message));
  } catch (error) {
    if (error instanceof ScramError || error instanceof DOMException) {
      return { kind: 'abort', reason: 'serverNotVerified' };
    }
    throw error;
  }
};

/** The answer to the server's whole AUTHENTICATE payload, for the mechanism being used */
export const handleSaslChallenge = async (challenge: string, mechanism: SaslMechanism): Promise<SaslAnswer> => {
  switch (mechanism) {
    case 'PLAIN':
      return answerPlain(challenge);
    case 'SCRAM-SHA-256':
      return answerScram(challenge);
    default:
      return { kind: 'abort', reason: 'unexpected' };
  }
};

export const isSaslInProgress = (): boolean => {
  return saslState === 'requested' || saslState === 'authenticating';
};

export const isSaslComplete = (): boolean => {
  return saslState === 'success' || saslState === 'failed';
};

/** Tracks the in-flight save so restoreSaslCredentials can await it even when callers fire-and-forget. */
export const saveSaslCredentialsForReconnect = async (): Promise<void> => {
  // Captured before any await: setSaslState('success') may clear them meanwhile
  const account = saslAccount;
  const password = saslPassword;
  if (account && password) {
    const save = (async () => {
      if (!isEncryptionAvailable()) {
        await initSessionEncryption();
      }
      savedEncryptedAccount = await encryptString(account);
      savedEncryptedPassword = await encryptString(password);
    })();
    pendingSave = save;
    await save;
    pendingSave = null;
  }
};

export const restoreSaslCredentials = async (): Promise<boolean> => {
  if (pendingSave) {
    await pendingSave;
  }
  if (savedEncryptedAccount && savedEncryptedPassword && isEncryptionAvailable()) {
    try {
      saslAccount = await decryptString(savedEncryptedAccount);
      saslPassword = await decryptString(savedEncryptedPassword);
      return true;
    } catch (err) {
      console.error('Failed to restore credentials:', err);
      return false;
    }
  }
  return false;
};

export const clearSavedCredentials = (): void => {
  savedEncryptedAccount = null;
  savedEncryptedPassword = null;
};

export const getNickServFallbackCredentials = (): { account: string; password: string } | null => {
  if (saslState !== 'success' && saslAccount && saslPassword) {
    return { account: saslAccount, password: saslPassword };
  }
  return null;
};
