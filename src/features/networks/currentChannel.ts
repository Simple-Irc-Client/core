// Switching windows: the session remembers it, the window is shown and read

import { type ChannelCategory } from '@shared/types';
import { getMessages, getTopic, getTyping } from '@features/channels/store/channels';
import { readWindow } from '@features/chat/newMessages';
import { useCurrentStore } from '@features/chat/store/current';
import { flushCurrentUsers } from '@features/users/store/users';
import { setCurrentWindow } from './store/networks';

export const setCurrentChannelName = (channelName: string, category: ChannelCategory): void => {
  setCurrentWindow(channelName, category);

  readWindow(channelName);

  useCurrentStore.getState().setUpdateTopic(getTopic(channelName));
  useCurrentStore.getState().setUpdateMessages(getMessages(channelName));
  // Paint the new channel immediately rather than after a queued roster sync
  flushCurrentUsers();
  useCurrentStore.getState().setUpdateTyping(getTyping(channelName));
};
