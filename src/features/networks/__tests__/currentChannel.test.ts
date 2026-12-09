import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ChannelCategory } from '@shared/types';
import { readWindow } from '@features/chat/newMessages';
import { getCurrentChannelCategory, getCurrentChannelName } from '../store/networks';
import { setCurrentChannelName } from '../currentChannel';
import { connectTestNetwork, resetNetworks } from '@/test/networks';

vi.mock('@features/channels/store/channels', () => ({
  getMessages: vi.fn(() => []),
  getTopic: vi.fn(() => ''),
  getTyping: vi.fn(() => []),
}));

vi.mock('@features/users/store/users', () => ({
  flushCurrentUsers: vi.fn(),
}));

vi.mock('@features/chat/newMessages', () => ({
  readWindow: vi.fn(),
}));

describe('setCurrentChannelName', () => {
  beforeEach(() => {
    resetNetworks();
    connectTestNetwork();
    vi.clearAllMocks();
  });

  it('switches the window and reads it', () => {
    setCurrentChannelName('#chan', ChannelCategory.channel);

    expect(getCurrentChannelName()).toBe('#chan');
    expect(getCurrentChannelCategory()).toBe(ChannelCategory.channel);
    expect(readWindow).toHaveBeenCalledWith('#chan');
  });
});
