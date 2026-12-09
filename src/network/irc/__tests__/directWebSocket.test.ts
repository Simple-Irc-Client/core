/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi, beforeEach, afterEach, type Mock } from 'vitest';
import type { Server } from '../servers';

// Mock encryption module
const mockDecryptString = vi.fn<(str: string) => Promise<string>>();
const mockIsEncryptionAvailable = vi.fn<() => boolean>();

vi.mock('@/network/encryption', () => ({
  encryptString: vi.fn().mockImplementation((str: string) => Promise.resolve(`encrypted:${str}`)),
  decryptString: (...args: unknown[]) => mockDecryptString(...(args as [string])),
  isEncryptionAvailable: () => mockIsEncryptionAvailable(),
}));

// Mock WebSocket interface
interface MockWebSocket {
  url: string;
  readyState: number;
  onopen: (() => void) | null;
  onmessage: ((event: { data: string }) => void) | null;
  onerror: ((error: Event) => void) | null;
  onclose: (() => void) | null;
  send: Mock;
  close: Mock;
}

// Store for created mock sockets
let lastCreatedSocket: MockWebSocket | null = null;

const setLastCreatedSocket = (socket: MockWebSocket) => {
  lastCreatedSocket = socket;
};

// Mock WebSocket class
class MockWebSocketClass implements MockWebSocket {
  url: string;
  readyState = 1; // OPEN
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: ((error: Event) => void) | null = null;
  onclose: (() => void) | null = null;
  send: Mock = vi.fn();
  close: Mock = vi.fn();

  constructor(url: string) {
    this.url = url;
    setLastCreatedSocket(this);
  }
}

// Add static properties
Object.assign(MockWebSocketClass, {
  CONNECTING: 0,
  OPEN: 1,
  CLOSING: 2,
  CLOSED: 3,
});

// Assign mock to global
vi.stubGlobal('WebSocket', MockWebSocketClass);

describe('directWebSocket', () => {
  let directWebSocket: typeof import('../directWebSocket');
  let eventCallback: Mock;

  beforeEach(async () => {
    vi.resetModules();
    lastCreatedSocket = null;
    eventCallback = vi.fn();
    directWebSocket = await import('../directWebSocket');
    directWebSocket.setDirectEventCallback(eventCallback);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('initDirectWebSocket', () => {
    it('should create a WebSocket connection with explicit websocketUrl', () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };

      directWebSocket.initDirectWebSocket(server);

      expect(lastCreatedSocket).toBeDefined();
      expect(lastCreatedSocket?.url).toBe('wss://testnet.example.com/');
    });

    it('should construct WebSocket URL from server info when websocketUrl is not provided', () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com:8080'],
        connectionType: 'websocket',
        tls: true,
      };

      directWebSocket.initDirectWebSocket(server);

      expect(lastCreatedSocket).toBeDefined();
      expect(lastCreatedSocket?.url).toBe('wss://testnet.example.com:8080');
    });

    it('should bracket an IPv6 host in the WebSocket URL', () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['[2a05:b0c6:5006:b75c::17]:48000'],
        connectionType: 'websocket',
        tls: true,
      };

      directWebSocket.initDirectWebSocket(server);

      expect(lastCreatedSocket?.url).toBe('wss://[2a05:b0c6:5006:b75c::17]:48000');
    });

    describe('when the browser rejects the WebSocket URL', () => {
      const rejectedServer: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://rejected.example.com/',
      };

      const rejectUrls = (): void => {
        vi.stubGlobal('WebSocket', function rejectingWebSocket(url: string) {
          throw new SyntaxError(`The URL '${url}' is invalid.`);
        });
      };

      beforeEach(() => {
        vi.useFakeTimers();
        rejectUrls();
      });

      afterEach(() => {
        vi.useRealTimers();
        vi.stubGlobal('WebSocket', MockWebSocketClass);
      });

      it('reports it as a failed connection, after the caller has finished setting up', () => {
        expect(() => directWebSocket.initDirectWebSocket(rejectedServer)).not.toThrow();
        expect(eventCallback).not.toHaveBeenCalled();
        expect(directWebSocket.isDirectConnecting()).toBe(false);

        vi.runAllTimers();

        expect(eventCallback.mock.calls).toStrictEqual([
          ['sic-irc-event', { type: 'error', line: "The URL 'wss://rejected.example.com/' is invalid." }],
          ['sic-irc-event', { type: 'close' }],
        ]);
      });

      it('does not report it once the connection is superseded', () => {
        directWebSocket.initDirectWebSocket(rejectedServer);
        directWebSocket.disconnectDirect();

        vi.runAllTimers();

        expect(eventCallback).not.toHaveBeenCalled();
      });
    });

    it('should use ws:// protocol when tls is false', () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com:8080'],
        connectionType: 'websocket',
        tls: false,
      };

      directWebSocket.initDirectWebSocket(server);

      expect(lastCreatedSocket?.url).toBe('ws://testnet.example.com:8080');
    });

    it('should throw error when server host is empty', () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: [],
        connectionType: 'websocket',
      };

      expect(() => directWebSocket.initDirectWebSocket(server)).toThrow(
        'Unable to connect - server host is empty'
      );
    });

    it('should NOT send registration on open (kernel owns CAP/NICK/USER)', async () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };

      directWebSocket.initDirectWebSocket(server);
      await lastCreatedSocket?.onopen?.();

      // Pure byte pipe: registration is sent by the kernel on the 'connect'
      // event, not by the transport.
      expect(lastCreatedSocket?.send).not.toHaveBeenCalled();
    });

    it('should trigger connect event (via sic-irc-event) on socket open', async () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };

      directWebSocket.initDirectWebSocket(server);
      await lastCreatedSocket?.onopen?.();

      // Routed through 'sic-irc-event' so the kernel's handleConnect runs.
      expect(eventCallback).toHaveBeenCalledWith('sic-irc-event', { type: 'connect' });
    });

    it('should close existing connection before creating new one', () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };

      directWebSocket.initDirectWebSocket(server);
      const firstSocket = lastCreatedSocket;

      directWebSocket.initDirectWebSocket(server);

      expect(firstSocket?.close).toHaveBeenCalled();
    });

    it('should remove event handlers from old socket when creating new one', () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };

      directWebSocket.initDirectWebSocket(server);
      const firstSocket = lastCreatedSocket as MockWebSocket;

      // The first socket should have handlers
      expect(firstSocket.onclose).not.toBeNull();
      expect(firstSocket.onmessage).not.toBeNull();

      // Create a second connection (replacing the first)
      directWebSocket.initDirectWebSocket(server);

      // Handlers on the old socket should have been removed to prevent
      // stale onclose from nulling out the new socket reference
      expect(firstSocket.onclose).toBeNull();
      expect(firstSocket.onerror).toBeNull();
      expect(firstSocket.onmessage).toBeNull();
      expect(firstSocket.onopen).toBeNull();
    });

    it('should replace a socket that is still connecting', () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };
      directWebSocket.initDirectWebSocket(server);
      const connectingSocket = lastCreatedSocket as MockWebSocket;

      directWebSocket.initDirectWebSocket(server);

      expect(connectingSocket.close).toHaveBeenCalled();
      expect(lastCreatedSocket).not.toBe(connectingSocket);
      expect(directWebSocket.isDirectConnecting()).toBe(true);
    });
  });

  describe('sendDirectRaw', () => {
    it('should send raw IRC command without newline', async () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };

      directWebSocket.initDirectWebSocket(server);
      await lastCreatedSocket?.onopen?.();
      lastCreatedSocket?.send.mockClear();

      await directWebSocket.sendDirectRaw('PRIVMSG #test :Hello');

      expect(lastCreatedSocket?.send).toHaveBeenCalledWith('PRIVMSG #test :Hello');
    });

    it('should not send when socket is not connected', () => {
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      directWebSocket.sendDirectRaw('TEST');

      expect(consoleSpy).toHaveBeenCalledWith(
        'Direct WebSocket not connected. Message not sent.'
      );
      consoleSpy.mockRestore();
    });

    it('should not send when socket is not open', () => {
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };

      directWebSocket.initDirectWebSocket(server);
      if (lastCreatedSocket) {
        lastCreatedSocket.readyState = 0; // CONNECTING
      }

      directWebSocket.sendDirectRaw('TEST');

      expect(lastCreatedSocket?.send).not.toHaveBeenCalledWith('TEST');
      consoleSpy.mockRestore();
    });
  });

  describe('isDirectConnected', () => {
    it('should return false when no socket exists', () => {
      expect(directWebSocket.isDirectConnected()).toBe(false);
    });

    it('should return true when socket is open', () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };

      directWebSocket.initDirectWebSocket(server);
      if (lastCreatedSocket) {
        lastCreatedSocket.readyState = 1; // OPEN
      }

      expect(directWebSocket.isDirectConnected()).toBe(true);
    });

    it('should return false when socket is not open', () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };

      directWebSocket.initDirectWebSocket(server);
      if (lastCreatedSocket) {
        lastCreatedSocket.readyState = 0; // CONNECTING
      }

      expect(directWebSocket.isDirectConnected()).toBe(false);
    });
  });

  describe('isDirectConnecting', () => {
    it('should return false when no socket exists', () => {
      expect(directWebSocket.isDirectConnecting()).toBe(false);
    });

    it('should return true when socket is connecting', () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };

      directWebSocket.initDirectWebSocket(server);
      if (lastCreatedSocket) {
        lastCreatedSocket.readyState = 0; // CONNECTING
      }

      expect(directWebSocket.isDirectConnecting()).toBe(true);
    });
  });

  describe('disconnectDirect', () => {
    it('should close socket without sending QUIT', async () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };

      directWebSocket.initDirectWebSocket(server);
      await lastCreatedSocket?.onopen?.();
      lastCreatedSocket?.send.mockClear();

      directWebSocket.disconnectDirect();

      // Should not send QUIT - server/backend handles it
      expect(lastCreatedSocket?.send).not.toHaveBeenCalled();
      expect(lastCreatedSocket?.close).toHaveBeenCalled();
    });

    it('should handle disconnect when no socket exists', () => {
      expect(() => directWebSocket.disconnectDirect()).not.toThrow();
    });
  });

  describe('IRC message handling', () => {
    const connectAndGetSocket = async (): Promise<MockWebSocket> => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };

      directWebSocket.initDirectWebSocket(server);
      await lastCreatedSocket?.onopen?.();
      eventCallback.mockClear();

      if (!lastCreatedSocket) {
        throw new Error('Socket not created');
      }
      return lastCreatedSocket;
    };

    it('should pass PING through to kernel (kernel handles PONG response)', async () => {
      const socket = await connectAndGetSocket();

      socket.onmessage?.({ data: 'PING :server123' });

      expect(eventCallback).toHaveBeenCalledWith('sic-irc-event', {
        type: 'raw',
        line: 'PING :server123',
      });
    });

    it('should send raw IRC messages to kernel as raw events', async () => {
      const socket = await connectAndGetSocket();

      socket.onmessage?.({ data: ':nick!user@host PRIVMSG #channel :Hello world' });

      expect(eventCallback).toHaveBeenCalledWith('sic-irc-event', {
        type: 'raw',
        line: ':nick!user@host PRIVMSG #channel :Hello world',
      });
    });

    it('should send numeric replies to kernel as raw events', async () => {
      const socket = await connectAndGetSocket();

      socket.onmessage?.({ data: ':server 001 TestNick :Welcome to the network' });

      expect(eventCallback).toHaveBeenCalledWith('sic-irc-event', {
        type: 'raw',
        line: ':server 001 TestNick :Welcome to the network',
      });
    });

    it('should handle batched messages separated by newlines', async () => {
      const socket = await connectAndGetSocket();

      socket.onmessage?.({
        data: ':nick1!user@host PRIVMSG #channel :Message 1\r\n:nick2!user@host PRIVMSG #channel :Message 2',
      });

      expect(eventCallback).toHaveBeenCalledTimes(2);
      expect(eventCallback).toHaveBeenNthCalledWith(1, 'sic-irc-event', {
        type: 'raw',
        line: ':nick1!user@host PRIVMSG #channel :Message 1',
      });
      expect(eventCallback).toHaveBeenNthCalledWith(2, 'sic-irc-event', {
        type: 'raw',
        line: ':nick2!user@host PRIVMSG #channel :Message 2',
      });
    });

    it('should handle messages with IRCv3 tags', async () => {
      const socket = await connectAndGetSocket();

      socket.onmessage?.({
        data: '@time=2023-01-01T12:00:00.000Z;msgid=abc123 :nick!user@host PRIVMSG #channel :Hello',
      });

      expect(eventCallback).toHaveBeenCalledWith('sic-irc-event', {
        type: 'raw',
        line: '@time=2023-01-01T12:00:00.000Z;msgid=abc123 :nick!user@host PRIVMSG #channel :Hello',
      });
    });

    it('should NOT emit a connected event on 001 (kernel owns that from raw)', async () => {
      const socket = await connectAndGetSocket();

      socket.onmessage?.({ data: ':server 001 TestNick :Welcome to the network' });

      // The transport is a pure pipe: 001 is forwarded as a raw line only; the
      // kernel detects RPL_WELCOME itself and owns the connected/registered
      // transition.
      expect(eventCallback).toHaveBeenCalledWith('sic-irc-event', {
        type: 'raw',
        line: ':server 001 TestNick :Welcome to the network',
      });
      const connectedCalls = eventCallback.mock.calls.filter(
        (call) => call[0] === 'sic-irc-event' && call[1]?.type === 'connected'
      );
      expect(connectedCalls).toHaveLength(0);
    });
  });

  describe('WebSocket events', () => {
    it('should trigger sic-irc-event with close type on socket close', () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };

      directWebSocket.initDirectWebSocket(server);
      lastCreatedSocket?.onclose?.();

      expect(eventCallback).toHaveBeenCalledWith('sic-irc-event', { type: 'close' });
    });

    it('should surface a socket error to the kernel via sic-irc-event', () => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };

      directWebSocket.initDirectWebSocket(server);
      lastCreatedSocket?.onerror?.(new Event('error'));

      expect(eventCallback).toHaveBeenCalledWith('sic-irc-event', {
        type: 'error',
        line: 'WebSocket connection error',
      });
    });
  });

  describe('message queue - sequential processing', () => {
    const connectAndGetSocket = async (): Promise<MockWebSocket> => {
      const server: Server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['testnet.example.com'],
        connectionType: 'websocket',
        websocketUrl: 'wss://testnet.example.com/',
      };

      directWebSocket.initDirectWebSocket(server);
      await lastCreatedSocket?.onopen?.();
      eventCallback.mockClear();

      if (!lastCreatedSocket) {
        throw new Error('Socket not created');
      }
      return lastCreatedSocket;
    };

    it('should process messages in order without encryption', async () => {
      mockIsEncryptionAvailable.mockReturnValue(false);
      const socket = await connectAndGetSocket();

      // Dispatch multiple messages rapidly
      socket.onmessage?.({ data: ':server 322 nick #channel1 10 :Topic 1' });
      socket.onmessage?.({ data: ':server 322 nick #channel2 20 :Topic 2' });
      socket.onmessage?.({ data: ':server 322 nick #channel3 30 :Topic 3' });
      socket.onmessage?.({ data: ':server 323 nick :End of /LIST' });

      // Allow microtask queue to flush
      await new Promise((r) => setTimeout(r, 0));

      const rawLines = eventCallback.mock.calls
        .filter((call) => call[0] === 'sic-irc-event' && call[1]?.type === 'raw')
        .map((call) => call[1].line as string);
      expect(rawLines).toHaveLength(4);
      expect(rawLines).toEqual([
        expect.stringContaining('#channel1'),
        expect.stringContaining('#channel2'),
        expect.stringContaining('#channel3'),
        expect.stringContaining('323'),
      ]);
    });

    it('should process encrypted messages sequentially in arrival order', async () => {
      mockIsEncryptionAvailable.mockReturnValue(true);

      // Simulate async decryption with varying delays
      const decryptionOrder: string[] = [];
      mockDecryptString.mockImplementation(async (data: string) => {
        // Simulate variable decryption time - later messages resolve faster
        const delay = data.includes('msg1') ? 30 : data.includes('msg2') ? 20 : 10;
        await new Promise((r) => setTimeout(r, delay));
        decryptionOrder.push(data);
        return data.replace('enc:', '');
      });

      const socket = await connectAndGetSocket();
      directWebSocket.setDirectEncryption(true);

      socket.onmessage?.({ data: 'enc::server 322 nick #channel1 10 :msg1' });
      socket.onmessage?.({ data: 'enc::server 322 nick #channel2 20 :msg2' });
      socket.onmessage?.({ data: 'enc::server 323 nick :msg3' });

      // Wait for all decryptions to complete
      await new Promise((r) => setTimeout(r, 150));

      // Messages should be decrypted sequentially (in arrival order)
      expect(decryptionOrder[0]).toContain('msg1');
      expect(decryptionOrder[1]).toContain('msg2');
      expect(decryptionOrder[2]).toContain('msg3');

      // Events should arrive in order
      const rawLines = eventCallback.mock.calls
        .filter((call) => call[0] === 'sic-irc-event' && call[1]?.type === 'raw')
        .map((call) => call[1].line as string);
      expect(rawLines).toHaveLength(3);
      expect(rawLines).toEqual([
        expect.stringContaining('#channel1'),
        expect.stringContaining('#channel2'),
        expect.stringContaining('323'),
      ]);
    });

    it('should skip messages that fail decryption and continue processing', async () => {
      mockIsEncryptionAvailable.mockReturnValue(true);
      mockDecryptString.mockImplementation(async (data: string) => {
        if (data === 'bad-data') {
          throw new Error('Decryption failed');
        }
        return data.replace('enc:', '');
      });

      const socket = await connectAndGetSocket();
      directWebSocket.setDirectEncryption(true);

      socket.onmessage?.({ data: 'enc::server NOTICE * :First' });
      socket.onmessage?.({ data: 'bad-data' });
      socket.onmessage?.({ data: 'enc::server NOTICE * :Third' });

      await new Promise((r) => setTimeout(r, 50));

      const rawLines = eventCallback.mock.calls
        .filter((call) => call[0] === 'sic-irc-event' && call[1]?.type === 'raw')
        .map((call) => call[1].line as string);
      expect(rawLines).toHaveLength(2);
      expect(rawLines).toEqual([
        expect.stringContaining('First'),
        expect.stringContaining('Third'),
      ]);
    });

    it('should clear the message queue on disconnect', async () => {
      mockIsEncryptionAvailable.mockReturnValue(true);

      // Make decryption slow so messages stay in queue
      mockDecryptString.mockImplementation(async (data: string) => {
        await new Promise((r) => setTimeout(r, 100));
        return data.replace('enc:', '');
      });

      const socket = await connectAndGetSocket();
      directWebSocket.setDirectEncryption(true);

      socket.onmessage?.({ data: 'enc::server 322 nick #channel1 10 :Topic' });
      socket.onmessage?.({ data: 'enc::server 322 nick #channel2 20 :Topic' });
      socket.onmessage?.({ data: 'enc::server 322 nick #channel3 30 :Topic' });

      // Disconnect before processing completes
      directWebSocket.disconnectDirect();

      await new Promise((r) => setTimeout(r, 200));

      // At most the first message might have been processed (it was already decrypting)
      const rawCalls = eventCallback.mock.calls.filter(
        (call) => call[0] === 'sic-irc-event' && call[1]?.type === 'raw'
      );
      expect(rawCalls.length).toBeLessThanOrEqual(1);
    });

    /** Decryption that finishes when the test says so */
    const holdDecryption = () => {
      const pending: (() => void)[] = [];
      mockIsEncryptionAvailable.mockReturnValue(true);
      mockDecryptString.mockImplementation((data: string) => new Promise((resolve) => {
        pending.push(() => resolve(data.replace('enc:', '')));
      }));
      return { releaseAll: () => pending.splice(0).forEach((release) => release()) };
    };

    const deliveredEvents = () => eventCallback.mock.calls
      .filter(([name]) => name === 'sic-irc-event')
      .map(([, event]) => (event as { type: string; line?: string }).line ?? event.type);

    it('should deliver the close only after the lines still being decrypted', async () => {
      const decryption = holdDecryption();
      const socket = await connectAndGetSocket();
      directWebSocket.setDirectEncryption(true);

      socket.onmessage?.({ data: 'enc:ERROR :Closing Link (Quit: bye)' });
      socket.onclose?.();
      decryption.releaseAll();

      await vi.waitFor(() => expect(deliveredEvents()).toEqual(['ERROR :Closing Link (Quit: bye)', 'close']));
    });

    it('should drop a superseded socket\'s line still being decrypted, and deliver its successor\'s lines', async () => {
      const decryption = holdDecryption();
      const oldSocket = await connectAndGetSocket();
      directWebSocket.setDirectEncryption(true);
      oldSocket.onmessage?.({ data: 'enc::old PRIVMSG #a :from the old connection' });

      directWebSocket.disconnectDirect();
      const newSocket = await connectAndGetSocket();
      newSocket.onmessage?.({ data: ':new PRIVMSG #a :first' });
      decryption.releaseAll();
      newSocket.onmessage?.({ data: ':new PRIVMSG #a :second' });

      await vi.waitFor(() => expect(deliveredEvents()).toEqual([':new PRIVMSG #a :first', ':new PRIVMSG #a :second']));
    });

    it('should not let a superseded socket\'s failed decryption take over its successor\'s lines', async () => {
      mockIsEncryptionAvailable.mockReturnValue(true);
      let failDecryption!: () => void;
      mockDecryptString.mockImplementationOnce(() => new Promise((_resolve, reject) => {
        failDecryption = () => reject(new Error('Decryption failed'));
      }));
      const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const oldSocket = await connectAndGetSocket();
      directWebSocket.setDirectEncryption(true);
      oldSocket.onmessage?.({ data: 'garbled' });

      directWebSocket.disconnectDirect();
      const newSocket = await connectAndGetSocket();
      directWebSocket.setDirectEncryption(true);
      mockDecryptString.mockImplementation((data: string) => new Promise(() => data));
      newSocket.onmessage?.({ data: 'enc::new PRIVMSG #a :still decrypting' });
      failDecryption();
      newSocket.onmessage?.({ data: 'enc::new PRIVMSG #a :queued behind it' });

      await vi.waitFor(() => expect(logError).toHaveBeenCalled());
      expect(mockDecryptString).toHaveBeenCalledTimes(2);
    });

    it('should not deliver the rest of a batch once a line of it disconnected', async () => {
      const socket = await connectAndGetSocket();
      eventCallback.mockImplementation((_name: string, event: { line?: string }) => {
        if (event.line?.includes(' CAP ')) {
          directWebSocket.disconnectDirect();
        }
      });

      socket.onmessage?.({ data: ':server CAP * LS :sts=port=6697\r\n:server NOTICE * :after the disconnect' });

      expect(deliveredEvents()).toEqual([':server CAP * LS :sts=port=6697']);
    });

    it('should not use decryption when encryption is disabled', async () => {
      mockIsEncryptionAvailable.mockReturnValue(true);
      mockDecryptString.mockClear();

      const socket = await connectAndGetSocket();
      // Encryption off by default (setDirectEncryption not called)

      socket.onmessage?.({ data: ':server NOTICE * :Hello' });

      await new Promise((r) => setTimeout(r, 0));

      expect(mockDecryptString).not.toHaveBeenCalled();
      expect(eventCallback).toHaveBeenCalledWith('sic-irc-event', {
        type: 'raw',
        line: ':server NOTICE * :Hello',
      });
    });

    it('should encrypt outgoing messages when encryption is enabled', async () => {
      mockIsEncryptionAvailable.mockReturnValue(true);

      const socket = await connectAndGetSocket();
      directWebSocket.setDirectEncryption(true);

      await directWebSocket.sendDirectRaw('PRIVMSG #test :Hello');

      expect(socket.send).toHaveBeenCalledWith('encrypted:PRIVMSG #test :Hello');
    });
  });
});
