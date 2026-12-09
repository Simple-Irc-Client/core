import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as networksStore from '@features/networks/store/networks';
import * as attentionFile from '@/runtime/attention';
import * as readMarkersFile from '@/network/irc/readMarkers';
import * as channelsFile from '@features/channels/store/channels';
import { useCurrentStore } from '@features/chat/store/current';
import { findFirstUnread, readWindow, startNewMessagesWatch, stopNewMessagesWatch } from '@features/chat/newMessages';
import { MessageCategory, type ChannelExtended, type Message } from '@shared/types';

const MY_NICK = 'me';

let nextId = 0;
const said = (nick: string, extra: Partial<Message> = {}): Message => ({
  id: `m${nextId++}`,
  message: 'hello',
  nick,
  target: '#chan',
  time: '2026-12-08T10:00:00Z',
  category: MessageCategory.default,
  ...extra,
});

const ids = (messages: Message[]): string[] => messages.map((message) => message.id);

describe('findFirstUnread', () => {
  it('starts at the oldest of the unread messages', () => {
    const messages = [said('alice'), said('bob'), said('alice')];

    expect(findFirstUnread(messages, 2, MY_NICK)).toBe(ids(messages)[1]);
  });

  it('skips what the user wrote and lines that are not chat', () => {
    const unread = said('alice');
    const messages = [said('bob'), unread, said(MY_NICK), said('server', { category: MessageCategory.info }), said('carol', { system: true })];

    expect(findFirstUnread(messages, 1, MY_NICK)).toBe(unread.id);
  });

  it('counts actions as messages', () => {
    const action = said('alice', { category: MessageCategory.me });

    expect(findFirstUnread([said('bob'), action], 1, MY_NICK)).toBe(action.id);
  });

  it('goes no further back than the oldest message kept', () => {
    const messages = [said('alice'), said('bob')];

    expect(findFirstUnread(messages, 5, MY_NICK)).toBe(ids(messages)[0]);
  });

  it('has no start when nothing is unread', () => {
    expect(findFirstUnread([said('alice')], 0, MY_NICK)).toBeUndefined();
  });
});

describe('reading a window', () => {
  let messages: Message[];
  let unreadCount: number;

  beforeEach(() => {
    messages = [said('alice'), said('bob'), said('alice')];
    unreadCount = 2;
    useCurrentStore.setState({ newMessagesFrom: undefined });
    vi.spyOn(channelsFile, 'getChannel').mockImplementation((name) => ({ name, unReadMessages: unreadCount }) as ChannelExtended);
    vi.spyOn(channelsFile, 'getMessages').mockImplementation(() => messages);
    vi.spyOn(channelsFile, 'setClearUnreadMessages').mockImplementation(() => {
      unreadCount = 0;
    });
    vi.spyOn(networksStore, 'getCurrentNick').mockReturnValue(MY_NICK);
    vi.spyOn(networksStore, 'getCurrentChannelName').mockReturnValue('#chan');
    vi.spyOn(readMarkersFile, 'markRead').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('readWindow', () => {
    it('puts the line above the first unread message, then counts the window as read here and on the server', () => {
      readWindow('#chan');

      expect(useCurrentStore.getState().newMessagesFrom).toBe(ids(messages)[1]);
      expect(channelsFile.setClearUnreadMessages).toHaveBeenCalledWith('#chan');
      expect(readMarkersFile.markRead).toHaveBeenCalledWith('#chan');
    });

    it('shows no line in a window with nothing unread', () => {
      useCurrentStore.setState({ newMessagesFrom: 'from-another-window' });
      unreadCount = 0;

      readWindow('#chan');

      expect(useCurrentStore.getState().newMessagesFrom).toBeUndefined();
    });
  });

  describe('coming back to the app', () => {
    beforeEach(() => {
      startNewMessagesWatch();
    });

    afterEach(() => {
      stopNewMessagesWatch();
    });

    const comeBack = (): void => {
      globalThis.dispatchEvent(new Event('focus'));
    };

    it('puts the line above what came into the open window meanwhile', () => {
      vi.spyOn(attentionFile, 'isAppInFront').mockReturnValue(true);

      comeBack();

      expect(useCurrentStore.getState().newMessagesFrom).toBe(ids(messages)[1]);
      expect(readMarkersFile.markRead).toHaveBeenCalledWith('#chan');
    });

    it('keeps the line where it was when nothing new came in', () => {
      vi.spyOn(attentionFile, 'isAppInFront').mockReturnValue(true);
      useCurrentStore.setState({ newMessagesFrom: 'earlier' });
      unreadCount = 0;

      comeBack();

      expect(useCurrentStore.getState().newMessagesFrom).toBe('earlier');
      expect(readMarkersFile.markRead).not.toHaveBeenCalled();
    });

    it('reads nothing while the app is still in the background', () => {
      vi.spyOn(attentionFile, 'isAppInFront').mockReturnValue(false);

      document.dispatchEvent(new Event('visibilitychange'));

      expect(useCurrentStore.getState().newMessagesFrom).toBeUndefined();
      expect(channelsFile.setClearUnreadMessages).not.toHaveBeenCalled();
    });

    it('stops listening once stopped', () => {
      vi.spyOn(attentionFile, 'isAppInFront').mockReturnValue(true);
      stopNewMessagesWatch();

      comeBack();

      expect(readMarkersFile.markRead).not.toHaveBeenCalled();
    });
  });
});

