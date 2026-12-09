// https://datatracker.ietf.org/doc/html/rfc5802, https://datatracker.ietf.org/doc/html/rfc7677

/** RFC 7677's floor: fewer rounds make a captured exchange cheap to brute-force */
export const SCRAM_MIN_ITERATIONS = 4096;

const NONCE_BYTES = 24;
const KEY_BITS = 256;
/** No channel binding, no authorization identity */
const GS2_HEADER = 'n,,';
const CHANNEL_BINDING = btoa(GS2_HEADER);

/** The server's side of the exchange can't be trusted: the login stops, with no fallback */
export class ScramError extends Error {}

export interface ScramClient {
  /** The client-first message, as text */
  clientFirst: string;
  /** The client-final message (with the proof) answering the server-first message */
  respond: (serverFirst: string) => Promise<string>;
  /** Whether the server-final message proves the server knows the account */
  verify: (serverFinal: string) => boolean;
}

export const escapeScramUsername = (username: string): string => username.replaceAll('=', '=3D').replaceAll(',', '=2C');

const encoder = new TextEncoder();

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCodePoint(...bytes));

const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => {
  try {
    return Uint8Array.from(atob(text), (character) => character.codePointAt(0) ?? 0);
  } catch {
    throw new ScramError('Malformed base64 from the server');
  }
};

const randomNonce = (): string => toBase64(crypto.getRandomValues(new Uint8Array(NONCE_BYTES)));

/** "a=1,b=2": each attribute's value runs to the next comma, and may itself contain "=" */
const parseAttributes = (message: string): Map<string, string> =>
  new Map(message.split(',').map((attribute) => [attribute.slice(0, 1), attribute.slice(2)]));

const hmac = async (key: Uint8Array<ArrayBuffer>, data: string): Promise<Uint8Array<ArrayBuffer>> => {
  const hmacKey = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, encoder.encode(data)));
};

const sha256 = async (data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', data));

const saltPassword = async (password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array<ArrayBuffer>> => {
  // NFKC stands in for SASLprep, which browsers don't offer
  const key = await crypto.subtle.importKey('raw', encoder.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, KEY_BITS));
};

const xor = (a: Uint8Array, b: Uint8Array): Uint8Array => a.map((byte, index) => byte ^ (b[index] ?? 0));

/** Takes as long whatever the first difference, so the comparison leaks nothing */
const bytesEqual = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) {
    return false;
  }
  return a.reduce((difference, byte, index) => difference | (byte ^ (b[index] ?? 0)), 0) === 0;
};

interface ServerFirst {
  nonce: string;
  salt: Uint8Array<ArrayBuffer>;
  iterations: number;
}

const parseServerFirst = (serverFirst: string, clientNonce: string): ServerFirst => {
  const attributes = parseAttributes(serverFirst);
  if (attributes.has('m')) {
    throw new ScramError('The server requires an extension');
  }
  const nonce = attributes.get('r');
  const salt = attributes.get('s');
  const iterations = Number(attributes.get('i'));
  if (nonce === undefined || !nonce.startsWith(clientNonce) || nonce === clientNonce) {
    throw new ScramError('The server nonce does not extend ours');
  }
  if (salt === undefined || salt === '') {
    throw new ScramError('No salt from the server');
  }
  if (!Number.isInteger(iterations) || iterations < SCRAM_MIN_ITERATIONS) {
    throw new ScramError(`Too few iterations: ${attributes.get('i')}`);
  }
  return { nonce, salt: fromBase64(salt), iterations };
};

export const createScramClient = (username: string, password: string, nonce = randomNonce()): ScramClient => {
  const clientFirstBare = `n=${escapeScramUsername(username)},r=${nonce}`;
  let expectedServerSignature: Uint8Array | undefined;

  return {
    clientFirst: `${GS2_HEADER}${clientFirstBare}`,

    respond: async (serverFirst) => {
      const server = parseServerFirst(serverFirst, nonce);
      const saltedPassword = await saltPassword(password, server.salt, server.iterations);
      const clientKey = await hmac(saltedPassword, 'Client Key');
      const clientFinalWithoutProof = `c=${CHANNEL_BINDING},r=${server.nonce}`;
      const authMessage = `${clientFirstBare},${serverFirst},${clientFinalWithoutProof}`;
      const clientSignature = await hmac(await sha256(clientKey), authMessage);
      expectedServerSignature = await hmac(await hmac(saltedPassword, 'Server Key'), authMessage);
      return `${clientFinalWithoutProof},p=${toBase64(xor(clientKey, clientSignature))}`;
    },

    verify: (serverFinal) => {
      const signature = parseAttributes(serverFinal).get('v');
      if (expectedServerSignature === undefined || signature === undefined) {
        return false;
      }
      try {
        return bytesEqual(fromBase64(signature), expectedServerSignature);
      } catch {
        return false;
      }
    },
  };
};
