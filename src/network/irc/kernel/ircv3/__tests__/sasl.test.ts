/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Kernel } from '@/network/irc/kernel';
import * as channelsFile from '@features/channels/store/channels';
import { DEBUG_CHANNEL, STATUS_CHANNEL } from '@/config/config';
import { setupKernelTest } from '@/network/irc/kernel/__tests__/fixtures';
import { clearBouncerBind } from '@/network/irc/bouncer';
import { markCapabilitiesAcknowledged, resetCapabilityState, startCapNegotiation } from '@/network/irc/capabilities';
import * as networkFile from '@/network/irc/network';
import * as settingsFile from '@features/settings/store/settings';
import * as scramFile from '@/network/irc/scram';
import i18next from '@/app/i18n';
import { beginSaslExchange, getSaslState, resetSaslState, setSaslCredentials } from '@/network/irc/sasl';
import { startSaslAuthentication } from '@/network/irc/kernel/ircv3/cap';

describe('kernel ircv3/sasl', () => {
  setupKernelTest();

  it('test raw 908 - SASL mechanisms', () => {
    const mockSetAddMessage = vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});

    const line = ':server.irc.net 908 sic-test PLAIN,EXTERNAL :are available SASL mechanisms';

    new Kernel({ type: 'raw', line }).handle();

    expect(mockSetAddMessage).toHaveBeenNthCalledWith(1, expect.objectContaining({ target: DEBUG_CHANNEL, message: `>> ${line}` }));
    expect(mockSetAddMessage).toHaveBeenNthCalledWith(2, expect.objectContaining({ target: STATUS_CHANNEL, message: expect.stringContaining('PLAIN') }));
    expect(mockSetAddMessage).toHaveBeenCalledTimes(2);
  });

  it('binds a bouncer connection to its network once logged in, before ending negotiation', () => {
    vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});
    vi.spyOn(settingsFile, 'getIsConnected').mockImplementation(() => false);
    vi.spyOn(settingsFile, 'getServer').mockImplementation(() => ({
      default: 0,
      encoding: 'utf8',
      network: 'bouncer',
      servers: ['bouncer.example.net'],
      bouncer: { account: 'alice', encryptedPassword: 'x', networkId: '1' },
    }));
    const send = vi.spyOn(networkFile, 'ircSendRawMessage').mockImplementation(() => {});
    clearBouncerBind();
    resetCapabilityState();
    startCapNegotiation();
    markCapabilitiesAcknowledged(['sasl', 'soju.im/bouncer-networks']);

    new Kernel({ type: 'raw', line: ':soju.test 903 * :SASL authentication successful' }).handle();

    const sent = send.mock.calls.map(([line]) => line);
    expect(sent).toEqual(['BOUNCER BIND 1', 'CAP END']);
  });

  describe('SCRAM-SHA-256', () => {
    // RFC 7677, section 3
    const RFC_NONCE = 'rOprNGfwEbeRWgbNEkqO';
    const SERVER_FIRST = btoa('r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096');
    const CLIENT_FINAL = btoa('c=biws,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,p=dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=');
    const SERVER_FINAL = btoa('v=6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=');
    const realCreateScramClient = scramFile.createScramClient;

    let sent: string[];
    let shown: string[];

    const handle = (line: string): void => {
      new Kernel({ type: 'raw', line }).handle();
    };

    const authenticate = (payload: string): void => {
      handle(`AUTHENTICATE ${payload}`);
    };

    beforeEach(() => {
      sent = [];
      shown = [];
      vi.spyOn(networkFile, 'ircSendRawMessage').mockImplementation((line) => {
        sent.push(line);
      });
      vi.spyOn(channelsFile, 'setAddMessage').mockImplementation((message) => {
        shown.push(message.message);
      });
      vi.spyOn(scramFile, 'createScramClient').mockImplementation((username, password) => realCreateScramClient(username, password, RFC_NONCE));
      resetCapabilityState();
      startCapNegotiation();
      resetSaslState();
      setSaslCredentials('user', 'pencil');
      markCapabilitiesAcknowledged(['sasl']);
    });

    const offer = (mechanisms: string): void => {
      handle(`:ergo.test CAP * LS :sasl=${mechanisms}`);
      sent = [];
    };

    it('starts with AUTHENTICATE SCRAM-SHA-256 when the server offers it', () => {
      offer('PLAIN,EXTERNAL,SCRAM-SHA-256');

      startSaslAuthentication();

      expect(sent).toEqual(['AUTHENTICATE SCRAM-SHA-256']);
    });

    it('starts with AUTHENTICATE PLAIN when the server lists no mechanisms', () => {
      offer('');

      startSaslAuthentication();

      expect(sent).toEqual(['AUTHENTICATE PLAIN']);
    });

    it('answers + with the client-first message, the server-first message with the proof, and server-final with +', async () => {
      beginSaslExchange('SCRAM-SHA-256');

      authenticate('+');
      await vi.waitFor(() => expect(sent).toEqual([`AUTHENTICATE ${btoa(`n,,n=user,r=${RFC_NONCE}`)}`]));

      authenticate(SERVER_FIRST);
      await vi.waitFor(() => expect(sent.at(-1)).toBe(`AUTHENTICATE ${CLIENT_FINAL}`));

      authenticate(SERVER_FINAL);
      await vi.waitFor(() => expect(sent.at(-1)).toBe('AUTHENTICATE +'));
      expect(getSaslState()).toBe('authenticating');
    });

    it('joins a server-first message split across 400-byte AUTHENTICATE lines', async () => {
      const longServerFirst = btoa(`r=${RFC_NONCE}${'x'.repeat(400)},s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096`);
      beginSaslExchange('SCRAM-SHA-256');
      authenticate('+');
      await vi.waitFor(() => expect(sent).toHaveLength(1));

      authenticate(longServerFirst.slice(0, 400));
      authenticate(longServerFirst.slice(400));

      // The answer is long too: it goes back in chunks of its own
      await vi.waitFor(() => expect(sent).toHaveLength(3));
      const clientFinal = atob(sent.slice(1).map((line) => line.slice('AUTHENTICATE '.length)).join(''));
      expect(clientFinal).toMatch(/^c=biws,r=rOprNGfwEbeRWgbNEkqOx{400},p=/);
    });

    it('aborts on a wrong server signature, without falling back to PLAIN, and says why', async () => {
      beginSaslExchange('SCRAM-SHA-256');
      authenticate('+');
      authenticate(SERVER_FIRST);
      await vi.waitFor(() => expect(sent).toHaveLength(2));

      authenticate(btoa('v=AAAA'));

      await vi.waitFor(() => expect(sent.slice(-2)).toEqual(['AUTHENTICATE *', 'CAP END']));
      expect(getSaslState()).toBe('failed');
      expect(sent).not.toContain('AUTHENTICATE PLAIN');
      expect(shown).toContain(i18next.t('kernel.sasl.serverNotVerified'));
    });

    it('aborts on a server-first message it cannot trust, without falling back', async () => {
      beginSaslExchange('SCRAM-SHA-256');
      authenticate('+');
      await vi.waitFor(() => expect(sent).toHaveLength(1));

      authenticate(btoa(`r=${RFC_NONCE}abc,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=1000`));

      await vi.waitFor(() => expect(sent.slice(-2)).toEqual(['AUTHENTICATE *', 'CAP END']));
      handle(':ergo.test 904 * :SASL authentication failed');
      expect(sent).not.toContain('AUTHENTICATE PLAIN');
    });

    it('falls back to PLAIN once after 904 during SCRAM, and says why', () => {
      beginSaslExchange('SCRAM-SHA-256');

      handle(':ergo.test 904 * :SASL authentication failed');

      expect(sent).toEqual(['AUTHENTICATE PLAIN']);
      expect(shown).toContain(i18next.t('kernel.sasl.scramFailed'));
      expect(getSaslState()).toBe('requested');
    });

    it('ends the negotiation when PLAIN fails too', () => {
      beginSaslExchange('SCRAM-SHA-256');
      handle(':ergo.test 904 * :SASL authentication failed');
      sent = [];

      handle(':ergo.test 904 * :SASL authentication failed');

      expect(sent).toContain('CAP END');
      expect(sent).not.toContain('AUTHENTICATE PLAIN');
      expect(getSaslState()).toBe('failed');
    });

    it('says which mechanism logged in', () => {
      beginSaslExchange('SCRAM-SHA-256');

      handle(':ergo.test 903 * :SASL authentication successful');

      expect(shown).toContain(i18next.t('kernel.sasl.success', { mechanism: 'SCRAM-SHA-256' }));
    });
  });
});
