import { markRead } from '@/network/irc/readMarkers';
import { isAppInFront } from '@/runtime/attention';
import { getChannel, getMessages, setClearUnreadMessages } from '@features/channels/store/channels';
import { useCurrentStore } from '@features/chat/store/current';
import { getCurrentChannelName, getCurrentNick, isSameName } from '@features/settings/store/settings';
import { type Message, MessageCategory } from '@shared/types';

/** Something another person wrote: the kind of message the unread count counts */
export const isUnreadCandidate = (message: Message, myNick: string): boolean => {
  const nick = typeof message.nick === 'string' ? message.nick : message.nick?.nick;
  return (message.category === MessageCategory.default || message.category === MessageCategory.me)
    && message.system !== true
    && nick !== undefined
    && !isSameName(nick, myNick);
};

/** The oldest of the last `unreadCount` messages from others: where what the user hasn't seen starts */
export const findFirstUnread = (messages: Message[], unreadCount: number, myNick: string): string | undefined => {
  if (unreadCount <= 0) {
    return undefined;
  }
  const candidates = messages.filter((message) => isUnreadCandidate(message, myNick));
  // More unread than kept: the oldest one kept is as far back as the line can go
  return (candidates.at(-unreadCount) ?? candidates[0])?.id;
};

/** The user reads the window: the new messages line goes above what they haven't seen, which now counts as read */
export const readWindow = (channelName: string): void => {
  const unreadCount = getChannel(channelName)?.unReadMessages ?? 0;
  useCurrentStore.getState().setNewMessagesFrom(findFirstUnread(getMessages(channelName), unreadCount, getCurrentNick()));
  setClearUnreadMessages(channelName);
  markRead(channelName);
};

/** Back in the app: what came into the open window meanwhile gets the line; with nothing new, the line stays */
const onAttentionReturned = (): void => {
  const channelName = getCurrentChannelName();
  if (!isAppInFront() || (getChannel(channelName)?.unReadMessages ?? 0) === 0) {
    return;
  }
  readWindow(channelName);
};

export const startNewMessagesWatch = (): void => {
  globalThis.addEventListener('focus', onAttentionReturned);
  document.addEventListener('visibilitychange', onAttentionReturned);
};

export const stopNewMessagesWatch = (): void => {
  globalThis.removeEventListener('focus', onAttentionReturned);
  document.removeEventListener('visibilitychange', onAttentionReturned);
};
