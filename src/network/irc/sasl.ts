// https://ircv3.net/specs/extensions/sasl-3.1.html, https://ircv3.net/specs/extensions/sasl-3.2.html

import { encryptString, decryptString, isEncryptionAvailable, initSessionEncryption } from '@/network/encryption';
import { parseSaslMechanisms } from '@/network/irc/capabilities';
import { createScramClient, ScramError, type ScramClient } from '@/network/irc/scram';
import { defineSessionState } from '@/network/irc/session';

export type SaslMechanism = 'PLAIN' | 'EXTERNAL' | 'SCRAM-SHA-256';

/** Lines to send back, or why the exchange stops */
export type SaslAnswer =
  | { kind: 'respond'; lines: string[] }
  | { kind: 'abort'; reason: 'noCredentials' | 'unexpected' | 'serverNotVerified' };

/** AUTHENTICATE payloads come in chunks of this size; a shorter one (or "+") ends the payload */
const SASL_CHUNK_SIZE = 400;

export type SaslState = 'none' | 'requested' | 'authenticating' | 'success' | 'failed';

interface SaslLogin {
  state: SaslState;
  mechanism: SaslMechanism;
  /** PLAIN was tried after SCRAM failed on this connection: it gets no second fallback */
  hasFallenBackToPlain: boolean;
  scramClient: ScramClient | undefined;
  /** The server's AUTHENTICATE chunks received so far */
  receivedPayload: string;
  authenticatedAccount: string | null;
  /** NickServ IDENTIFY went out on this connection, as SASL's fallback or by the user */
  identifySent: boolean;
}

/** Moves on with every new exchange and session, so an answer computed for an earlier one is dropped */
let exchange = 0;

const login = defineSessionState<SaslLogin>(
  () => ({
    state: 'none',
    mechanism: 'PLAIN',
    hasFallenBackToPlain: false,
    scramClient: undefined,
    receivedPayload: '',
    authenticatedAccount: null,
    identifySent: false,
  }),
  () => {
    exchange += 1;
  },
);

let saslAccount: string | null = null;
let saslPassword: string | null = null;

/** Encrypted copy of the credentials, kept for every reconnect until the session ends */
let sessionCredentials: { account: string; password: string } | null = null;
// The encryption of the newest credentials; restoring waits for it
let pendingSave: Promise<void> | null = null;
/** Moves on whenever the credentials change or are forgotten, so an older encryption can't land late */
let credentialsVersion = 0;

export const getSaslState = (): SaslState => login().state;

export const setSaslState = (state: SaslState): void => {
  login().state = state;

  // Plaintext leaves memory once SASL completes; the encrypted copy stays for reconnects
  if (state === 'success' || state === 'failed') {
    saslAccount = null;
    saslPassword = null;
    login().scramClient = undefined;
  }
};

export const getSaslMechanism = (): SaslMechanism => login().mechanism;

export const chooseSaslMechanism = (advertised: string | undefined): 'SCRAM-SHA-256' | 'PLAIN' =>
  parseSaslMechanisms(advertised ?? '').includes('SCRAM-SHA-256') ? 'SCRAM-SHA-256' : 'PLAIN';

/** Starts an exchange with the best mechanism the server offers; PLAIN once SCRAM has failed on this connection */
export const beginSaslExchange = (advertised: string | undefined): SaslMechanism => {
  const current = login();
  current.mechanism = current.hasFallenBackToPlain ? 'PLAIN' : chooseSaslMechanism(advertised);
  current.state = 'requested';
  current.scramClient = undefined;
  current.receivedPayload = '';
  exchange += 1;
  return current.mechanism;
};

/** A SCRAM login the server refused can still go through with PLAIN, once (accounts without SCRAM credentials) */
export const canFallBackToPlain = (): boolean => login().mechanism === 'SCRAM-SHA-256' && !login().hasFallenBackToPlain && isSaslInProgress();

export const fallBackToPlain = (): SaslMechanism => {
  login().hasFallenBackToPlain = true;
  return beginSaslExchange(undefined);
};

export const getSaslExchange = (): number => exchange;

/** The whole payload once its last chunk is in, undefined while more are to come */
export const collectSaslChunk = (chunk: string): string | undefined => {
  const current = login();
  if (chunk.length === SASL_CHUNK_SIZE) {
    current.receivedPayload += chunk;
    return undefined;
  }
  const payload = chunk === '+' && current.receivedPayload !== '' ? current.receivedPayload : current.receivedPayload + chunk;
  current.receivedPayload = '';
  return payload;
};

export const getAuthenticatedAccount = (): string | null => login().authenticatedAccount;

export const setAuthenticatedAccount = (account: string | null): void => {
  login().authenticatedAccount = account;
};

/** Also keeps an encrypted copy for the reconnects of this session. */
export const setSaslCredentials = (account: string, password: string): void => {
  saslAccount = account;
  saslPassword = password;
  credentialsVersion += 1;
  pendingSave = keepForSession(account, password, credentialsVersion).catch((error: unknown) => {
    console.error('Failed to keep credentials for reconnects:', error);
  });
};

const keepForSession = async (account: string, password: string, version: number): Promise<void> => {
  if (!isEncryptionAvailable()) {
    await initSessionEncryption();
  }
  const encrypted = { account: await encryptString(account), password: await encryptString(password) };
  if (version === credentialsVersion) {
    sessionCredentials = encrypted;
  }
};

export const clearSaslCredentials = (): void => {
  saslAccount = null;
  saslPassword = null;
};

export const markIdentifySent = (): void => {
  login().identifySent = true;
};

export const isIdentifySent = (): boolean => login().identifySent;

export const getSaslAccount = (): string | null => saslAccount;

export const getSaslPassword = (): string | null => saslPassword;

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
    const scramClient = createScramClient(saslAccount, saslPassword);
    login().scramClient = scramClient;
    return respondWith(scramClient.clientFirst);
  }
  const { scramClient } = login();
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
  const { state } = login();
  return state === 'requested' || state === 'authenticating';
};

export const isSaslComplete = (): boolean => {
  const { state } = login();
  return state === 'success' || state === 'failed';
};

/** Puts the session's credentials back in memory for a new connection; false when there are none. */
export const restoreSaslCredentials = async (): Promise<boolean> => {
  await pendingSave;
  if (sessionCredentials === null || !isEncryptionAvailable()) {
    return false;
  }
  try {
    saslAccount = await decryptString(sessionCredentials.account);
    saslPassword = await decryptString(sessionCredentials.password);
    return true;
  } catch (err) {
    console.error('Failed to restore credentials:', err);
    return false;
  }
};

/** The user left the network, or reconnecting gave up: no copy of the credentials is kept. */
export const forgetSessionCredentials = (): void => {
  clearSaslCredentials();
  credentialsVersion += 1;
  sessionCredentials = null;
  pendingSave = null;
};

export const getNickServFallbackCredentials = (): { account: string; password: string } | null => {
  if (login().state !== 'success' && saslAccount && saslPassword) {
    return { account: saslAccount, password: saslPassword };
  }
  return null;
};
