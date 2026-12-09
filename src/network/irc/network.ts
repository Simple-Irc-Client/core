import { defaultQuitMessage, localBackendHost, localBackendPort, localBackendPath, encryptionKey, gatewayHost, gatewayPort, gatewayPath, isGatewayMode } from '@/config/config';
import { type Server } from './servers';
import { parseServer } from './helpers';
import { formatHostPort } from './hostPort';
import { resetCapabilityState, isCapabilityEnabled } from './capabilities';
import { setSaslCredentials, resetSaslState, forgetSessionCredentials, restoreSaslCredentials, getSaslState, isIdentifySent, markIdentifySent } from './sasl';
import { clearServiceRequests, noteServiceRequest } from './serviceRequests';
import { serviceMessage } from './services';
import { setCurrentConnectionInfo, resetSTSSessionState } from './sts';
import { getSTSPolicy, hasValidSTSPolicy } from './store/stsStore';
import { setAddMessageToAllChannels, clearAllTyping } from '@features/channels/store/channels';
import { getServer, getCurrentChannelName, getCurrentNick, getIsWizardCompleted, setNick, setIsConnected, setIsConnecting, getEncryptedPassword, getPasswordNick, getLineLenLimit, isSameName } from '@features/settings/store/settings';
import { v4 as uuidv4 } from 'uuid';
import { MessageCategory } from '@shared/types';
import { MessageColor } from '@/config/theme';
import i18next from '@/app/i18n';
import { initEncryption, decryptPersistent } from '@/network/encryption';
import {
  initDirectWebSocket,
  sendDirectRaw,
  isDirectConnected,
  isDirectConnecting,
  disconnectDirect,
  setDirectEventCallback,
  setDirectEncryption,
} from './transport';
import { clearAllBatches } from './batch';
import { clearLabels, createLabel, type LabeledRequest } from './labels';
import { beginGatewayConnection, forgetGatewaySession, hasGatewaySession } from './gatewaySession';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const eventHandlers: Record<string, ((data: any) => void)[]> = {};

// No inbound data for this long = dead. Tight is safe: the keepalive's PONG arrives every ~30s
const INACTIVITY_TIMEOUT_MS = 120 * 1000;
let inactivityTimeoutId: ReturnType<typeof setTimeout> | null = null;

// Our own PING, so liveness doesn't depend on the server's ping cadence (covers both transports)
const KEEPALIVE_INTERVAL_MS = 30 * 1000;
let keepaliveTimerId: ReturnType<typeof setInterval> | null = null;

const stopKeepalive = (): void => {
  if (keepaliveTimerId !== null) {
    clearInterval(keepaliveTimerId);
    keepaliveTimerId = null;
  }
};

const startKeepalive = (): void => {
  stopKeepalive();
  // Immediately, so the lag indicator has a reading right after connect
  ircSendRawMessage(`PING :${Date.now()}`);
  keepaliveTimerId = setInterval(() => {
    ircSendRawMessage(`PING :${Date.now()}`);
  }, KEEPALIVE_INTERVAL_MS);
};

const MAX_INACTIVITY_RECONNECT_RETRIES = 3;
let inactivityReconnectRetries = 0;
let isReconnecting = false;
let reconnectTimeoutId: ReturnType<typeof setTimeout> | null = null;

export const getIsReconnecting = (): boolean => isReconnecting;

const cancelReconnect = (): void => {
  isReconnecting = false;
  cancelScheduledAttempt();
};

const cancelScheduledAttempt = (): void => {
  if (reconnectTimeoutId !== null) {
    clearTimeout(reconnectTimeoutId);
    reconnectTimeoutId = null;
  }
};

export const STS_UPGRADE_DELAY_MS = 1000;
let stsUpgradeTimeoutId: ReturnType<typeof setTimeout> | null = null;

const cancelSTSUpgrade = (): void => {
  if (stsUpgradeTimeoutId !== null) {
    clearTimeout(stsUpgradeTimeoutId);
    stsUpgradeTimeoutId = null;
  }
};

export const resetInactivityReconnectRetries = (): void => {
  inactivityReconnectRetries = 0;
  cancelReconnect();
};

const scheduleReconnectAttempt = (): void => {
  if (inactivityReconnectRetries >= MAX_INACTIVITY_RECONNECT_RETRIES) {
    // Retries exhausted
    isReconnecting = false;
    forgetSessionCredentials();
    setAddMessageToAllChannels({
      id: uuidv4(),
      message: i18next.t('kernel.inactivityTimeoutMaxRetries'),
      time: new Date().toISOString(),
      category: MessageCategory.error,
    });
    return;
  }

  inactivityReconnectRetries++;

  setAddMessageToAllChannels({
    id: uuidv4(),
    message: i18next.t('kernel.inactivityTimeoutReconnecting', {
      attempt: inactivityReconnectRetries,
      max: MAX_INACTIVITY_RECONNECT_RETRIES,
    }),
    time: new Date().toISOString(),
    category: MessageCategory.info,
    color: MessageColor.info,
  });

  reconnectTimeoutId = setTimeout(() => {
    reconnectTimeoutId = null;
    // The attempt-counter message above already announces it
    void ircReconnect({ announce: false }).then((success) => {
      if (!success) {
        // No server/nick to reconnect with
        scheduleReconnectAttempt();
      }
    }).catch(() => {
      // e.g. invalid server config
      scheduleReconnectAttempt();
    });
  }, 2000);
};

/** The kernel saw a close during a reconnect cycle: that attempt failed. */
export const handleReconnectFailure = (): void => {
  if (!isReconnecting) { return; }

  if (reconnectTimeoutId !== null) { return; }

  setIsConnecting(false);
  scheduleReconnectAttempt();
};

const handleInactivityTimeout = (): void => {
  stopConnectionTimers();

  // Silently: no stale 'close' reaches the kernel mid-reconnect
  disconnectDirect();
  // A gateway session is resumed with its per-connection state, or reconnectAs resets it
  if (!hasGatewaySession()) {
    resetConnectionState();
  }
  setIsConnecting(false);
  setIsConnected(false);
  clearAllTyping();

  isReconnecting = true;
  scheduleReconnectAttempt();
};

// Set when the server says it is closing the link (QUIT, kill, ban): that close is not a loss to recover from
let isServerClosing = false;

export const expectServerClose = (): void => {
  isServerClosing = true;
};

/** Neither the keepalive nor the watchdog has anything to watch once the connection closed. */
export const stopConnectionTimers = (): void => {
  clearInactivityTimeout();
  stopKeepalive();
};

/** The transport closed by itself: reconnects unless the server closed the link. */
export const reconnectUnlessServerClosed = (): void => {
  const wasClosedByServer = isServerClosing;
  isServerClosing = false;
  // The wizard owns its connection attempts; offline, the `online` event brings the connection back
  if (wasClosedByServer || !getIsWizardCompleted() || isBrowserOffline()) {
    return;
  }

  isReconnecting = true;
  scheduleReconnectAttempt();
};

const isBrowserOffline = (): boolean => typeof navigator !== 'undefined' && !navigator.onLine;

const resetInactivityTimeout = (): void => {
  if (inactivityTimeoutId !== null) {
    clearTimeout(inactivityTimeoutId);
  }
  inactivityTimeoutId = setTimeout(handleInactivityTimeout, INACTIVITY_TIMEOUT_MS);
};

const clearInactivityTimeout = (): void => {
  if (inactivityTimeoutId !== null) {
    clearTimeout(inactivityTimeoutId);
    inactivityTimeoutId = null;
  }
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const triggerEvent = (eventName: string, data: any) => {
  const handlers = eventHandlers[eventName] || [];
  handlers.forEach((handler) => handler(data));
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const on = (eventName: string, callback: (data: any) => void): void => {
  if (!eventHandlers[eventName]) {
    eventHandlers[eventName] = [];
  }
  eventHandlers[eventName].push(callback);
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const off = (eventName: string, callback: (data: any) => void): void => {
  const handlers = eventHandlers[eventName];
  if (handlers) {
    const index = handlers.indexOf(callback);
    if (index > -1) {
      handlers.splice(index, 1);
    }
  }
};

// Notified by resetConnectionState, for per-connection state kept outside this module, like E2EE sessions
const connectionTornDownListeners: (() => void)[] = [];

export const onConnectionTornDown = (listener: () => void): void => {
  connectionTornDownListeners.push(listener);
};

const notifyConnectionTornDown = (): void => {
  for (const listener of connectionTornDownListeners) {
    listener();
  }
};

export const isConnected = (): boolean => {
  return isDirectConnected();
};

export const isWebSocketConnecting = (): boolean => {
  return isDirectConnecting();
};

/** The user leaves the network: the connection ends and its credentials are forgotten. */
export const ircDisconnect = (): void => {
  endIrcConnection();
  forgetSessionCredentials();
};

/** Ends the IRC connection but keeps the session's credentials, for the TLS connection that replaces it (STS). */
export const endIrcConnection = (): void => {
  stopConnectionTimers();
  cancelReconnect();
  cancelSTSUpgrade();
  resetSTSSessionState();

  // Without QUIT the gateway would keep the session waiting for this page to resume it
  if (hasGatewaySession() && isDirectConnected()) {
    ircSendRawMessage(`QUIT :${defaultQuitMessage}`);
  }
  forgetGatewaySession();

  disconnectDirect();
  resetConnectionState();
};

/** The one place every teardown forgets what belonged to the IRC connection; the session's credentials are kept. */
export const resetConnectionState = (): void => {
  resetCapabilityState();
  resetSaslState();
  clearAllBatches();
  clearLabels();
  clearServiceRequests();
  notifyConnectionTornDown();
};

/** `resumeGatewaySession` reattaches to the IRC connection the gateway kept for this page, if it still has it. */
export const ircConnect = (currentServer: Server, nick: string, { resumeGatewaySession = false } = {}): void => {
  const singleServer = parseServer(currentServer);
  if (singleServer == null || singleServer.host === undefined || singleServer.host === '') {
    throw new Error('Unable to connect to IRC network - server host is empty');
  }
  isServerClosing = false;

  // The kernel reads NICK/USER from the store at connect time
  setNick(nick);

  const host = singleServer.host;
  const useTLS = singleServer.tls ?? false;

  setDirectEventCallback(triggerEvent);

  // e.g. Ergo
  if (currentServer.connectionType === 'websocket') {
    setDirectEncryption(false); // No encryption for direct WebSocket to IRC servers
    setCurrentConnectionInfo(host, useTLS);
    initDirectWebSocket(currentServer);
    return;
  }

  if (isGatewayMode()) {
    setDirectEncryption(false); // No encryption for gateway mode

    const { target, query } = beginGatewayConnection(resumeGatewaySession, {
      host,
      port: singleServer.port,
      tls: useTLS,
      encoding: currentServer.encoding ?? 'utf8',
    });
    setCurrentConnectionInfo(target.host, target.tls);

    const protocol = globalThis.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const params = new URLSearchParams({
      host: target.host,
      port: String(target.port),
      tls: String(target.tls),
      encoding: target.encoding,
      ...query,
    });
    const gatewayWebSocketUrl = `${protocol}//${gatewayHost}:${gatewayPort}${gatewayPath}?${params.toString()}`;

    const gatewayServer: Server = {
      ...currentServer,
      connectionType: 'websocket',
      websocketUrl: gatewayWebSocketUrl,
    };

    initDirectWebSocket(gatewayServer);
    return;
  }

  let effectiveTLS = useTLS;
  let effectivePort = singleServer.port;
  if (!useTLS && hasValidSTSPolicy(host)) {
    const policy = getSTSPolicy(host);
    if (policy) {
      effectiveTLS = true;
      effectivePort = policy.port;
    }
  }

  setCurrentConnectionInfo(host, effectiveTLS);

  if (encryptionKey) {
    initEncryption(encryptionKey).then(() => {
      setDirectEncryption(true);
      if (import.meta.env.DEV) { console.log('Encryption enabled for local backend'); }
      connectToLocalBackend();
    });
  } else {
    setDirectEncryption(false);
    connectToLocalBackend();
  }

  function connectToLocalBackend() {
    const params = new URLSearchParams({
      host,
      port: String(effectivePort),
      tls: String(effectiveTLS),
      encoding: currentServer.encoding ?? 'utf8',
    });
    const backendWebSocketUrl = `ws://${localBackendHost}:${localBackendPort}/${localBackendPath}?${params.toString()}`;

    const backendServer: Server = {
      ...currentServer,
      connectionType: 'websocket',
      websocketUrl: backendWebSocketUrl,
    };

    initDirectWebSocket(backendServer);
  }
};

const withTLS = (currentServer: Server, port: number): Server => {
  const host = parseServer(currentServer)?.host;
  if (host === undefined || host === '') {
    throw new Error('Unable to connect to IRC network - server host is empty');
  }
  return { ...currentServer, tls: true, servers: [formatHostPort(host, port)] };
};

/** NickServ fallback when SASL isn't available. */
export const ircSendPassword = (password: string): void => {
  const account = getCurrentNick();
  if (account) {
    setSaslCredentials(account, password);
  }
  markIdentifySent();
  ircSendRawMessage(serviceMessage('NickServ', `IDENTIFY ${password}`));
};

export const ircAuthenticate = (account: string, password: string): void => {
  setSaslCredentials(account, password);
  if (isCapabilityEnabled('sasl')) {
    if (import.meta.env.DEV) { console.warn('SASL enabled but authentication requested post-connect, falling back to NickServ'); }
  }
  markIdentifySent();
  ircSendRawMessage(serviceMessage('NickServ', `IDENTIFY ${account} ${password}`));
};

export const ircSendList = (): void => {
  ircSendRawMessage('LIST');
};

export const ircSendAlisListRequest = (): void => {
  ircSendRawMessage('SQUERY Alis :LIST #* -min 2');
};

export const ircSendNamesXProto = (): void => {
  ircSendRawMessage('PROTOCTL NAMESX');
};

export const ircJoinChannels = (channels: string[]): void => {
  ircSendRawMessage(`JOIN ${channels.join(',')}`);
};

export const ircPartChannel = (channel: string): void => {
  ircSendRawMessage(`PART ${channel}`);
};

export const ircRequestMetadataItem = (nick: string, item: string): void => {
  ircSendRawMessage(`METADATA ${nick} GET ${item}`);
};

export const ircRequestMetadata = (): void => {
  ircSendRawMessage('METADATA * SUB avatar status bot homepage display-name color');
};

export const ircRequestMetadataList = (nick: string): void => {
  ircSendRawMessage(`METADATA ${nick} LIST`);
};

// https://ircv3.net/specs/extensions/chathistory
export type ChatHistoryReference = { timestamp: string } | { msgid: string };

/** Without a reference, LATEST asks for the newest messages; the others need one */
export const ircRequestChatHistory = (
  target: string,
  subcommand: 'LATEST' | 'BEFORE' | 'AFTER' | 'AROUND',
  reference: ChatHistoryReference | undefined,
  limit: number,
): void => {
  if (reference === undefined && subcommand !== 'LATEST') {
    return;
  }
  const bound = reference === undefined ? '*' : 'msgid' in reference ? `msgid=${reference.msgid}` : `timestamp=${reference.timestamp}`;
  ircSendRawMessage(`CHATHISTORY ${subcommand} ${target} ${bound} ${limit}`);
};

// https://ircv3.net/specs/extensions/monitor.html
export const ircMonitorAdd = (nicks: string[]): void => {
  if (nicks.length === 0) { return; }
  ircSendRawMessage(`MONITOR + ${nicks.join(',')}`);
};

export const ircMonitorRemove = (nicks: string[]): void => {
  if (nicks.length === 0) { return; }
  ircSendRawMessage(`MONITOR - ${nicks.join(',')}`);
};

/** Pre-IRCv3 fallback for servers without MONITOR. */
export const ircWatchAdd = (nicks: string[]): void => {
  if (nicks.length === 0) { return; }
  ircSendRawMessage(`WATCH ${nicks.map((nick) => `+${nick}`).join(' ')}`);
};

export const ircWatchRemove = (nicks: string[]): void => {
  if (nicks.length === 0) { return; }
  ircSendRawMessage(`WATCH ${nicks.map((nick) => `-${nick}`).join(' ')}`);
};

// 512 incl. \r\n unless ISUPPORT LINELEN says otherwise. E2EE chunking derives from the same value, or chunks would be truncated
const DEFAULT_MAX_IRC_MESSAGE_LENGTH = 510;

export const getMaxIrcMessageLength = (): number => getLineLenLimit() || DEFAULT_MAX_IRC_MESSAGE_LENGTH;

export const ircSendRawMessage = (data: string): void => {
  if (data.length === 0) {
    return;
  }
  // Tags have their own budget (message-tags); the line length limit applies to the rest
  const tagsLength = data.startsWith('@') ? data.indexOf(' ') + 1 : 0;
  const maxLength = tagsLength + getMaxIrcMessageLength();
  if (data.length > maxLength) {
    // Silent truncation hid data loss before; callers that can't be truncated must split up front
    console.warn(`IRC message exceeds ${maxLength} chars and will be truncated:`, `${data.slice(0, 80)}…`);
    sendDirectRaw(data.slice(0, maxLength));
    return;
  }
  sendDirectRaw(data);
};

/**
 * Sends a command whose replies belong to `request`: with labeled-response the server tags them with its label.
 * Returns whether it was labeled; without the capability the replies can't be told apart.
 */
export const ircSendCommand = (data: string, request: LabeledRequest): boolean => {
  // A command like /cycle is several IRC lines, and a WebSocket message carries one: each goes on its own
  if (data.includes('\n')) {
    return data.split('\n').filter((line) => line !== '').map((line) => ircSendCommand(line, request)).every(Boolean);
  }
  if (request.window !== undefined) {
    noteServiceRequest(data, request.window);
  }
  if (data.length === 0 || !isCapabilityEnabled('labeled-response') || !isCapabilityEnabled('batch')) {
    ircSendRawMessage(data);
    return false;
  }

  const label = createLabel(request);
  ircSendRawMessage(data.startsWith('@') ? `@label=${label};${data.slice(1)}` : `@label=${label} ${data}`);
  return true;
};

/** A command the user issued from the window they are looking at; its replies go back there. */
export const ircSendUserCommand = (data: string): boolean => ircSendCommand(data, { window: getCurrentChannelName() });

let reconnectInFlight: Promise<boolean> | null = null;

/**
 * Preserves SASL credentials. Single-flight: overlapping calls (double click, watchdog racing network-back)
 * join the running one. `isConnecting` is raised before the first await so Connect buttons stay disabled.
 */
export const ircReconnect = (options: { announce?: boolean } = {}): Promise<boolean> =>
  joinReconnect(() => runReconnect(options));

/**
 * STS: replaces the plaintext connection with a TLS one on `port`. Shares ircReconnect's single flight,
 * so a reconnect started meanwhile (network-back, Connect click) is joined instead of racing it for the transport.
 */
export const scheduleSTSUpgrade = (port: number, onFailed: () => void): void => {
  cancelSTSUpgrade();
  stsUpgradeTimeoutId = setTimeout(() => {
    stsUpgradeTimeoutId = null;
    joinReconnect(() => runReconnect({ announce: false, stsPort: port }))
      .then((started) => {
        if (!started) {
          onFailed();
        }
      })
      .catch(onFailed);
  }, STS_UPGRADE_DELAY_MS);
};

const joinReconnect = (start: () => Promise<boolean>): Promise<boolean> => {
  if (reconnectInFlight !== null) {
    return reconnectInFlight;
  }
  reconnectInFlight = start().finally(() => {
    reconnectInFlight = null;
  });
  return reconnectInFlight;
};

const runReconnect = async ({ announce = true, stsPort }: { announce?: boolean; stsPort?: number }): Promise<boolean> => {
  const server = getServer();
  const nick = getCurrentNick();

  if (server === undefined || nick === '') {
    return false;
  }

  // This attempt replaces a retry still waiting; if it fails, the close schedules the next one
  cancelScheduledAttempt();
  setIsConnecting(true);
  try {
    await reconnectAs(stsPort === undefined ? server : withTLS(server, stsPort), nick, announce);
  } catch (err) {
    setIsConnecting(false);
    throw err;
  }
  return true;
};

const reconnectAs = async (server: Server, nick: string, announce: boolean): Promise<void> => {
  if (announce) {
    setAddMessageToAllChannels({
      id: uuidv4(),
      message: i18next.t('kernel.reconnecting'),
      time: new Date().toISOString(),
      category: MessageCategory.info,
      color: MessageColor.info,
    });
  }

  clearInactivityTimeout();
  stopKeepalive();
  disconnectDirect();

  // Needed even when resuming: if the gateway no longer has the session, this connection registers anew
  await restoreCredentials(nick);

  // Everything negotiated stays valid while the gateway keeps the IRC connection
  if (isGatewayMode() && hasGatewaySession()) {
    ircConnect(server, nick, { resumeGatewaySession: true });
    return;
  }

  resetConnectionState();
  ircConnect(server, nick);
};

const restoreCredentials = async (nick: string): Promise<void> => {
  const restored = await restoreSaslCredentials();

  const bouncer = getServer()?.bouncer;
  if (!restored && bouncer !== undefined) {
    try {
      setSaslCredentials(bouncer.account, await decryptPersistent(bouncer.encryptedPassword));
    } catch {
      // Continue without credentials: the bouncer then refuses to bind a network
    }
    return;
  }

  // Fall back to persistent storage
  if (!restored) {
    const encryptedPassword = getEncryptedPassword();
    const passwordNick = getPasswordNick();
    if (encryptedPassword && passwordNick !== undefined && isSameName(passwordNick, nick)) {
      try {
        const password = await decryptPersistent(encryptedPassword);
        setSaslCredentials(nick, password);
      } catch {
        // Continue without credentials
      }
    }
  }
};

// On `online`/tab-visible: mobile freezes the watchdog's timers in the background, so it can't be relied on
export const handleNetworkMaybeBack = (): void => {
  // The wizard owns its connection attempts: a saved server must not start one behind the step being shown
  if (!getIsWizardCompleted() || getServer() === undefined || getCurrentNick() === '') {
    return;
  }

  // Also guards back-to-back `online` + `visibilitychange`: isReconnecting is set synchronously below
  if (isReconnecting || isDirectConnecting()) {
    return;
  }

  // Possibly half-open after a network handoff: a PONG proves it, silence lets the watchdog time out
  if (isDirectConnected()) {
    ircSendRawMessage(`PING :${Date.now()}`);
    return;
  }

  resetInactivityReconnectRetries();
  isReconnecting = true;
  setIsConnecting(true);
  void ircReconnect()
    .then((started) => {
      if (!started) {
        isReconnecting = false;
        setIsConnecting(false);
      }
    })
    .catch(() => {
      isReconnecting = false;
      setIsConnecting(false);
    });
};

let reachabilityListenersBound = false;

const onNetworkOnline = (): void => {
  handleNetworkMaybeBack();
};

const onVisibilityChange = (): void => {
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
    handleNetworkMaybeBack();
  }
};

export const startReachabilityWatch = (): void => {
  if (reachabilityListenersBound || typeof window === 'undefined') {
    return;
  }
  reachabilityListenersBound = true;
  window.addEventListener('online', onNetworkOnline);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
};

export const stopReachabilityWatch = (): void => {
  if (!reachabilityListenersBound) {
    return;
  }
  reachabilityListenersBound = false;
  if (typeof window !== 'undefined') {
    window.removeEventListener('online', onNetworkOnline);
  }
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', onVisibilityChange);
  }
};

/** With the saved password, when NickServ asks after the wizard is done. */
export const ircAutoAuthenticate = async (): Promise<boolean> => {
  const nick = getCurrentNick();
  const encryptedPassword = getEncryptedPassword();
  const passwordNick = getPasswordNick();

  // Already identified, or on the way: a second IDENTIFY only earns "you are already identified"
  if (getSaslState() === 'success' || isIdentifySent()) {
    return false;
  }

  if (!encryptedPassword || passwordNick === undefined || !isSameName(passwordNick, nick)) {
    return false;
  }

  try {
    const password = await decryptPersistent(encryptedPassword);
    ircSendPassword(password);
    return true;
  } catch {
    return false;
  }
};

export { resetInactivityTimeout, clearInactivityTimeout, startKeepalive, stopKeepalive };
