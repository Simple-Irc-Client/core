import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { Server } from '../servers';
import { MessageColor } from '@/config/theme';
import { namesEqual } from '@shared/lib/caseMapping';

// Mock config before importing network module
vi.mock('@/config/config', () => ({
  localBackendHost: 'localhost',
  localBackendPort: 8080,
  localBackendPath: 'webirc',
  defaultIRCPort: 6667,
  encryptionKey: 'test-key',
  gatewayHost: '',
  gatewayPort: 8667,
  gatewayPath: '/webirc',
  isGatewayMode: () => false,
}));

// Mock sasl module - track credentials
const mockSetSaslCredentials = vi.fn();
const mockGetSaslAccount = vi.fn();
const mockGetSaslPassword = vi.fn();
const mockResetSaslState = vi.fn();
const mockForgetSessionCredentials = vi.fn();
const mockRestoreSaslCredentials = vi.fn().mockResolvedValue(true);
const mockGetSaslState = vi.fn();
const mockIsIdentifySent = vi.fn();
const mockMarkIdentifySent = vi.fn();

vi.mock('../sasl', () => ({
  setSaslCredentials: (...args: unknown[]) => mockSetSaslCredentials(...args),
  getSaslAccount: () => mockGetSaslAccount(),
  getSaslPassword: () => mockGetSaslPassword(),
  resetSaslState: () => mockResetSaslState(),
  forgetSessionCredentials: () => mockForgetSessionCredentials(),
  restoreSaslCredentials: () => mockRestoreSaslCredentials(),
  getSaslState: () => mockGetSaslState(),
  isIdentifySent: () => mockIsIdentifySent(),
  markIdentifySent: () => mockMarkIdentifySent(),
}));

// Mock capabilities module
vi.mock('../capabilities', () => ({
  resetCapabilityState: vi.fn(),
  isCapabilityEnabled: vi.fn().mockReturnValue(false),
}));

// Mock directWebSocket module
const mockInitDirectWebSocket = vi.fn();
const mockSendDirectRaw = vi.fn();
const mockIsDirectConnected = vi.fn().mockReturnValue(false);
const mockIsDirectConnecting = vi.fn().mockReturnValue(false);
const mockDisconnectDirect = vi.fn();
const mockSetDirectEventCallback = vi.fn();
const mockSetDirectEncryption = vi.fn();

vi.mock('../directWebSocket', () => ({
  initDirectWebSocket: (...args: unknown[]) => mockInitDirectWebSocket(...args),
  sendDirectRaw: (...args: unknown[]) => mockSendDirectRaw(...args),
  isDirectConnected: () => mockIsDirectConnected(),
  isDirectConnecting: () => mockIsDirectConnecting(),
  disconnectDirect: (...args: unknown[]) => mockDisconnectDirect(...args),
  setDirectEventCallback: (...args: unknown[]) => mockSetDirectEventCallback(...args),
  setDirectEncryption: (...args: unknown[]) => mockSetDirectEncryption(...args),
}));

// Mock encryption module
const mockDecryptPersistent = vi.fn().mockImplementation((str: string) => Promise.resolve(str.replace('encrypted:', '')));
vi.mock('@/network/encryption', () => ({
  initEncryption: vi.fn().mockResolvedValue(undefined),
  isEncryptionAvailable: vi.fn().mockReturnValue(true),
  initSessionEncryption: vi.fn().mockResolvedValue(undefined),
  encryptString: vi.fn().mockImplementation((str: string) => Promise.resolve(`encrypted:${str}`)),
  decryptString: vi.fn().mockImplementation((str: string) => Promise.resolve(str.replace('encrypted:', ''))),
  decryptPersistent: (...args: unknown[]) => mockDecryptPersistent(...args),
}));

// Mock settings store
const mockGetServer = vi.fn();
const mockGetCurrentNick = vi.fn();
const mockSetNick = vi.fn();
const mockSetIsConnected = vi.fn();
const mockSetIsConnecting = vi.fn();
const mockGetEncryptedPassword = vi.fn();
const mockGetPasswordNick = vi.fn();
const mockGetLineLenLimit = vi.fn();
const mockGetIsWizardCompleted = vi.fn();
const mockGetNetworkName = vi.fn();
vi.mock('@features/settings/store/settings', () => ({
  getServer: () => mockGetServer(),
  getNetworkName: () => mockGetNetworkName(),
  getCurrentNick: () => mockGetCurrentNick(),
  getIsWizardCompleted: () => mockGetIsWizardCompleted(),
  setNick: (val: string) => mockSetNick(val),
  setIsConnected: (val: boolean) => mockSetIsConnecting(val),
  setIsConnecting: (val: boolean) => mockSetIsConnecting(val),
  getEncryptedPassword: () => mockGetEncryptedPassword(),
  getPasswordNick: () => mockGetPasswordNick(),
  getLineLenLimit: () => mockGetLineLenLimit(),
  getCurrentChannelName: () => '#current',
  isSameName: (a: string, b: string) => namesEqual(a, b),
}));

// Mock channels store
const mockSetAddMessageToAllChannels = vi.fn();
const mockClearAllTyping = vi.fn();
vi.mock('@features/channels/store/channels', () => ({
  setAddMessageToAllChannels: (msg: unknown) => mockSetAddMessageToAllChannels(msg),
  clearAllTyping: () => mockClearAllTyping(),
}));

// Mock i18next
vi.mock('@/app/i18n', () => ({
  default: {
    t: (key: string) => key,
  },
}));

// Mock uuid
vi.mock('uuid', () => ({
  v4: () => 'test-uuid-1234',
}));

// Helper to flush pending promises (works with fake timers)
const flushPromises = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

const RECONNECT_DELAY_MS = 2000;
const WATCHDOG_TIMEOUT_MS = 120 * 1000;

const givenSavedServer = (): void => {
  mockGetServer.mockReturnValue({ default: 0, encoding: 'utf8', network: 'TestNet', servers: ['irc.test.net:6667'] });
  mockGetCurrentNick.mockReturnValue('testNick');
};

describe('network', () => {
  let network: typeof import('../network');

  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    mockSetAddMessageToAllChannels.mockClear();
    mockInitDirectWebSocket.mockClear();
    mockSendDirectRaw.mockClear();
    mockIsDirectConnected.mockClear().mockReturnValue(false);
    mockIsDirectConnecting.mockClear().mockReturnValue(false);
    mockDisconnectDirect.mockClear();
    mockSetDirectEventCallback.mockClear();
    mockSetDirectEncryption.mockClear();
    mockGetServer.mockClear();
    mockGetNetworkName.mockReset();
    mockGetCurrentNick.mockClear();
    mockSetIsConnected.mockClear();
    mockSetIsConnecting.mockClear();
    // SASL mocks
    mockSetSaslCredentials.mockClear();
    mockGetSaslAccount.mockClear();
    mockGetSaslPassword.mockClear();
    mockResetSaslState.mockClear();
    mockForgetSessionCredentials.mockClear();
    mockRestoreSaslCredentials.mockClear().mockResolvedValue(true);
    mockGetSaslState.mockClear().mockReturnValue('none');
    mockIsIdentifySent.mockClear().mockReturnValue(false);
    mockMarkIdentifySent.mockClear();
    // Persistent password mocks
    mockGetEncryptedPassword.mockClear().mockReturnValue(undefined);
    mockGetPasswordNick.mockClear().mockReturnValue(undefined);
    // 0 = server never sent ISUPPORT LINELEN; ircSendRawMessage falls back to the default.
    mockGetLineLenLimit.mockClear().mockReturnValue(0);
    mockGetIsWizardCompleted.mockClear().mockReturnValue(true);
    mockDecryptPersistent.mockClear().mockImplementation((str: string) => Promise.resolve(str.replace('encrypted:', '')));
    network = await import('../network');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  describe('on/off event handlers', () => {
    it('should register and call event handlers', () => {
      const handler = vi.fn();
      network.on('custom-event', handler);

      network.triggerEvent('custom-event', { foo: 'bar' });

      expect(handler).toHaveBeenCalledWith({ foo: 'bar' });
    });

    it('should remove event handlers with off', () => {
      const handler = vi.fn();
      network.on('custom-event', handler);
      network.off('custom-event', handler);

      network.triggerEvent('custom-event', {});

      expect(handler).not.toHaveBeenCalled();
    });

    it('should handle removing non-existent handler gracefully', () => {
      const handler = vi.fn();
      expect(() => network.off('non-existent', handler)).not.toThrow();
    });
  });

  describe('a connection that closed on its own', () => {
    it('should stop the watchdog and the keepalive', async () => {
      givenSavedServer();
      network.resetInactivityTimeout();
      network.startKeepalive();
      mockSendDirectRaw.mockClear();

      network.stopConnectionTimers();
      await vi.advanceTimersByTimeAsync(WATCHDOG_TIMEOUT_MS + RECONNECT_DELAY_MS);

      expect(mockSendDirectRaw).not.toHaveBeenCalled();
      expect(mockInitDirectWebSocket).not.toHaveBeenCalled();
    });

    it('should not reconnect when the server closed the link (QUIT, kill, ban)', async () => {
      givenSavedServer();

      network.expectServerClose();
      network.reconnectUnlessServerClosed();
      await vi.advanceTimersByTimeAsync(RECONNECT_DELAY_MS);

      expect(mockInitDirectWebSocket).not.toHaveBeenCalled();
      expect(network.getIsReconnecting()).toBe(false);
    });

    it('should reconnect when the connection was lost without a word from the server', async () => {
      givenSavedServer();

      network.reconnectUnlessServerClosed();
      await vi.advanceTimersByTimeAsync(RECONNECT_DELAY_MS);

      expect(mockInitDirectWebSocket).toHaveBeenCalledOnce();
      expect(mockSetAddMessageToAllChannels).toHaveBeenCalledWith(expect.objectContaining({ message: 'kernel.inactivityTimeoutReconnecting' }));
    });

    it('should not start the scheduled attempt over a Connect the user clicked meanwhile', async () => {
      givenSavedServer();
      network.reconnectUnlessServerClosed();

      await network.ircReconnect();
      await vi.advanceTimersByTimeAsync(RECONNECT_DELAY_MS);

      expect(mockInitDirectWebSocket).toHaveBeenCalledOnce();
    });

    it('should wait for the browser to be online again instead of spending its retries', async () => {
      givenSavedServer();
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

      network.reconnectUnlessServerClosed();
      await vi.advanceTimersByTimeAsync(RECONNECT_DELAY_MS);

      expect(mockInitDirectWebSocket).not.toHaveBeenCalled();
      expect(network.getIsReconnecting()).toBe(false);
    });

    it('should not reconnect behind the wizard', async () => {
      givenSavedServer();
      mockGetIsWizardCompleted.mockReturnValue(false);

      network.reconnectUnlessServerClosed();
      await vi.advanceTimersByTimeAsync(RECONNECT_DELAY_MS);

      expect(mockInitDirectWebSocket).not.toHaveBeenCalled();
    });

    it('should reconnect after a later loss once a new connection was opened', async () => {
      givenSavedServer();
      network.expectServerClose();
      network.reconnectUnlessServerClosed();

      network.ircConnect({ default: 0, encoding: 'utf8', network: 'TestNet', servers: ['irc.test.net:6667'] }, 'testNick');
      await flushPromises();
      mockInitDirectWebSocket.mockClear();
      network.reconnectUnlessServerClosed();
      await vi.advanceTimersByTimeAsync(RECONNECT_DELAY_MS);

      expect(mockInitDirectWebSocket).toHaveBeenCalledOnce();
    });
  });

  describe('isConnected', () => {
    it('should delegate to isDirectConnected', () => {
      mockIsDirectConnected.mockReturnValue(true);
      expect(network.isConnected()).toBe(true);
      expect(mockIsDirectConnected).toHaveBeenCalled();
    });

    it('should return false when not connected', () => {
      mockIsDirectConnected.mockReturnValue(false);
      expect(network.isConnected()).toBe(false);
    });
  });

  describe('isWebSocketConnecting', () => {
    it('should delegate to isDirectConnecting', () => {
      mockIsDirectConnecting.mockReturnValue(true);
      expect(network.isWebSocketConnecting()).toBe(true);
      expect(mockIsDirectConnecting).toHaveBeenCalled();
    });
  });

  describe('ircDisconnect', () => {
    it('should call disconnectDirect', () => {
      network.ircDisconnect();
      expect(mockDisconnectDirect).toHaveBeenCalled();
    });

    it('should notify onConnectionTornDown listeners', () => {
      // disconnectDirect() removes the transport's event handlers before
      // closing, so the kernel's normal close-event path never fires for a
      // manual disconnect — this is the dedicated hook connection-scoped
      // state (e2ee sessions) relies on instead. See network.ts's doc
      // comment on onConnectionTornDown for the full story.
      const listener = vi.fn();
      network.onConnectionTornDown(listener);

      network.ircDisconnect();

      expect(listener).toHaveBeenCalledTimes(1);
    });
  });

  describe('ircConnect', () => {
    it('should use direct WebSocket for local backend mode', async () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      };

      network.ircConnect(server, 'testNick');
      await flushPromises();

      expect(mockSetDirectEventCallback).toHaveBeenCalledWith(network.triggerEvent);
      expect(mockSetDirectEncryption).toHaveBeenCalledWith(true);
      expect(mockInitDirectWebSocket).toHaveBeenCalledWith(
        expect.objectContaining({
          connectionType: 'websocket',
          websocketUrl: expect.stringContaining('ws://localhost:8080/webirc?'),
        })
      );

      // Verify query parameters in WebSocket URL
      const callArgs = mockInitDirectWebSocket.mock.calls[0] as [Server, string];
      const url = new URL(callArgs[0].websocketUrl as string);
      expect(url.searchParams.get('host')).toBe('irc.test.net');
      expect(url.searchParams.get('port')).toBe('6667');
      expect(url.searchParams.get('tls')).toBe('false');
      expect(url.searchParams.get('encoding')).toBe('utf8');
    });

    it('should use default port when not specified', async () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net'],
      };

      network.ircConnect(server, 'testNick');
      await flushPromises();

      expect(mockInitDirectWebSocket).toHaveBeenCalled();

      // Verify default port is used
      const callArgs = mockInitDirectWebSocket.mock.calls[0] as [Server, string];
      const url = new URL(callArgs[0].websocketUrl as string);
      expect(url.searchParams.get('port')).toBe('6667');
    });

    it('should throw error when server host is empty', () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: [],
      };

      expect(() => network.ircConnect(server, 'testNick')).toThrow(
        'Unable to connect to IRC network - server host is empty'
      );
    });

    it('should throw error when server is undefined', () => {
      expect(() => network.ircConnect(undefined as unknown as Server, 'testNick')).toThrow(
        'Unable to connect to IRC network - server host is empty'
      );
    });

    it('should route to direct WebSocket when connectionType is websocket', () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };

      network.ircConnect(server, 'testNick');

      expect(mockSetDirectEventCallback).toHaveBeenCalledWith(network.triggerEvent);
      expect(mockSetDirectEncryption).toHaveBeenCalledWith(false);
      expect(mockInitDirectWebSocket).toHaveBeenCalledWith(server);
    });
  });

  describe('ircSendPassword', () => {
    it('should send IDENTIFY command to NickServ', () => {
      network.ircSendPassword('myPassword');

      expect(mockSendDirectRaw).toHaveBeenCalledWith('PRIVMSG NickServ :IDENTIFY myPassword');
      expect(mockMarkIdentifySent).toHaveBeenCalled();
    });

    it('should send IDENTIFY to NickServ at its services server on DALnet', () => {
      mockGetNetworkName.mockReturnValue('DALnet');

      network.ircSendPassword('myPassword');

      expect(mockSendDirectRaw).toHaveBeenCalledWith('PRIVMSG NickServ@services.dal.net :IDENTIFY myPassword');
    });

    it('should store credentials for reconnect using current nick', () => {
      mockGetCurrentNick.mockReturnValue('myNick');

      network.ircSendPassword('myPassword');

      expect(mockSetSaslCredentials).toHaveBeenCalledWith('myNick', 'myPassword');
    });

    it('should not store credentials if nick is empty', () => {
      mockGetCurrentNick.mockReturnValue('');

      network.ircSendPassword('myPassword');

      expect(mockSetSaslCredentials).not.toHaveBeenCalled();
    });
  });

  describe('ircAuthenticate', () => {
    it('should send IDENTIFY command to NickServ with account and password', () => {
      network.ircAuthenticate('myAccount', 'myPassword');

      expect(mockSendDirectRaw).toHaveBeenCalledWith('PRIVMSG NickServ :IDENTIFY myAccount myPassword');
    });

    it('should send IDENTIFY with account to NickServ at its services server on DALnet', () => {
      mockGetNetworkName.mockReturnValue('DALnet');

      network.ircAuthenticate('myAccount', 'myPassword');

      expect(mockSendDirectRaw).toHaveBeenCalledWith('PRIVMSG NickServ@services.dal.net :IDENTIFY myAccount myPassword');
    });

    it('should store credentials for reconnect', () => {
      network.ircAuthenticate('myAccount', 'myPassword');

      expect(mockSetSaslCredentials).toHaveBeenCalledWith('myAccount', 'myPassword');
    });
  });

  describe('ircSendList', () => {
    it('should send LIST command', () => {
      network.ircSendList();

      expect(mockSendDirectRaw).toHaveBeenCalledWith('LIST');
    });
  });

  describe('ircSendNamesXProto', () => {
    it('should send PROTOCTL NAMESX command', () => {
      network.ircSendNamesXProto();

      expect(mockSendDirectRaw).toHaveBeenCalledWith('PROTOCTL NAMESX');
    });
  });

  describe('ircJoinChannels', () => {
    it('should send JOIN command for single channel', () => {
      network.ircJoinChannels(['#test']);

      expect(mockSendDirectRaw).toHaveBeenCalledWith('JOIN #test');
    });

    it('should send JOIN command for multiple channels', () => {
      network.ircJoinChannels(['#test', '#foo', '#bar']);

      expect(mockSendDirectRaw).toHaveBeenCalledWith('JOIN #test,#foo,#bar');
    });
  });

  describe('ircPartChannel', () => {
    it('should send PART command', () => {
      network.ircPartChannel('#test');

      expect(mockSendDirectRaw).toHaveBeenCalledWith('PART #test');
    });
  });

  describe('ircRequestMetadataItem', () => {
    it('should send METADATA GET command', () => {
      network.ircRequestMetadataItem('someUser', 'avatar');

      expect(mockSendDirectRaw).toHaveBeenCalledWith('METADATA someUser GET avatar');
    });
  });

  describe('ircRequestMetadata', () => {
    it('should send METADATA SUB command', () => {
      network.ircRequestMetadata();

      expect(mockSendDirectRaw).toHaveBeenCalledWith(
        'METADATA * SUB avatar status bot homepage display-name color'
      );
    });
  });

  describe('ircRequestMetadataList', () => {
    it('should send METADATA LIST command', () => {
      network.ircRequestMetadataList('someUser');

      expect(mockSendDirectRaw).toHaveBeenCalledWith('METADATA someUser LIST');
    });
  });

  describe('ircRequestChatHistory', () => {
    it('should ask for the latest messages, or only those after a timestamp', () => {
      network.ircRequestChatHistory('#chan', 'LATEST', undefined, 50);
      network.ircRequestChatHistory('#chan', 'LATEST', { timestamp: '2026-10-22T10:00:00.000Z' }, 20);

      expect(mockSendDirectRaw).toHaveBeenNthCalledWith(1, 'CHATHISTORY LATEST #chan * 50');
      expect(mockSendDirectRaw).toHaveBeenNthCalledWith(2, 'CHATHISTORY LATEST #chan timestamp=2026-10-22T10:00:00.000Z 20');
    });

    it('should page back from a message id or a timestamp, never from nothing', () => {
      network.ircRequestChatHistory('#chan', 'BEFORE', undefined, 50);
      network.ircRequestChatHistory('#chan', 'BEFORE', { msgid: 'abc' }, 50);
      network.ircRequestChatHistory('#chan', 'BEFORE', { timestamp: '2026-10-22T10:00:00.000Z' }, 50);

      expect(mockSendDirectRaw).toHaveBeenCalledTimes(2);
      expect(mockSendDirectRaw).toHaveBeenNthCalledWith(1, 'CHATHISTORY BEFORE #chan msgid=abc 50');
      expect(mockSendDirectRaw).toHaveBeenNthCalledWith(2, 'CHATHISTORY BEFORE #chan timestamp=2026-10-22T10:00:00.000Z 50');
    });
  });

  describe('ircSendRawMessage', () => {
    it('should send raw message via sendDirectRaw', () => {
      network.ircSendRawMessage('PRIVMSG #test :Hello world');

      expect(mockSendDirectRaw).toHaveBeenCalledWith('PRIVMSG #test :Hello world');
    });

    it('should not send empty messages', () => {
      network.ircSendRawMessage('');

      expect(mockSendDirectRaw).not.toHaveBeenCalled();
    });

    it('should truncate messages exceeding 510 bytes', () => {
      const longMessage = 'PRIVMSG #test :' + 'A'.repeat(600);
      network.ircSendRawMessage(longMessage);

      expect(mockSendDirectRaw).toHaveBeenCalledTimes(1);
      const sentMessage = mockSendDirectRaw.mock.calls[0]?.[0] as string;
      expect(sentMessage.length).toBe(510);
      expect(sentMessage).toBe(longMessage.slice(0, 510));
    });

    it('should not truncate messages at exactly 510 bytes', () => {
      const exactMessage = 'A'.repeat(510);
      network.ircSendRawMessage(exactMessage);

      expect(mockSendDirectRaw).toHaveBeenCalledWith(exactMessage);
    });

    it('should not truncate messages under 510 bytes', () => {
      const shortMessage = 'PRIVMSG #test :Hello';
      network.ircSendRawMessage(shortMessage);

      expect(mockSendDirectRaw).toHaveBeenCalledWith(shortMessage);
    });

    it('should truncate at the server-advertised ISUPPORT LINELEN instead of 510, when the server sent one', () => {
      // A server allowing longer lines is exactly what e2ee's chunkCharsFor
      // (protocol.ts) sizes its chunks against — if this function kept the
      // hardcoded 510 cap regardless, a chunk sized for the larger limit
      // would get cut here and fail to decrypt on the other end.
      mockGetLineLenLimit.mockReturnValue(1024);
      const longMessage = 'A'.repeat(1100);

      network.ircSendRawMessage(longMessage);

      const sentMessage = mockSendDirectRaw.mock.calls[0]?.[0] as string;
      expect(sentMessage.length).toBe(1024);
    });

    it('should not truncate a message that fits the server-advertised LINELEN even though it exceeds 510', () => {
      mockGetLineLenLimit.mockReturnValue(1024);
      const message = 'A'.repeat(700);

      network.ircSendRawMessage(message);

      expect(mockSendDirectRaw).toHaveBeenCalledWith(message);
    });

    it('should not count message tags toward the line length limit', () => {
      const tagged = '@label=L1;+typing=active PRIVMSG #test :' + 'A'.repeat(495);

      network.ircSendRawMessage(tagged);

      expect(mockSendDirectRaw).toHaveBeenCalledWith(tagged);
    });

    it('should keep the tags when truncating a tagged message', () => {
      const tags = '@label=L1 ';
      const longMessage = tags + 'PRIVMSG #test :' + 'A'.repeat(600);

      network.ircSendRawMessage(longMessage);

      const sentMessage = mockSendDirectRaw.mock.calls[0]?.[0] as string;
      expect(sentMessage).toBe(longMessage.slice(0, tags.length + 510));
    });
  });

  describe('ircSendCommand', () => {
    const enableCapabilities = async (...enabled: string[]): Promise<void> => {
      const capabilities = await import('../capabilities');
      vi.mocked(capabilities.isCapabilityEnabled).mockImplementation((cap) => enabled.includes(cap));
    };

    it('should label the command when labeled-response and batch are enabled', async () => {
      await enableCapabilities('labeled-response', 'batch');
      const { takeLabel } = await import('../labels');

      const labeled = network.ircSendCommand('WHOIS bob', { window: '#chan' });

      expect(labeled).toBe(true);
      const sent = mockSendDirectRaw.mock.calls[0]?.[0] as string;
      const label = /^@label=(\S+) WHOIS bob$/.exec(sent)?.[1];
      expect(label).toBeDefined();
      expect(takeLabel(label ?? '')).toEqual({ window: '#chan' });
    });

    it('should merge the label into existing tags', async () => {
      await enableCapabilities('labeled-response', 'batch');

      network.ircSendCommand('@+typing=done TAGMSG #chan', { window: '#chan' });

      expect(mockSendDirectRaw).toHaveBeenCalledWith(expect.stringMatching(/^@label=\S+;\+typing=done TAGMSG #chan$/));
    });

    it('should send the command unlabeled without labeled-response', async () => {
      await enableCapabilities('batch');

      const labeled = network.ircSendCommand('WHOIS bob', { window: '#chan' });

      expect(labeled).toBe(false);
      expect(mockSendDirectRaw).toHaveBeenCalledWith('WHOIS bob');
    });

    it('should send the command unlabeled without batch, which labeled-response depends on', async () => {
      await enableCapabilities('labeled-response');

      expect(network.ircSendCommand('WHOIS bob', { window: '#chan' })).toBe(false);
      expect(mockSendDirectRaw).toHaveBeenCalledWith('WHOIS bob');
    });

    it('should label a user command with the window being looked at', async () => {
      await enableCapabilities('labeled-response', 'batch');
      const { takeLabel } = await import('../labels');

      network.ircSendUserCommand('NICK newnick');

      const sent = mockSendDirectRaw.mock.calls[0]?.[0] as string;
      const label = /^@label=(\S+) NICK newnick$/.exec(sent)?.[1];
      expect(takeLabel(label ?? '')).toEqual({ window: '#current' });
    });

    it('should send a command of several lines one line at a time, each labeled for the same window', async () => {
      await enableCapabilities('labeled-response', 'batch');
      const { takeLabel } = await import('../labels');

      const labeled = network.ircSendCommand('PART #chan\nJOIN #chan\n', { window: '#chan' });

      const sent = mockSendDirectRaw.mock.calls.map(([line]) => line as string);
      expect(labeled).toBe(true);
      expect(sent).toEqual([expect.stringMatching(/^@label=\S+ PART #chan$/), expect.stringMatching(/^@label=\S+ JOIN #chan$/)]);
      const labels = sent.map((line) => /^@label=(\S+) /.exec(line)?.[1] ?? '');
      expect(new Set(labels).size).toBe(2);
      expect(labels.map((label) => takeLabel(label))).toEqual([{ window: '#chan' }, { window: '#chan' }]);
    });

    it('should send a command of several lines one line at a time without labeled-response', async () => {
      await enableCapabilities();

      expect(network.ircSendCommand('MODE #chan +b bob\nKICK #chan bob :bye', { window: '#chan' })).toBe(false);
      expect(mockSendDirectRaw.mock.calls.map(([line]) => line)).toEqual(['MODE #chan +b bob', 'KICK #chan bob :bye']);
    });

    it('should not send or label an empty command', async () => {
      await enableCapabilities('labeled-response', 'batch');

      expect(network.ircSendCommand('', { window: '#chan' })).toBe(false);
      expect(mockSendDirectRaw).not.toHaveBeenCalled();
    });
  });

  describe('inactivity timeout', () => {
    const INACTIVITY_TIMEOUT_MS = 120 * 1000; // matches production INACTIVITY_TIMEOUT_MS

    it('should disconnect and show reconnecting message after timeout', async () => {
      // Setup server and nick for reconnect
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');

      network.resetInactivityTimeout();

      vi.advanceTimersByTime(INACTIVITY_TIMEOUT_MS - 1);
      expect(mockSetAddMessageToAllChannels).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(mockDisconnectDirect).toHaveBeenCalled();
      expect(mockSetAddMessageToAllChannels).toHaveBeenCalledWith({
        id: 'test-uuid-1234',
        message: 'kernel.inactivityTimeoutReconnecting',
        time: expect.any(String),
        category: 'info',
        color: MessageColor.info,
      });
    });

    it('should notify onConnectionTornDown listeners on inactivity timeout, not just on a natural close', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');

      const listener = vi.fn();
      network.onConnectionTornDown(listener);

      network.resetInactivityTimeout();
      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);

      expect(listener).toHaveBeenCalledTimes(1);
    });

    it('should clear all typing indicators on inactivity timeout', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');

      network.resetInactivityTimeout();

      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);

      expect(mockClearAllTyping).toHaveBeenCalled();
    });

    it('should attempt reconnect after inactivity timeout', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');

      network.resetInactivityTimeout();

      // Trigger timeout
      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);

      // Clear mocks to check reconnect call
      mockInitDirectWebSocket.mockClear();

      // Wait for reconnect delay (2000ms)
      await vi.advanceTimersByTimeAsync(2000);

      expect(mockInitDirectWebSocket).toHaveBeenCalled();
    });

    it('should show max retries message after exhausting reconnect attempts', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');

      // Exhaust all 3 retries
      for (let i = 0; i < 3; i++) {
        network.resetInactivityTimeout();
        await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);
        await vi.advanceTimersByTimeAsync(2000); // Wait for reconnect attempt
      }

      mockSetAddMessageToAllChannels.mockClear();

      // Fourth timeout should show max retries message
      network.resetInactivityTimeout();
      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);

      expect(mockSetAddMessageToAllChannels).toHaveBeenCalledWith({
        id: 'test-uuid-1234',
        message: 'kernel.inactivityTimeoutMaxRetries',
        time: expect.any(String),
        category: 'error',
      });
    });

    it('should reset retry counter when resetInactivityReconnectRetries is called', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');

      // Use 2 retries
      for (let i = 0; i < 2; i++) {
        network.resetInactivityTimeout();
        await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);
        await vi.advanceTimersByTimeAsync(2000);
      }

      // Reset retry counter
      network.resetInactivityReconnectRetries();

      // Should be able to retry again
      mockSetAddMessageToAllChannels.mockClear();
      network.resetInactivityTimeout();
      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);

      expect(mockSetAddMessageToAllChannels).toHaveBeenCalledWith({
        id: 'test-uuid-1234',
        message: 'kernel.inactivityTimeoutReconnecting',
        time: expect.any(String),
        category: 'info',
        color: MessageColor.info,
      });
    });

    it('should reset timeout when resetInactivityTimeout is called', () => {
      network.resetInactivityTimeout();

      vi.advanceTimersByTime(60 * 1000);
      expect(mockSetAddMessageToAllChannels).not.toHaveBeenCalled();

      network.resetInactivityTimeout();

      vi.advanceTimersByTime(60 * 1000);
      expect(mockSetAddMessageToAllChannels).not.toHaveBeenCalled();
    });

    it('should clear timeout when clearInactivityTimeout is called', () => {
      network.resetInactivityTimeout();

      vi.advanceTimersByTime(60 * 1000);

      network.clearInactivityTimeout();

      vi.advanceTimersByTime(180 * 1000);

      expect(mockSetAddMessageToAllChannels).not.toHaveBeenCalled();
    });

    it('should clear timeout when ircDisconnect is called', () => {
      network.resetInactivityTimeout();

      vi.advanceTimersByTime(60 * 1000);

      network.ircDisconnect();

      vi.advanceTimersByTime(180 * 1000);

      expect(mockSetAddMessageToAllChannels).not.toHaveBeenCalled();
    });

    it('should restore credentials when reconnecting after timeout', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');

      network.resetInactivityTimeout();

      // Trigger timeout
      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);

      // Wait for reconnect delay
      await vi.advanceTimersByTimeAsync(2000);

      expect(mockRestoreSaslCredentials).toHaveBeenCalled();
    });
  });

  describe('reachability watch', () => {
    const INACTIVITY_TIMEOUT_MS = 120 * 1000;
    const PING_LINE = /^PING :\d+$/;

    const withServerAndNick = (): void => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');
    };

    afterEach(() => {
      network.stopReachabilityWatch();
    });

    it('reconnects when the browser fires `online` while disconnected', async () => {
      withServerAndNick();
      network.startReachabilityWatch();

      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(10);

      expect(mockRestoreSaslCredentials).toHaveBeenCalled();
      expect(mockInitDirectWebSocket).toHaveBeenCalled();
    });

    it('announces the reconnect so later mid-flow notices have context', async () => {
      withServerAndNick();
      mockSetAddMessageToAllChannels.mockClear();
      network.startReachabilityWatch();

      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(10);

      expect(mockSetAddMessageToAllChannels).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'kernel.reconnecting' }),
      );
    });

    it('does not announce a reconnect when the socket is still up', async () => {
      withServerAndNick();
      mockIsDirectConnected.mockReturnValue(true);
      mockSetAddMessageToAllChannels.mockClear();
      network.startReachabilityWatch();

      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(10);

      expect(mockSetAddMessageToAllChannels).not.toHaveBeenCalledWith(
        expect.objectContaining({ message: 'kernel.reconnecting' }),
      );
    });

    it('reconnects when the tab becomes visible again', async () => {
      withServerAndNick();
      network.startReachabilityWatch();

      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(10);

      expect(mockInitDirectWebSocket).toHaveBeenCalled();
    });

    it('ignores visibilitychange while the tab is still hidden', async () => {
      const visibilitySpy = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      withServerAndNick();
      network.startReachabilityWatch();

      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(10);

      expect(mockInitDirectWebSocket).not.toHaveBeenCalled();
      visibilitySpy.mockRestore();
    });

    it('probes a still-connected socket with a PING instead of reconnecting', async () => {
      withServerAndNick();
      mockIsDirectConnected.mockReturnValue(true);
      network.startReachabilityWatch();

      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(10);

      expect(mockSendDirectRaw).toHaveBeenCalledWith(expect.stringMatching(PING_LINE));
      expect(mockInitDirectWebSocket).not.toHaveBeenCalled();
    });

    it('does nothing when no server is configured', async () => {
      mockGetServer.mockReturnValue(undefined);
      mockGetCurrentNick.mockReturnValue('');
      network.startReachabilityWatch();

      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(10);

      expect(mockSendDirectRaw).not.toHaveBeenCalled();
      expect(mockInitDirectWebSocket).not.toHaveBeenCalled();
    });

    it('does not connect while the wizard is still open, even with a saved server', async () => {
      withServerAndNick();
      mockGetIsWizardCompleted.mockReturnValue(false);
      network.startReachabilityWatch();

      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(10);

      expect(mockInitDirectWebSocket).not.toHaveBeenCalled();
      expect(mockSetIsConnecting).not.toHaveBeenCalled();
    });

    it('stops responding to events after stopReachabilityWatch', async () => {
      withServerAndNick();
      network.startReachabilityWatch();
      network.stopReachabilityWatch();

      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(10);

      expect(mockInitDirectWebSocket).not.toHaveBeenCalled();
    });

    it('clears a spent retry budget so a reconnect can proceed', async () => {
      withServerAndNick();

      // Exhaust the fast-retry burst via the inactivity path.
      for (let i = 0; i < 3; i++) {
        network.resetInactivityTimeout();
        await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);
        await vi.advanceTimersByTimeAsync(2000);
      }
      network.resetInactivityTimeout();
      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);
      mockInitDirectWebSocket.mockClear();

      network.handleNetworkMaybeBack();
      await vi.advanceTimersByTimeAsync(10);

      expect(mockInitDirectWebSocket).toHaveBeenCalled();
    });
  });

  describe('active keepalive', () => {
    const KEEPALIVE_INTERVAL_MS = 30 * 1000;
    const PING_LINE = /^PING :\d+$/;

    it('sends a client PING on each keepalive interval', () => {
      network.startKeepalive();

      vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS);
      expect(mockSendDirectRaw).toHaveBeenCalledWith(expect.stringMatching(PING_LINE));

      mockSendDirectRaw.mockClear();
      vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS);
      expect(mockSendDirectRaw).toHaveBeenCalledWith(expect.stringMatching(PING_LINE));

      network.stopKeepalive();
    });

    it('sends an immediate PING, then none before the next interval elapses', () => {
      network.startKeepalive();
      expect(mockSendDirectRaw).toHaveBeenCalledTimes(1);
      mockSendDirectRaw.mockClear();

      vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS - 1);
      expect(mockSendDirectRaw).not.toHaveBeenCalled();
      network.stopKeepalive();
    });

    it('stopKeepalive halts the pings', () => {
      network.startKeepalive();
      vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS);
      mockSendDirectRaw.mockClear();

      network.stopKeepalive();
      vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS * 3);
      expect(mockSendDirectRaw).not.toHaveBeenCalled();
    });

    it('startKeepalive is idempotent (no duplicate timers)', () => {
      network.startKeepalive();
      network.startKeepalive(); // replaces the first timer, does not stack
      mockSendDirectRaw.mockClear(); // drop the two immediate PINGs above

      vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS);
      const pings = mockSendDirectRaw.mock.calls.filter((c) =>
        PING_LINE.test(String(c[0])),
      );
      expect(pings).toHaveLength(1);

      network.stopKeepalive();
    });

    it('ircDisconnect stops the keepalive', () => {
      network.startKeepalive();
      vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS);
      mockSendDirectRaw.mockClear();

      network.ircDisconnect();
      vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS * 3);
      expect(mockSendDirectRaw).not.toHaveBeenCalledWith(expect.stringMatching(PING_LINE));
    });
  });

  describe('NickServ password preservation on reconnect', () => {
    const INACTIVITY_TIMEOUT_MS = 120 * 1000;

    it('should preserve NickServ password through disconnect/reconnect cycle', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');

      // Simulate user authenticating with NickServ (not SASL)
      network.ircSendPassword('secretPassword');

      // Verify credentials were stored
      expect(mockSetSaslCredentials).toHaveBeenCalledWith('testNick', 'secretPassword');

      // Start inactivity timeout
      network.resetInactivityTimeout();

      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);

      // Wait for reconnect
      await vi.advanceTimersByTimeAsync(2000);

      // Credentials should be restored
      expect(mockRestoreSaslCredentials).toHaveBeenCalled();
    });

    it('should preserve ircAuthenticate credentials through disconnect/reconnect cycle', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');

      // Simulate user authenticating with account and password
      network.ircAuthenticate('myAccount', 'myPassword');

      // Verify credentials were stored
      expect(mockSetSaslCredentials).toHaveBeenCalledWith('myAccount', 'myPassword');

      // Start inactivity timeout
      network.resetInactivityTimeout();

      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);

      // Wait for reconnect
      await vi.advanceTimersByTimeAsync(2000);

      // Credentials should be restored
      expect(mockRestoreSaslCredentials).toHaveBeenCalled();
    });
  });

  describe('reconnection state tracking', () => {
    const INACTIVITY_TIMEOUT_MS = 120 * 1000;
    const testServer = {
      default: 0,
      encoding: 'utf8',
      network: 'TestNet',
      servers: ['irc.test.net:6667'],
    };

    it('should set isReconnecting to true during reconnection cycle', async () => {
      mockGetServer.mockReturnValue(testServer);
      mockGetCurrentNick.mockReturnValue('testNick');

      expect(network.getIsReconnecting()).toBe(false);

      network.resetInactivityTimeout();
      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);

      expect(network.getIsReconnecting()).toBe(true);
    });

    it('should reset isReconnecting when resetInactivityReconnectRetries is called', async () => {
      mockGetServer.mockReturnValue(testServer);
      mockGetCurrentNick.mockReturnValue('testNick');

      network.resetInactivityTimeout();
      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);

      expect(network.getIsReconnecting()).toBe(true);

      network.resetInactivityReconnectRetries();

      expect(network.getIsReconnecting()).toBe(false);
    });

    it('should cancel pending reconnect when ircDisconnect is called', async () => {
      mockGetServer.mockReturnValue(testServer);
      mockGetCurrentNick.mockReturnValue('testNick');

      network.resetInactivityTimeout();
      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);

      expect(network.getIsReconnecting()).toBe(true);

      // Disconnect before the 2s reconnect fires
      network.ircDisconnect();

      expect(network.getIsReconnecting()).toBe(false);

      // Advance past the 2s reconnect delay - should NOT trigger reconnect
      mockInitDirectWebSocket.mockClear();
      await vi.advanceTimersByTimeAsync(2000);

      expect(mockInitDirectWebSocket).not.toHaveBeenCalled();
    });

    it('should recover from ircReconnect rejecting due to credential restore failure', async () => {
      mockGetServer.mockReturnValue(testServer);
      mockGetCurrentNick.mockReturnValue('testNick');

      // Trigger inactivity reconnection cycle
      network.resetInactivityTimeout();
      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);

      expect(network.getIsReconnecting()).toBe(true);

      // Make restoreSaslCredentials reject — this causes ircReconnect to throw
      mockRestoreSaslCredentials.mockRejectedValueOnce(new Error('decrypt failed'));

      mockSetAddMessageToAllChannels.mockClear();

      // Wait for the first reconnect delay (2s) — ircReconnect will reject
      await vi.advanceTimersByTimeAsync(2000);
      await flushPromises();

      // Should still be reconnecting — the .catch() should schedule another attempt
      expect(network.getIsReconnecting()).toBe(true);

      // The catch handler should have called scheduleReconnectAttempt which posts a message
      expect(mockSetAddMessageToAllChannels).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'kernel.inactivityTimeoutReconnecting',
        }),
      );
    });
  });

  describe('handleReconnectFailure', () => {
    const INACTIVITY_TIMEOUT_MS = 120 * 1000;
    const testServer = {
      default: 0,
      encoding: 'utf8',
      network: 'TestNet',
      servers: ['irc.test.net:6667'],
    };

    it('should schedule another attempt when retries remain', async () => {
      mockGetServer.mockReturnValue(testServer);
      mockGetCurrentNick.mockReturnValue('testNick');

      // Trigger first reconnection cycle
      network.resetInactivityTimeout();
      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);

      // Wait for reconnect to start
      await vi.advanceTimersByTimeAsync(2000);

      // Simulate reconnect WebSocket failure
      mockSetAddMessageToAllChannels.mockClear();
      mockInitDirectWebSocket.mockClear();
      network.handleReconnectFailure();

      // Should post another reconnecting message (attempt 2)
      expect(mockSetAddMessageToAllChannels).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'kernel.inactivityTimeoutReconnecting',
        }),
      );

      // Wait for retry delay
      await vi.advanceTimersByTimeAsync(2000);

      // Should attempt to reconnect again
      expect(mockInitDirectWebSocket).toHaveBeenCalled();
    });

    it('should show max retries message when all attempts exhausted', async () => {
      mockGetServer.mockReturnValue(testServer);
      mockGetCurrentNick.mockReturnValue('testNick');

      // Trigger first reconnection cycle (attempt 1)
      network.resetInactivityTimeout();
      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);
      await vi.advanceTimersByTimeAsync(2000);

      // Simulate failures for remaining attempts
      network.handleReconnectFailure(); // schedules attempt 2
      await vi.advanceTimersByTimeAsync(2000);

      network.handleReconnectFailure(); // schedules attempt 3
      await vi.advanceTimersByTimeAsync(2000);

      // Next failure should show max retries message
      mockSetAddMessageToAllChannels.mockClear();
      network.handleReconnectFailure();

      expect(mockSetAddMessageToAllChannels).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'kernel.inactivityTimeoutMaxRetries',
          category: 'error',
        }),
      );
      expect(network.getIsReconnecting()).toBe(false);
    });

    it('should be no-op when not reconnecting', () => {
      mockSetAddMessageToAllChannels.mockClear();

      network.handleReconnectFailure();

      expect(mockSetAddMessageToAllChannels).not.toHaveBeenCalled();
    });

    it('should not double-schedule when reconnect timeout is already pending', async () => {
      mockGetServer.mockReturnValue(testServer);
      mockGetCurrentNick.mockReturnValue('testNick');

      // Trigger reconnection cycle - timeout is pending (2s)
      network.resetInactivityTimeout();
      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS);

      // handleReconnectFailure while timeout is still pending should be no-op
      mockSetAddMessageToAllChannels.mockClear();
      network.handleReconnectFailure();

      expect(mockSetAddMessageToAllChannels).not.toHaveBeenCalled();
    });
  });

  describe('ircReconnect', () => {
    const reconnectServer = {
      default: 0,
      encoding: 'utf8',
      network: 'TestNet',
      servers: ['irc.test.net:6667'],
    };

    it('joins an in-flight reconnect instead of starting a second one', async () => {
      // Regression: a second "Connect" click while the first was still
      // decrypting credentials tore the transport down and connected again,
      // and the second connect hit "Tauri IRC connection already in progress".
      mockGetServer.mockReturnValue(reconnectServer);
      mockGetCurrentNick.mockReturnValue('testNick');
      let releaseRestore!: (value: boolean) => void;
      mockRestoreSaslCredentials.mockReturnValueOnce(
        new Promise<boolean>((resolve) => { releaseRestore = resolve; }),
      );

      const first = network.ircReconnect();
      const second = network.ircReconnect();

      expect(second).toBe(first);
      expect(mockDisconnectDirect).toHaveBeenCalledTimes(1);

      releaseRestore(true);
      await expect(first).resolves.toBe(true);
      expect(mockInitDirectWebSocket).toHaveBeenCalledTimes(1);
    });

    it('falls back to the saved password when the nick differs only in case', async () => {
      mockGetServer.mockReturnValue(reconnectServer);
      mockGetCurrentNick.mockReturnValue('testnick');
      mockRestoreSaslCredentials.mockResolvedValueOnce(false);
      mockGetEncryptedPassword.mockReturnValue('encrypted:myPassword');
      mockGetPasswordNick.mockReturnValue('TestNick');

      await network.ircReconnect();

      expect(mockSetSaslCredentials).toHaveBeenCalledWith('testnick', 'myPassword');
    });

    it('allows a new reconnect once the previous one has settled', async () => {
      mockGetServer.mockReturnValue(reconnectServer);
      mockGetCurrentNick.mockReturnValue('testNick');

      await network.ircReconnect();
      await network.ircReconnect();

      expect(mockInitDirectWebSocket).toHaveBeenCalledTimes(2);
    });

    it('marks the app connecting before awaiting credential restore', async () => {
      // The "Connect" buttons are disabled off isConnecting; raising it only
      // after the await left them clickable for the whole decrypt.
      mockGetServer.mockReturnValue(reconnectServer);
      mockGetCurrentNick.mockReturnValue('testNick');
      let releaseRestore!: (value: boolean) => void;
      mockRestoreSaslCredentials.mockReturnValueOnce(
        new Promise<boolean>((resolve) => { releaseRestore = resolve; }),
      );

      const pending = network.ircReconnect();
      expect(mockSetIsConnecting).toHaveBeenCalledWith(true);

      releaseRestore(true);
      await pending;
    });

    it('clears the connecting state and rejects when the reconnect fails', async () => {
      mockGetServer.mockReturnValue(reconnectServer);
      mockGetCurrentNick.mockReturnValue('testNick');
      mockRestoreSaslCredentials.mockRejectedValueOnce(new Error('decrypt failed'));

      await expect(network.ircReconnect()).rejects.toThrow('decrypt failed');
      expect(mockSetIsConnecting).toHaveBeenLastCalledWith(false);

      // And the single-flight slot is released for the next attempt.
      await expect(network.ircReconnect()).resolves.toBe(true);
    });

    it('should return false when server is undefined', async () => {
      mockGetServer.mockReturnValue(undefined);
      mockGetCurrentNick.mockReturnValue('testNick');

      const result = await network.ircReconnect();

      expect(result).toBe(false);
    });

    it('should return false when nick is empty', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('');

      const result = await network.ircReconnect();

      expect(result).toBe(false);
    });

    it('should reconnect successfully with valid server and nick', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');

      const result = await network.ircReconnect();

      expect(result).toBe(true);
      expect(mockDisconnectDirect).toHaveBeenCalled();
      await flushPromises();
      expect(mockInitDirectWebSocket).toHaveBeenCalled();
    });

    it('should notify onConnectionTornDown listeners', async () => {
      // A reconnect tears down the old connection the same way a manual
      // disconnect does — connection-scoped state (e2ee sessions) has to be
      // cleared here too, not just when the connection dies unexpectedly.
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');

      const listener = vi.fn();
      network.onConnectionTornDown(listener);

      await network.ircReconnect();

      expect(listener).toHaveBeenCalledTimes(1);
    });

    it('should reset SASL state without clearing credentials', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');

      await network.ircReconnect();

      expect(mockResetSaslState).toHaveBeenCalled();
      expect(mockForgetSessionCredentials).not.toHaveBeenCalled();
    });

    it('should restore SASL credentials before connecting', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');

      await network.ircReconnect();

      expect(mockRestoreSaslCredentials).toHaveBeenCalled();
    });

    it('announces the reconnect by default (manual "Connect" affordances)', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');
      mockSetAddMessageToAllChannels.mockClear();

      await network.ircReconnect();

      expect(mockSetAddMessageToAllChannels).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'kernel.reconnecting' }),
      );
    });

    it('stays quiet with announce: false (inactivity path posts its own message)', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');
      mockSetAddMessageToAllChannels.mockClear();

      await network.ircReconnect({ announce: false });

      expect(mockSetAddMessageToAllChannels).not.toHaveBeenCalledWith(
        expect.objectContaining({ message: 'kernel.reconnecting' }),
      );
    });

    it('does not announce when there is no server/nick to reconnect to', async () => {
      mockGetServer.mockReturnValue(undefined);
      mockGetCurrentNick.mockReturnValue('');
      mockSetAddMessageToAllChannels.mockClear();

      await network.ircReconnect();

      expect(mockSetAddMessageToAllChannels).not.toHaveBeenCalled();
    });

    it('should disconnect existing connection before reconnecting', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');

      await network.ircReconnect();

      // Disconnect should be called before initDirectWebSocket
      const disconnectOrder = mockDisconnectDirect.mock.invocationCallOrder[0];
      await flushPromises();
      const connectOrder = mockInitDirectWebSocket.mock.invocationCallOrder[0];
      expect(disconnectOrder).toBeLessThan(connectOrder as number);
    });

    it('should not restore credentials or connect when server is missing', async () => {
      mockGetServer.mockReturnValue(undefined);
      mockGetCurrentNick.mockReturnValue('testNick');

      await network.ircReconnect();

      expect(mockRestoreSaslCredentials).not.toHaveBeenCalled();
      expect(mockInitDirectWebSocket).not.toHaveBeenCalled();
    });

    it('should fall back to persistent encrypted password when SASL restore returns false', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');
      mockRestoreSaslCredentials.mockResolvedValue(false);
      mockGetEncryptedPassword.mockReturnValue('encrypted:myPassword');
      mockGetPasswordNick.mockReturnValue('testNick');

      await network.ircReconnect();

      expect(mockDecryptPersistent).toHaveBeenCalledWith('encrypted:myPassword');
      expect(mockSetSaslCredentials).toHaveBeenCalledWith('testNick', 'myPassword');
    });

    it('should not use persistent password when SASL restore succeeds', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');
      mockRestoreSaslCredentials.mockResolvedValue(true);
      mockGetEncryptedPassword.mockReturnValue('encrypted:myPassword');
      mockGetPasswordNick.mockReturnValue('testNick');

      await network.ircReconnect();

      expect(mockDecryptPersistent).not.toHaveBeenCalled();
    });

    it('should not use persistent password when nick does not match', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');
      mockRestoreSaslCredentials.mockResolvedValue(false);
      mockGetEncryptedPassword.mockReturnValue('encrypted:myPassword');
      mockGetPasswordNick.mockReturnValue('differentNick');

      await network.ircReconnect();

      expect(mockDecryptPersistent).not.toHaveBeenCalled();
      expect(mockSetSaslCredentials).not.toHaveBeenCalled();
    });

    it('should log in to the bouncer account kept with the server, not as the nick', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'bouncer.example.net',
        servers: ['bouncer.example.net'],
        bouncer: { account: 'alice', encryptedPassword: 'encrypted:bouncerPassword', networkId: '1' },
      });
      mockGetCurrentNick.mockReturnValue('testNick');
      mockRestoreSaslCredentials.mockResolvedValue(false);
      mockGetEncryptedPassword.mockReturnValue('encrypted:nickServPassword');
      mockGetPasswordNick.mockReturnValue('testNick');

      await network.ircReconnect();

      expect(mockSetSaslCredentials).toHaveBeenCalledExactlyOnceWith('alice', 'bouncerPassword');
    });

    it('should connect without the bouncer account when its password cannot be decrypted', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'bouncer.example.net',
        servers: ['bouncer.example.net'],
        bouncer: { account: 'alice', encryptedPassword: 'bad-data' },
      });
      mockGetCurrentNick.mockReturnValue('testNick');
      mockRestoreSaslCredentials.mockResolvedValue(false);
      mockGetEncryptedPassword.mockReturnValue('encrypted:nickServPassword');
      mockGetPasswordNick.mockReturnValue('testNick');
      mockDecryptPersistent.mockRejectedValueOnce(new Error('decrypt failed'));

      await network.ircReconnect();

      // Not the NickServ password instead: that one is for the network, not the bouncer
      expect(mockSetSaslCredentials).not.toHaveBeenCalled();
      await flushPromises();
      expect(mockInitDirectWebSocket).toHaveBeenCalled();
    });

    it('should handle persistent password decryption failure gracefully', async () => {
      mockGetServer.mockReturnValue({
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.net:6667'],
      });
      mockGetCurrentNick.mockReturnValue('testNick');
      mockRestoreSaslCredentials.mockResolvedValue(false);
      mockGetEncryptedPassword.mockReturnValue('bad-data');
      mockGetPasswordNick.mockReturnValue('testNick');
      mockDecryptPersistent.mockRejectedValueOnce(new Error('decrypt failed'));

      const result = await network.ircReconnect();

      expect(result).toBe(true);
      expect(mockSetSaslCredentials).not.toHaveBeenCalled();
      // Should still connect despite decryption failure
      await flushPromises();
      expect(mockInitDirectWebSocket).toHaveBeenCalled();
    });
  });

  describe('scheduleSTSUpgrade', () => {
    const STS_PORT = 6697;
    const plaintextServer = { default: 0, encoding: 'utf8', network: 'TestNet', servers: ['irc.test.net:6667'], tls: false };

    const lastBackendParams = (): URLSearchParams => {
      const { websocketUrl } = mockInitDirectWebSocket.mock.calls.at(-1)?.[0] as { websocketUrl: string };
      return new URL(websocketUrl).searchParams;
    };

    const runScheduledUpgrade = async (onFailed: () => void = vi.fn()): Promise<void> => {
      network.scheduleSTSUpgrade(STS_PORT, onFailed);
      await vi.advanceTimersByTimeAsync(network.STS_UPGRADE_DELAY_MS);
    };

    beforeEach(() => {
      mockGetServer.mockReturnValue(plaintextServer);
      mockGetCurrentNick.mockReturnValue('testNick');
    });

    it('reconnects over TLS on the STS port with the credentials restored', async () => {
      await runScheduledUpgrade();

      expect(mockRestoreSaslCredentials).toHaveBeenCalledTimes(1);
      expect(lastBackendParams().get('port')).toBe(String(STS_PORT));
      expect(lastBackendParams().get('tls')).toBe('true');
    });

    it('joins a reconnect already in flight instead of opening a second connection', async () => {
      // Regression (SIMPLE-IRC-CLIENT-APP-9): the upgrade connected on top of a running reconnect,
      // and the Tauri transport threw "connection already in progress".
      let releaseRestore!: (value: boolean) => void;
      mockRestoreSaslCredentials.mockReturnValueOnce(
        new Promise<boolean>((resolve) => { releaseRestore = resolve; }),
      );
      const reconnect = network.ircReconnect({ announce: false });

      await runScheduledUpgrade();
      releaseRestore(true);
      await reconnect;
      await flushPromises();

      expect(mockInitDirectWebSocket).toHaveBeenCalledTimes(1);
    });

    it('does not connect once the user has disconnected', async () => {
      network.scheduleSTSUpgrade(STS_PORT, vi.fn());

      network.ircDisconnect();
      await vi.advanceTimersByTimeAsync(network.STS_UPGRADE_DELAY_MS);

      expect(mockInitDirectWebSocket).not.toHaveBeenCalled();
    });

    it('reports the attempt as failed when the server has no host', async () => {
      mockGetServer.mockReturnValue({ ...plaintextServer, servers: [''] });
      const onFailed = vi.fn();

      await runScheduledUpgrade(onFailed);

      expect(onFailed).toHaveBeenCalledTimes(1);
      expect(mockSetIsConnecting).toHaveBeenLastCalledWith(false);
      expect(mockInitDirectWebSocket).not.toHaveBeenCalled();
    });

    it('reports the attempt as failed when there is no server to upgrade', async () => {
      mockGetServer.mockReturnValue(undefined);
      const onFailed = vi.fn();

      await runScheduledUpgrade(onFailed);

      expect(onFailed).toHaveBeenCalledTimes(1);
    });
  });

  describe('ircAutoAuthenticate', () => {
    it.each([
      ['SASL already logged in', () => mockGetSaslState.mockReturnValue('success')],
      ['IDENTIFY already went out on this connection', () => mockIsIdentifySent.mockReturnValue(true)],
    ])('should not identify again when %s', async (_, arrange) => {
      mockGetCurrentNick.mockReturnValue('testNick');
      mockGetEncryptedPassword.mockReturnValue('encrypted:myPassword');
      mockGetPasswordNick.mockReturnValue('testNick');
      arrange();

      const result = await network.ircAutoAuthenticate();

      expect(result).toBe(false);
      expect(mockSendDirectRaw).not.toHaveBeenCalled();
    });

    it('should decrypt and send persistent password', async () => {
      mockGetCurrentNick.mockReturnValue('testNick');
      mockGetEncryptedPassword.mockReturnValue('encrypted:myPassword');
      mockGetPasswordNick.mockReturnValue('testNick');

      const result = await network.ircAutoAuthenticate();

      expect(result).toBe(true);
      expect(mockDecryptPersistent).toHaveBeenCalledWith('encrypted:myPassword');
      expect(mockSendDirectRaw).toHaveBeenCalledWith('PRIVMSG NickServ :IDENTIFY myPassword');
    });

    it('should return false when no encrypted password exists', async () => {
      mockGetCurrentNick.mockReturnValue('testNick');
      mockGetEncryptedPassword.mockReturnValue(undefined);
      mockGetPasswordNick.mockReturnValue(undefined);

      const result = await network.ircAutoAuthenticate();

      expect(result).toBe(false);
      expect(mockSendDirectRaw).not.toHaveBeenCalled();
    });

    it('should return false when passwordNick does not match current nick', async () => {
      mockGetCurrentNick.mockReturnValue('testNick');
      mockGetEncryptedPassword.mockReturnValue('encrypted:myPassword');
      mockGetPasswordNick.mockReturnValue('differentNick');

      const result = await network.ircAutoAuthenticate();

      expect(result).toBe(false);
      expect(mockSendDirectRaw).not.toHaveBeenCalled();
    });

    it('matches the saved password nick case-insensitively', async () => {
      mockGetCurrentNick.mockReturnValue('testnick');
      mockGetEncryptedPassword.mockReturnValue('encrypted:myPassword');
      mockGetPasswordNick.mockReturnValue('TestNick');

      const result = await network.ircAutoAuthenticate();

      expect(result).toBe(true);
      expect(mockSendDirectRaw).toHaveBeenCalledWith('PRIVMSG NickServ :IDENTIFY myPassword');
    });

    it('should return false on decryption failure', async () => {
      mockGetCurrentNick.mockReturnValue('testNick');
      mockGetEncryptedPassword.mockReturnValue('bad-data');
      mockGetPasswordNick.mockReturnValue('testNick');
      mockDecryptPersistent.mockRejectedValueOnce(new Error('decrypt failed'));

      const result = await network.ircAutoAuthenticate();

      expect(result).toBe(false);
      expect(mockSendDirectRaw).not.toHaveBeenCalled();
    });

    it('should store SASL credentials when auto-authenticating', async () => {
      mockGetCurrentNick.mockReturnValue('testNick');
      mockGetEncryptedPassword.mockReturnValue('encrypted:myPassword');
      mockGetPasswordNick.mockReturnValue('testNick');

      await network.ircAutoAuthenticate();

      // ircSendPassword internally calls setSaslCredentials
      expect(mockSetSaslCredentials).toHaveBeenCalledWith('testNick', 'myPassword');
    });
  });
});
