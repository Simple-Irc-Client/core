import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { createScramClient, escapeScramUsername, ScramError } from '../scram';

// RFC 7677, section 3
const RFC_NONCE = 'rOprNGfwEbeRWgbNEkqO';
const RFC_SERVER_FIRST = 'r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096';
const RFC_CLIENT_FINAL = 'c=biws,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,p=dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=';
const RFC_SERVER_FINAL = 'v=6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=';

const rfcClient = () => createScramClient('user', 'pencil', RFC_NONCE);

const unescape = (escaped: string): string => escaped.replaceAll('=2C', ',').replaceAll('=3D', '=');

describe('SCRAM-SHA-256 client', () => {
  it('computes the RFC 7677 exchange', async () => {
    const client = rfcClient();

    expect(client.clientFirst).toBe(`n,,n=user,r=${RFC_NONCE}`);
    await expect(client.respond(RFC_SERVER_FIRST)).resolves.toBe(RFC_CLIENT_FINAL);
    expect(client.verify(RFC_SERVER_FINAL)).toBe(true);
  });

  it('rejects a server signature that does not match', async () => {
    const client = rfcClient();
    await client.respond(RFC_SERVER_FIRST);

    expect(client.verify('v=AAAA')).toBe(false);
    expect(client.verify('e=invalid-proof')).toBe(false);
  });

  it('refuses a server nonce that does not extend ours', async () => {
    await expect(rfcClient().respond('r=someoneElse123,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096')).rejects.toBeInstanceOf(ScramError);
  });

  it('refuses fewer than 4096 iterations', async () => {
    await expect(rfcClient().respond(`r=${RFC_NONCE}abc,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4095`)).rejects.toBeInstanceOf(ScramError);
  });

  it('refuses a mandatory extension', async () => {
    await expect(rfcClient().respond(`m=x,r=${RFC_NONCE}abc,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096`)).rejects.toBeInstanceOf(ScramError);
  });

  it('refuses a server-first message without salt or iteration count', async () => {
    await expect(rfcClient().respond(`r=${RFC_NONCE}abc,i=4096`)).rejects.toBeInstanceOf(ScramError);
    await expect(rfcClient().respond(`r=${RFC_NONCE}abc,s=W22ZaJ0SNY7soEsUEjb6gQ==`)).rejects.toBeInstanceOf(ScramError);
  });

  it('verifies nothing before the proof went out', () => {
    expect(rfcClient().verify(RFC_SERVER_FINAL)).toBe(false);
  });

  it('uses a fresh nonce for every login', () => {
    expect(createScramClient('user', 'pencil').clientFirst).not.toBe(createScramClient('user', 'pencil').clientFirst);
  });

  it('escapes = and , in the username', () => {
    fc.assert(fc.property(fc.string(), (username) => {
      const escaped = escapeScramUsername(username);
      expect(escaped).not.toContain(',');
      expect(unescape(escaped)).toBe(username);
    }));
  });
});
