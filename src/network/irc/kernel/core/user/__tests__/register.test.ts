/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest';
import { Kernel } from '@/network/irc/kernel';
import * as settingsFile from '@features/settings/store/settings';
import * as networksStore from '@features/networks/store/networks';
import * as channelsFile from '@features/channels/store/channels';
import * as networkFile from '@/network/irc/network';
import * as stsFile from '@/network/irc/sts';
import * as saslFile from '@/network/irc/sasl';
import * as encryptionFile from '@/network/encryption';
import i18next from '@/app/i18n';
import { DEBUG_CHANNEL, STATUS_CHANNEL } from '@/config/config';
import { useFriendsStore } from '@features/friends/store/friends';
import { resetFriendsSubscription } from '@features/friends/friends';
import { setupKernelTest } from '@/network/irc/kernel/__tests__/fixtures';
import { connectTestNetwork } from '@/test/networks';
import { endIrcSession } from '@/network/irc/session';

describe('kernel core/user/register', () => {
  setupKernelTest();

  it('test connected', () => {
    const mockSetIsConnecting = vi.spyOn(networksStore, 'setIsConnecting').mockImplementation(() => {});
    const mockSetIsConnected = vi.spyOn(networksStore, 'setIsConnected').mockImplementation(() => {});
    const mockSetConnectedTime = vi.spyOn(networksStore, 'setConnectedTime').mockImplementation(() => {});
    const mockSetAddMessageToAllChannels = vi.spyOn(channelsFile, 'setAddMessageToAllChannels').mockImplementation(() => {});

    new Kernel({ type: 'raw', line: ':srv 001 TestNick :Welcome' }).handle();

    expect(mockSetIsConnecting).toBeCalledWith(false);
    expect(mockSetIsConnected).toBeCalledWith(true);
    expect(mockSetConnectedTime).toBeCalledTimes(1);
    expect(mockSetAddMessageToAllChannels).toHaveBeenCalledWith(expect.objectContaining({ message: i18next.t('kernel.connected') }));
    expect(mockSetAddMessageToAllChannels).toHaveBeenCalledTimes(1);
  });

  describe('without SASL', () => {
    const connectWithFallback = (server: ReturnType<typeof networksStore.getServer>) => {
      endIrcSession();
      vi.spyOn(networksStore, 'setIsConnecting').mockImplementation(() => {});
      vi.spyOn(networksStore, 'setIsConnected').mockImplementation(() => {});
      vi.spyOn(networksStore, 'setConnectedTime').mockImplementation(() => {});
      vi.spyOn(channelsFile, 'setAddMessageToAllChannels').mockImplementation(() => {});
      vi.spyOn(networksStore, 'getServer').mockImplementation(() => server);
      vi.spyOn(saslFile, 'getNickServFallbackCredentials').mockImplementation(() => ({ account: 'alice', password: 'secret' }));
      const clearSaslCredentials = vi.spyOn(saslFile, 'clearSaslCredentials').mockImplementation(() => {});
      const send = vi.spyOn(networkFile, 'ircSendRawMessage').mockImplementation(() => {});

      new Kernel({ type: 'raw', line: ':srv 001 TestNick :Welcome' }).handle();

      return { send, clearSaslCredentials };
    };

    it('identifies to NickServ instead', () => {
      const { send, clearSaslCredentials } = connectWithFallback({ default: 0, encoding: 'utf8', network: 'net', servers: ['irc.net'] });

      expect(send).toHaveBeenCalledWith('PRIVMSG NickServ :IDENTIFY alice secret');
      expect(clearSaslCredentials).toHaveBeenCalled();
      expect(saslFile.isIdentifySent()).toBe(true);
    });

    it('does not identify a second time when NickServ then says the nick is registered', async () => {
      connectWithFallback({ default: 0, encoding: 'utf8', network: 'net', servers: ['irc.net'] });
      // Every IDENTIFY the client sends stores its credentials first
      const identifiesAgain = vi.spyOn(saslFile, 'setSaslCredentials');
      vi.spyOn(networksStore, 'getCurrentNick').mockImplementation(() => 'alice');
      vi.spyOn(settingsFile, 'getIsWizardCompleted').mockImplementation(() => true);
      vi.spyOn(settingsFile, 'getEncryptedPassword').mockImplementation(() => 'encrypted');
      vi.spyOn(settingsFile, 'getPasswordNick').mockImplementation(() => 'alice');
      vi.spyOn(settingsFile, 'setIsPasswordRequired').mockImplementation(() => {});
      vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});
      vi.spyOn(encryptionFile, 'decryptPersistent').mockResolvedValue('secret');

      new Kernel({ type: 'raw', line: ':NickServ!NickServ@services NOTICE alice :This nickname is registered and protected.' }).handle();
      // Auto-identify decrypts the saved password first
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(identifiesAgain).not.toHaveBeenCalled();
    });

    it('keeps a bouncer account\'s password from the network\'s NickServ', () => {
      const { send, clearSaslCredentials } = connectWithFallback({
        default: 0,
        encoding: 'utf8',
        network: 'bouncer',
        servers: ['bouncer.example.net'],
        bouncer: { account: 'alice', encryptedPassword: 'x', networkId: '1' },
      });

      expect(send).not.toHaveBeenCalledWith(expect.stringContaining('IDENTIFY'));
      expect(clearSaslCredentials).toHaveBeenCalled();
      expect(saslFile.isIdentifySent()).toBe(false);
    });
  });

  it('test end of MOTD (376) subscribes persisted friends once per connection', () => {
    vi.spyOn(networksStore, 'setIsConnecting').mockImplementation(() => {});
    vi.spyOn(networksStore, 'setIsConnected').mockImplementation(() => {});
    vi.spyOn(networksStore, 'setConnectedTime').mockImplementation(() => {});
    vi.spyOn(channelsFile, 'setAddMessageToAllChannels').mockImplementation(() => {});
    connectTestNetwork({ default: 0, encoding: 'utf8', network: 'testnet', servers: ['irc.testnet'] });
    vi.spyOn(networksStore, 'getMonitorLimit').mockImplementation(() => 128);
    vi.spyOn(networkFile, 'ircSendRawMessage').mockImplementation(() => {});
    const mockMonitorAdd = vi.spyOn(networkFile, 'ircMonitorAdd').mockImplementation(() => {});

    useFriendsStore.setState({ friendsByNetwork: { testnet: ['Alice', 'Bob'] } });
    resetFriendsSubscription();

    new Kernel({ type: 'raw', line: ':srv 001 TestNick :Welcome' }).handle();
    new Kernel({ type: 'raw', line: ':srv 376 TestNick :End of /MOTD command.' }).handle();
    // A manual /MOTD replays 376 — must not resend the list on this connection
    new Kernel({ type: 'raw', line: ':srv 376 TestNick :End of /MOTD command.' }).handle();

    expect(mockMonitorAdd).toHaveBeenCalledTimes(1);
    expect(mockMonitorAdd).toHaveBeenCalledWith(['Alice', 'Bob']);

    // A reconnect's fresh 001 re-arms the subscription
    new Kernel({ type: 'raw', line: ':srv 001 TestNick :Welcome' }).handle();
    new Kernel({ type: 'raw', line: ':srv 376 TestNick :End of /MOTD command.' }).handle();

    expect(mockMonitorAdd).toHaveBeenCalledTimes(2);

    useFriendsStore.setState({ friendsByNetwork: {} });
  });

  it('test missing MOTD (422) also subscribes persisted friends', () => {
    vi.spyOn(networksStore, 'setIsConnecting').mockImplementation(() => {});
    vi.spyOn(networksStore, 'setIsConnected').mockImplementation(() => {});
    vi.spyOn(networksStore, 'setConnectedTime').mockImplementation(() => {});
    vi.spyOn(channelsFile, 'setAddMessageToAllChannels').mockImplementation(() => {});
    connectTestNetwork({ default: 0, encoding: 'utf8', network: 'testnet', servers: ['irc.testnet'] });
    vi.spyOn(networksStore, 'getMonitorLimit').mockImplementation(() => 128);
    vi.spyOn(networkFile, 'ircSendRawMessage').mockImplementation(() => {});
    const mockMonitorAdd = vi.spyOn(networkFile, 'ircMonitorAdd').mockImplementation(() => {});

    useFriendsStore.setState({ friendsByNetwork: { testnet: ['Alice'] } });
    resetFriendsSubscription();

    new Kernel({ type: 'raw', line: ':srv 001 TestNick :Welcome' }).handle();
    new Kernel({ type: 'raw', line: ':srv 422 TestNick :MOTD File is missing' }).handle();

    expect(mockMonitorAdd).toHaveBeenCalledWith(['Alice']);

    useFriendsStore.setState({ friendsByNetwork: {} });
  });

  it('test connected starts the active keepalive', () => {
    vi.spyOn(networksStore, 'setIsConnecting').mockImplementation(() => {});
    vi.spyOn(networksStore, 'setIsConnected').mockImplementation(() => {});
    vi.spyOn(networksStore, 'setConnectedTime').mockImplementation(() => {});
    vi.spyOn(channelsFile, 'setAddMessageToAllChannels').mockImplementation(() => {});
    const mockStartKeepalive = vi.spyOn(networkFile, 'startKeepalive').mockImplementation(() => {});

    new Kernel({ type: 'raw', line: ':srv 001 TestNick :Welcome' }).handle();

    expect(mockStartKeepalive).toHaveBeenCalledTimes(1);
  });

  it('test connected clears pending STS upgrade', () => {
    const mockSetIsConnecting = vi.spyOn(networksStore, 'setIsConnecting').mockImplementation(() => {});
    const mockSetIsConnected = vi.spyOn(networksStore, 'setIsConnected').mockImplementation(() => {});
    const mockSetConnectedTime = vi.spyOn(networksStore, 'setConnectedTime').mockImplementation(() => {});
    const mockSetAddMessageToAllChannels = vi.spyOn(channelsFile, 'setAddMessageToAllChannels').mockImplementation(() => {});
    const mockClearPendingSTSUpgrade = vi.spyOn(stsFile, 'clearPendingSTSUpgrade').mockImplementation(() => {});
    const mockResetSTSRetries = vi.spyOn(stsFile, 'resetSTSRetries').mockImplementation(() => {});

    new Kernel({ type: 'raw', line: ':srv 001 TestNick :Welcome' }).handle();

    expect(mockSetIsConnecting).toBeCalledWith(false);
    expect(mockSetIsConnected).toBeCalledWith(true);
    expect(mockSetConnectedTime).toBeCalledTimes(1);
    // Should clear STS state on successful connection
    expect(mockClearPendingSTSUpgrade).toHaveBeenCalledTimes(1);
    expect(mockResetSTSRetries).toHaveBeenCalledTimes(1);
    expect(mockSetAddMessageToAllChannels).toHaveBeenCalledWith(expect.objectContaining({ message: i18next.t('kernel.connected') }));
  });

  it('test raw 001 should persist server-confirmed nick', () => {
    vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});
    vi.spyOn(networksStore, 'getCurrentNick').mockImplementation(() => 'RequestedNick');
    const mockSetNick = vi.spyOn(networksStore, 'setNick').mockImplementation(() => {});

    const line = ':netsplit.pirc.pl 001 RequestedNick_ :Welcome to the pirc.pl IRC Network RequestedNick_!~user@1.1.1.1';

    new Kernel({ type: 'raw', line }).handle();

    // Server assigned a different nick (RequestedNick_ instead of RequestedNick)
    expect(mockSetNick).toHaveBeenCalledTimes(1);
    expect(mockSetNick).toHaveBeenCalledWith('RequestedNick_');
  });

  it('test raw 001 should not call setNick when nick matches', () => {
    vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});
    vi.spyOn(networksStore, 'getCurrentNick').mockImplementation(() => 'Merovingian');
    const mockSetNick = vi.spyOn(networksStore, 'setNick').mockImplementation(() => {});

    const line = ':netsplit.pirc.pl 001 Merovingian :Welcome to the pirc.pl IRC Network Merovingian!~user@1.1.1.1';

    new Kernel({ type: 'raw', line }).handle();

    expect(mockSetNick).not.toHaveBeenCalled();
  });

  it('test raw 001', () => {
    const mockSetAddMessage = vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});
    const mockIrcSendList = vi.spyOn(networkFile, 'ircSendList').mockImplementation(() => {});

    const line = ':netsplit.pirc.pl 001 SIC-test :Welcome to the pirc.pl IRC Network SIC-test!~SIC-test@1.1.1.1';

    new Kernel({ type: 'raw', line }).handle();

    // Asked for at the end of MOTD, once ISUPPORT says whether this connection has channels
    expect(mockIrcSendList).not.toHaveBeenCalled();

    expect(mockSetAddMessage).toHaveBeenNthCalledWith(1, expect.objectContaining({ target: DEBUG_CHANNEL, message: `>> ${line}` }));
    expect(mockSetAddMessage).toHaveBeenNthCalledWith(2, expect.objectContaining({ target: STATUS_CHANNEL, message: 'Welcome to the pirc.pl IRC Network SIC-test!~SIC-test@1.1.1.1' }));
    expect(mockSetAddMessage).toHaveBeenCalledTimes(2);
  });

  it('test raw 002', () => {
    const mockSetAddMessage = vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});

    const line = ':netsplit.pirc.pl 002 SIC-test :Your host is netsplit.pirc.pl, running version UnrealIRCd-6.0.3';

    new Kernel({ type: 'raw', line }).handle();

    expect(mockSetAddMessage).toHaveBeenNthCalledWith(1, expect.objectContaining({ target: DEBUG_CHANNEL, message: `>> ${line}` }));
    expect(mockSetAddMessage).toHaveBeenNthCalledWith(2, expect.objectContaining({ target: STATUS_CHANNEL, message: 'Your host is netsplit.pirc.pl, running version UnrealIRCd-6.0.3' }));
    expect(mockSetAddMessage).toHaveBeenCalledTimes(2);
  });

  it('test raw 003', () => {
    const mockSetAddMessage = vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});

    const line = ':netsplit.pirc.pl 003 SIC-test :This server was created Sun May 8 2022 at 13:49:18 UTC';

    new Kernel({ type: 'raw', line }).handle();

    expect(mockSetAddMessage).toHaveBeenNthCalledWith(1, expect.objectContaining({ target: DEBUG_CHANNEL, message: `>> ${line}` }));
    expect(mockSetAddMessage).toHaveBeenNthCalledWith(2, expect.objectContaining({ target: STATUS_CHANNEL, message: 'This server was created Sun May 8 2022 at 13:49:18 UTC' }));
    expect(mockSetAddMessage).toHaveBeenCalledTimes(2);
  });

  it('test raw 004', () => {
    const mockSetAddMessage = vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});

    const line = ':netsplit.pirc.pl 004 SIC-test netsplit.pirc.pl UnrealIRCd-6.0.3 diknopqrstwxzBDFGHINRSTWZ beIacdfhiklmnopqrstvzBCDGHKLMNOPQRSTVZ';
    new Kernel({ type: 'raw', line }).handle();

    expect(mockSetAddMessage).toHaveBeenNthCalledWith(1, expect.objectContaining({ target: DEBUG_CHANNEL, message: `>> ${line}` }));
    expect(mockSetAddMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        target: STATUS_CHANNEL,
        message: 'netsplit.pirc.pl UnrealIRCd-6.0.3 diknopqrstwxzBDFGHINRSTWZ beIacdfhiklmnopqrstvzBCDGHKLMNOPQRSTVZ',
      }),
    );
    expect(mockSetAddMessage).toHaveBeenCalledTimes(2);
  });

  it('test raw 396', () => {
    const mockSetAddMessage = vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});

    const line = ':chmurka.pirc.pl 396 sic-test A.A.A.IP :is now your displayed host';

    new Kernel({ type: 'raw', line }).handle();

    expect(mockSetAddMessage).toHaveBeenNthCalledWith(1, expect.objectContaining({ target: DEBUG_CHANNEL, message: `>> ${line}` }));
    expect(mockSetAddMessage).toHaveBeenNthCalledWith(2, expect.objectContaining({ target: STATUS_CHANNEL, message: 'A.A.A.IP is now your displayed host' }));
    expect(mockSetAddMessage).toHaveBeenCalledTimes(2);
  });

  it('test raw 010 - server redirect', () => {
    const mockSetAddMessage = vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});

    const line = ':oldserver.irc.net 010 sic-test newserver.irc.net 6697 :Please use this server';

    new Kernel({ type: 'raw', line }).handle();

    expect(mockSetAddMessage).toHaveBeenNthCalledWith(1, expect.objectContaining({ target: DEBUG_CHANNEL, message: `>> ${line}` }));
    expect(mockSetAddMessage).toHaveBeenNthCalledWith(2, expect.objectContaining({ target: STATUS_CHANNEL, message: expect.stringContaining('newserver.irc.net') }));
    expect(mockSetAddMessage).toHaveBeenCalledTimes(2);
  });

  it('test raw 020 - processing connection', () => {
    const mockSetAddMessage = vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});

    const line = ':irc.swepipe.net 020 * :Please wait while we process your connection.';

    new Kernel({ type: 'raw', line }).handle();

    expect(mockSetAddMessage).toHaveBeenNthCalledWith(1, expect.objectContaining({ target: DEBUG_CHANNEL, message: `>> ${line}` }));
    expect(mockSetAddMessage).toHaveBeenNthCalledWith(2, expect.objectContaining({ target: STATUS_CHANNEL, message: 'Please wait while we process your connection.' }));
    expect(mockSetAddMessage).toHaveBeenCalledTimes(2);
  });

  it('test raw 042 - unique ID', () => {
    const mockSetAddMessage = vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});

    const line = ':irc.swepipe.net 042 sic-test 0PNSABVS6 :your unique ID';

    new Kernel({ type: 'raw', line }).handle();

    expect(mockSetAddMessage).toHaveBeenNthCalledWith(1, expect.objectContaining({ target: DEBUG_CHANNEL, message: `>> ${line}` }));
    expect(mockSetAddMessage).toHaveBeenNthCalledWith(2, expect.objectContaining({ target: STATUS_CHANNEL, message: '0PNSABVS6 your unique ID' }));
    expect(mockSetAddMessage).toHaveBeenCalledTimes(2);
  });

  it('test raw 464 - password incorrect', () => {
    const mockSetAddMessage = vi.spyOn(channelsFile, 'setAddMessage').mockImplementation(() => {});
    vi.spyOn(settingsFile, 'getIsWizardCompleted').mockReturnValue(true);

    const line = ':server.irc.net 464 sic-test :Password incorrect';

    new Kernel({ type: 'raw', line }).handle();

    expect(mockSetAddMessage).toHaveBeenNthCalledWith(1, expect.objectContaining({ target: DEBUG_CHANNEL, message: `>> ${line}` }));
    expect(mockSetAddMessage).toHaveBeenNthCalledWith(2, expect.objectContaining({ target: STATUS_CHANNEL, message: i18next.t('kernel.464.password-incorrect') }));
    expect(mockSetAddMessage).toHaveBeenCalledTimes(2);
  });
});
