import { type Server } from './servers';
import { parseServer } from './helpers';
import { formatHostPort } from './hostPort';
import { encryptString, decryptString, isEncryptionAvailable } from '@/network/encryption';

let directSocket: WebSocket | null = null;
let isDirectConnectingFlag = false;
let invalidUrlFailureTimer: ReturnType<typeof setTimeout> | undefined;

let useEncryption = false;

// A socket's messages and its close are delivered one by one, so async decryption can't reorder them
type Incoming = { kind: 'message'; data: string } | { kind: 'close' };
let incoming: Incoming[] = [];
let isDelivering = false;
// Moves on whenever the socket is replaced or disconnected, so what is still being delivered for it is dropped
let socketGeneration = 0;

let eventCallback: ((eventName: string, data: unknown) => void) | null = null;

export const setDirectEncryption = (enabled: boolean): void => {
  useEncryption = enabled;
};

export const setDirectEventCallback = (callback: (eventName: string, data: unknown) => void): void => {
  eventCallback = callback;
};

const triggerDirectEvent = (eventName: string, data: unknown): void => {
  if (eventCallback) {
    eventCallback(eventName, data);
  }
};

const receive = (item: Incoming): void => {
  incoming.push(item);
  void deliverIncoming();
};

const deliverIncoming = async (): Promise<void> => {
  if (isDelivering) { return; }
  isDelivering = true;
  const generation = socketGeneration;

  while (incoming.length > 0) {
    const item = incoming.shift() as Incoming;
    if (item.kind === 'close') {
      triggerDirectEvent('sic-irc-event', { type: 'close' });
      continue;
    }

    let data: string | undefined = item.data;
    if (useEncryption && isEncryptionAvailable()) {
      data = await decrypt(data);
      // Superseded meanwhile: its successor has its own delivery
      if (generation !== socketGeneration) { return; }
    }
    if (data === undefined) { continue; }

    const lines = data.split(/\r?\n/).filter((line) => line.length > 0);
    for (const line of lines) {
      handleIrcMessage(line);
      // The kernel may have disconnected on this line (e.g. for the STS upgrade)
      if (generation !== socketGeneration) { return; }
    }
  }

  isDelivering = false;
};

/** undefined when the message can't be decrypted; it is skipped. */
const decrypt = async (data: string): Promise<string | undefined> => {
  try {
    return await decryptString(data);
  } catch (err) {
    console.error('Failed to decrypt WebSocket message:', err);
    return undefined;
  }
};

/** Supersedes any previous socket, even one still connecting. */
export const initDirectWebSocket = (server: Server): void => {
  closeDirectSocket();

  isDirectConnectingFlag = true;

  const parsedServer = parseServer(server);
  if (!parsedServer?.host) {
    isDirectConnectingFlag = false;
    throw new Error('Unable to connect - server host is empty');
  }

  let wsUrl: string;
  if (server.websocketUrl) {
    wsUrl = server.websocketUrl;
  } else {
    const protocol = server.tls ? 'wss:' : 'ws:';
    wsUrl = `${protocol}//${formatHostPort(parsedServer.host, parsedServer.port)}`;
  }

  if (import.meta.env.DEV) {
    console.log('Direct WebSocket: connecting to', wsUrl);
  }
  try {
    directSocket = new WebSocket(wsUrl);
  } catch (error) {
    reportInvalidUrl(error);
    return;
  }

  directSocket.onopen = () => {
    isDirectConnectingFlag = false;
    if (import.meta.env.DEV) {
      console.log('Direct WebSocket connected');
    }

    // The kernel registers on this; a bare 'connect' event name has no subscriber
    triggerDirectEvent('sic-irc-event', { type: 'connect' });
  };

  directSocket.onmessage = (event) => {
    receive({ kind: 'message', data: event.data as string });
  };

  directSocket.onerror = (error) => {
    isDirectConnectingFlag = false;
    if (import.meta.env.DEV) {
      console.error('Direct WebSocket error:', error);
    }
    // Browser WebSocket errors carry no detail; a close event follows
    triggerDirectEvent('sic-irc-event', { type: 'error', line: 'WebSocket connection error' });
  };

  directSocket.onclose = () => {
    isDirectConnectingFlag = false;
    if (import.meta.env.DEV) {
      console.log('Direct WebSocket disconnected');
    }
    directSocket = null;
    receive({ kind: 'close' });
  };
};

// On a later task, as a socket reports its own failure, so the caller finishes setting up before the close reaches it
const reportInvalidUrl = (error: unknown): void => {
  isDirectConnectingFlag = false;
  const message = error instanceof Error ? error.message : String(error);
  invalidUrlFailureTimer = setTimeout(() => {
    invalidUrlFailureTimer = undefined;
    triggerDirectEvent('sic-irc-event', { type: 'error', line: message });
    triggerDirectEvent('sic-irc-event', { type: 'close' });
  }, 0);
};

const handleIrcMessage = (line: string): void => {
  triggerDirectEvent('sic-irc-event', { type: 'raw', line });
};

/** No trailing \n: WebSocket messages are discrete. */
export const sendDirectRaw = async (data: string): Promise<void> => {
  if (!directSocket || directSocket.readyState !== WebSocket.OPEN) {
    if (import.meta.env.DEV) {
      console.warn('Direct WebSocket not connected. Message not sent.');
    }
    return;
  }

  if (useEncryption && isEncryptionAvailable()) {
    const encrypted = await encryptString(data);
    directSocket.send(encrypted);
  } else {
    directSocket.send(data);
  }
};

export const isDirectConnected = (): boolean => {
  return directSocket !== null && directSocket.readyState === WebSocket.OPEN;
};

export const isDirectConnecting = (): boolean => {
  return isDirectConnectingFlag || (directSocket !== null && directSocket.readyState === WebSocket.CONNECTING);
};

export const disconnectDirect = (): void => {
  closeDirectSocket();
  useEncryption = false;
};

const closeDirectSocket = (): void => {
  clearTimeout(invalidUrlFailureTimer);
  invalidUrlFailureTimer = undefined;
  if (directSocket) {
    // Handlers removed first so the old socket's late close/error events can't touch its successor
    directSocket.onclose = null;
    directSocket.onerror = null;
    directSocket.onmessage = null;
    directSocket.onopen = null;
    directSocket.close();
    directSocket = null;
  }
  isDirectConnectingFlag = false;
  socketGeneration += 1;
  incoming = [];
  isDelivering = false;
};
