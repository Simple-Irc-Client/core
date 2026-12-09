import i18next from '@/app/i18n';
import { DEBUG_CHANNEL, STATUS_CHANNEL } from '@/config/config';
import { MessageColor } from '@/config/theme';
import { startCapNegotiation } from '@/network/irc/capabilities';
import { type IrcContext, type IrcHandlers } from '@/network/irc/kernel/context';
import { clearChannelWhoRequests } from '@/network/irc/kernel/core/who';
import { resetChannelListRequest } from '@/network/irc/kernel/core/list';
import { toUsername } from '@/network/irc/helpers';
import { forgetGatewaySession, hasGatewaySession, rememberGatewaySession, takeExpectedGatewayHello } from '@/network/irc/gatewaySession';
import { expectServerClose, getIsReconnecting, handleReconnectFailure, ircJoinChannels, ircSendRawMessage, reconnectUnlessServerClosed, resetConnectionState, resetInactivityReconnectRetries, scheduleSTSUpgrade, startKeepalive, stopConnectionTimers } from '@/network/irc/network';
import { clearLabels } from '@/network/irc/labels';
import { announcePresence } from '@/network/irc/preAway';
import { registrationNick, watchWantedNick } from '@features/nickRegain/nickRegain';
import { clearSaslCredentials, getNickServFallbackCredentials, markIdentifySent } from '@/network/irc/sasl';
import { serviceMessage } from '@/network/irc/services';
import { clearPendingSTSUpgrade, getPendingSTSUpgrade, hasExhaustedSTSRetries, incrementSTSRetries, resetSTSRetries } from '@/network/irc/sts';
import { clearAllTyping, existChannel, getChannelsToAutoJoin, getOpenChannelNames, setAddChannel, setAddMessage, setAddMessageToAllChannels, loadSavedChannels } from '@features/channels/store/channels';
import { resetDmPresenceSubscription, subscribeDmPresenceOnRegistration } from '@features/dmPresence/dmPresence';
import { clearIncomingState } from '@features/e2ee/incoming';
import { endAllSessions } from '@features/e2ee/session';
import { resetFriendsSubscription, subscribeFriendsOnRegistration } from '@features/friends/friends';
import { clearMonitorList } from '@features/monitor/store/monitor';
import { getCurrentChannelName, getCurrentNick, getIsWizardCompleted, getServer, isSameName, setConnectedTime, setCurrentChannelName, setIsConnected, setIsConnecting, setLagMs, setWizardProgress } from '@features/settings/store/settings';
import { ChannelCategory, MessageCategory } from '@shared/types';
import { v4 as uuidv4 } from 'uuid';

// Transport errors (TLS failure, refused): 'close' that follows only says "Disconnected"
export const handleError = (eventLine: string): void => {
  const message = eventLine || i18next.t('kernel.connectionError', { defaultValue: 'Connection error' });
  setAddMessage({
    id: uuidv4(),
    message,
    target: STATUS_CHANNEL,
    time: new Date().toISOString(),
    category: MessageCategory.error,
  });
};

export const handleConnect = (): void => {
  void loadSavedChannels();
  clearChannelWhoRequests();
  clearLabels();
  if (import.meta.env.DEV) {
    setAddChannel(DEBUG_CHANNEL, ChannelCategory.debug);
  }
  setAddChannel(STATUS_CHANNEL, ChannelCategory.status);
  // Show Status on connect, but never steal the view from a window the user is reading (reconnects, restored windows)
  const current = getCurrentChannelName();
  const viewingRealWindow = existChannel(current) && !isSameName(current, STATUS_CHANNEL);
  if (!viewingRealWindow) {
    setCurrentChannelName(STATUS_CHANNEL, ChannelCategory.status);
  }

  // Registration starts only here for both transports; a second CAP negotiation caused "Registration Timeout"
  startCapNegotiation();
  const nick = registrationNick();
  const serverPassword = getServer()?.serverPassword;

  ircSendRawMessage('CAP LS 302');
  if (serverPassword) {
    ircSendRawMessage(`PASS ${serverPassword}`);
  }
  ircSendRawMessage(`NICK ${nick}`);
  ircSendRawMessage(`USER ${toUsername(nick)} 0 * :${nick}`);
};

export const handleConnected = (): void => {
  setIsConnecting(false);
  setIsConnected(true);
  setConnectedTime(Math.floor(Date.now() / 1000));

  // Friends re-subscribe and the channel list is asked for once, at end of MOTD
  resetFriendsSubscription();
  resetDmPresenceSubscription();
  resetChannelListRequest();

  startKeepalive();

  resetInactivityReconnectRetries();

  clearPendingSTSUpgrade();
  resetSTSRetries();

  // NickServ fallback when SASL wasn't used or failed; a bouncer account's password is not for the network's NickServ
  const nickServCredentials = getNickServFallbackCredentials();
  if (nickServCredentials) {
    if (getServer()?.bouncer === undefined) {
      markIdentifySent();
      ircSendRawMessage(serviceMessage('NickServ', `IDENTIFY ${nickServCredentials.account} ${nickServCredentials.password}`));
    }
    clearSaslCredentials();
  }

  setAddMessageToAllChannels({
    id: uuidv4(),
    message: i18next.t('kernel.connected'),
    time: new Date().toISOString(),
    category: MessageCategory.info,
    color: MessageColor.info,
  });

  // The user may have come back while registration was still running
  announcePresence();

  // The wizard handles channel selection itself
  if (getIsWizardCompleted()) {
    const channels = getChannelsToAutoJoin();
    if (channels.length > 0) {
      ircJoinChannels(channels);
    }
  }
};

const GATEWAY_HELLO = /^:sic-gateway (SESSION|RESUMED) (\S+)$/;

/**
 * The first line on a gateway connection: a new session's token, or confirmation that this page's session was
 * resumed. Returns whether the line was the gateway's own.
 */
export const handleGatewayHello = (line: string): boolean => {
  const expected = takeExpectedGatewayHello();
  if (expected === null) {
    return false;
  }

  const [, kind, value = ''] = GATEWAY_HELLO.exec(line) ?? [];
  if (kind === 'RESUMED' && expected === 'resume') {
    handleResumed(value === 'complete');
    return true;
  }

  if (kind === 'SESSION') {
    rememberGatewaySession(value);
  } else {
    forgetGatewaySession();
  }

  // The gateway no longer had the session (expired, or the gateway restarted): register on this connection
  if (expected === 'resume') {
    resetConnectionState();
    handleConnect();
  }
  return kind === 'SESSION';
};

/** The gateway reattached this page to the IRC connection it kept; registration and channels are still in place. */
export const handleResumed = (complete: boolean): void => {
  setIsConnecting(false);
  setIsConnected(true);

  startKeepalive();
  resetInactivityReconnectRetries();

  // Joins, parts or a peer's quit may be among the dropped lines
  if (!complete) {
    endAllSessions();
    clearIncomingState();
    for (const channel of getOpenChannelNames()) {
      ircSendRawMessage(`NAMES ${channel}`);
    }
  }

  // The connection the gateway kept may have been registered in the background
  announcePresence();

  // Presence was cleared with the WebSocket; subscribing again makes the server report it anew
  resetFriendsSubscription();
  subscribeFriendsOnRegistration();
  resetDmPresenceSubscription();
  subscribeDmPresenceOnRegistration();
  watchWantedNick();

  setAddMessageToAllChannels({
    id: uuidv4(),
    message: i18next.t(complete ? 'kernel.resumed' : 'kernel.resumedPartial'),
    time: new Date().toISOString(),
    category: MessageCategory.info,
    color: MessageColor.info,
  });
};

export const handleDisconnected = (): void => {
  stopConnectionTimers();

  const stsUpgrade = getPendingSTSUpgrade();
  if (stsUpgrade) {
    handleSocketClose();
    return;
  }

  // A failed reconnect attempt: network.ts schedules the next retry
  if (getIsReconnecting()) {
    handleReconnectFailure();
    return;
  }

  setIsConnecting(false);
  setIsConnected(false);
  setLagMs(undefined);
  clearAllTyping();

  // A connection the gateway may resume keeps its state until the reconnect learns whether it was resumed
  if (!hasGatewaySession()) {
    resetConnectionState();
  }

  // MONITOR/WATCH dies with the socket, so stale presence can't be vouched for
  clearMonitorList();

  resetSTSRetries();

  setAddMessageToAllChannels({
    id: uuidv4(),
    message: i18next.t('kernel.disconnected'),
    time: new Date().toISOString(),
    category: MessageCategory.info,
    color: MessageColor.info,
  });

  reconnectUnlessServerClosed();
};

/** IRC socket close (not the WebSocket); drives the STS upgrade reconnect. */
export const handleSocketClose = (): void => {
  const stsUpgrade = getPendingSTSUpgrade();
  if (stsUpgrade) {
    if (hasExhaustedSTSRetries()) {
      clearPendingSTSUpgrade();
      resetSTSRetries();
      setIsConnecting(false);
      setAddMessageToAllChannels({
        id: uuidv4(),
        message: i18next.t('kernel.stsUpgradeFailed'),
        time: new Date().toISOString(),
        category: MessageCategory.error,
        color: MessageColor.error,
      });
      return;
    }

    incrementSTSRetries();
    // Kept pending so handleDisconnected doesn't show "Disconnected"; cleared on the TLS 001

    const server = getServer();
    const nick = getCurrentNick();

    if (server && nick) {
      setIsConnecting(true);
      // A failed attempt counts like a close: retried until the STS retries run out
      scheduleSTSUpgrade(stsUpgrade.port, handleSocketClose);
    }
  }
};

// ERROR :Closing Link: [1.1.1.1] (Registration Timeout)
// ERROR :Closing Link: [unknown@185.251.84.36] (SSL_do_accept failed)
export const onError = (ctx: IrcContext): void => {
  const message = ctx.trailing();

  // The server sends ERROR when we disconnect for the STS upgrade
  if (getPendingSTSUpgrade()) {
    return;
  }
  expectServerClose();

  setAddMessageToAllChannels({
    id: ctx.tags.msgid ?? uuidv4(),
    message,
    time: new Date().toISOString(),
    category: MessageCategory.error,
    color: MessageColor.error,
  });

  if (!getIsWizardCompleted()) {
    setWizardProgress(0, i18next.t('wizard.loading.error', { message }));
  }
};

export const handlers: IrcHandlers = {
  ERROR: onError,
};
