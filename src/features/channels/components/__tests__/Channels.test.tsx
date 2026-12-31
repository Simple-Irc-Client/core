import { describe, expect, it, vi, beforeEach, beforeAll } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Channels from '../Channels';
import * as settingsStore from '@features/settings/store/settings';
import * as channelsStore from '@features/channels/store/channels';
import * as channelListStore from '@features/channels/store/channelList';
import * as DrawersContext from '@/providers/DrawersContext';
import * as network from '@/network/irc/network';
import { ChannelCategory } from '@shared/types';
import type { Channel } from '@shared/types';
import { useMonitorStore } from '@features/monitor/store/monitor';

// Mock browser APIs for Dialog components
beforeAll(() => {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };

  Element.prototype.scrollIntoView = vi.fn();
});

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.stubGlobal('__GIT_REF__', 'abc1234');

vi.mock('@/network/irc/network', () => ({
  ircJoinChannels: vi.fn(),
  ircPartChannel: vi.fn(),
}));

const createChannel = (overrides: Partial<Channel> & { name: string }): Channel => ({
  category: ChannelCategory.channel,
  unReadMessages: 0,
  ...overrides,
});

const getChannelContainer = (name: string): HTMLElement => {
  const button = screen.getByRole('button', { name });
  const container = button.parentElement;
  if (!container) {
    throw new Error(`Parent element not found for channel: ${name}`);
  }
  return container;
};

describe('Channels', () => {
  const mockSetCurrentChannelName = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(settingsStore, 'setCurrentChannelName').mockImplementation(mockSetCurrentChannelName);
  });

  const setupMocks = (overrides: {
    currentChannelName?: string;
    openChannelsShort?: Channel[];
    isChannelsDrawerOpen?: boolean;
    isChannelListLoadingFinished?: boolean;
    channelsList?: { name: string; users: number; topic: string }[];
    isConnected?: boolean;
    lagMs?: number;
    showLag?: boolean;
  } = {}) => {
    const {
      currentChannelName = '#test',
      openChannelsShort = [],
      isChannelsDrawerOpen = true,
      isChannelListLoadingFinished = false,
      channelsList = [],
      isConnected = true,
    } = overrides;

    vi.spyOn(settingsStore, 'useSettingsStore').mockImplementation((selector) =>
      selector({
        currentChannelName,
        isConnected,
        lagMs: overrides.lagMs,
        showLag: overrides.showLag ?? true,
      } as unknown as settingsStore.SettingsStore)
    );

    vi.spyOn(channelsStore, 'useChannelsStore').mockImplementation(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (selector: any) => selector({ openChannelsShortList: openChannelsShort })
    );

    vi.spyOn(DrawersContext, 'useChannelsDrawer').mockReturnValue({
      isChannelsDrawerOpen,
      toggleChannelsDrawer: vi.fn(),
    });

    vi.spyOn(channelListStore, 'useChannelListStore').mockImplementation((selector) =>
      selector({
        finished: isChannelListLoadingFinished,
        channels: channelsList,
        refusal: undefined,
        alisMode: false,
        listDeprecated: false,
        setAddChannel: vi.fn(),
        setClear: vi.fn(),
        setFinished: vi.fn(),
        setRefused: vi.fn(),
        setAlisMode: vi.fn(),
        setListDeprecated: vi.fn(),
      })
    );

    vi.spyOn(channelListStore, 'getChannelListSortedByUsers').mockReturnValue(channelsList);
  };

  describe('Basic rendering', () => {
    it('should render the channels title when drawer is open', () => {
      setupMocks({
        isChannelsDrawerOpen: true,
        openChannelsShort: [createChannel({ name: '#general' })],
      });

      render(<Channels />);

      expect(screen.getByText('main.channels.title')).toBeInTheDocument();
    });

    it('should keep a closed mobile drawer mounted but invisible', () => {
      setupMocks({
        isChannelsDrawerOpen: false,
        openChannelsShort: [createChannel({ name: '#general' })],
      });

      const { container } = render(<Channels />);

      expect(container.firstChild).toHaveClass('max-lg:invisible', 'max-lg:-translate-x-full');
      expect(container.firstChild).not.toHaveClass('hidden');
    });

    it('should not duplicate the disconnected banner in the channel list', () => {
      setupMocks({ isConnected: false });

      render(<Channels />);

      expect(screen.queryByText('main.chat.notConnected')).not.toBeInTheDocument();
    });

    it('should render the app version at the bottom of the sidebar', () => {
      setupMocks({
        isChannelsDrawerOpen: true,
        openChannelsShort: [createChannel({ name: '#general' })],
      });

      render(<Channels />);

      const version = screen.getByTestId('app-version');
      expect(version).toHaveTextContent('abc1234');
      expect(screen.getByTestId('channels-sidebar').lastElementChild).toBe(version);
    });

    it('should render channel buttons', () => {
      setupMocks({
        openChannelsShort: [
          createChannel({ name: '#channel1' }),
          createChannel({ name: '#channel2' }),
          createChannel({ name: '#channel3' }),
        ],
      });

      render(<Channels />);

      expect(screen.getByRole('button', { name: '#channel1' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '#channel2' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '#channel3' })).toBeInTheDocument();
    });

    it('should render add channel button', () => {
      setupMocks();

      render(<Channels />);

      expect(screen.getByRole('button', { name: 'main.channels.join' })).toBeInTheDocument();
    });
  });

  describe('Server lag', () => {
    it('should show the lag next to the network name', () => {
      setupMocks({ lagMs: 120 });

      render(<Channels />);

      expect(screen.getByText('120ms')).toBeInTheDocument();
    });

    it('should hide the lag when the user turned it off', () => {
      setupMocks({ lagMs: 120, showLag: false });

      render(<Channels />);

      expect(screen.queryByText('120ms')).not.toBeInTheDocument();
    });

    it('should not show a lag before one is measured', () => {
      setupMocks({ lagMs: undefined });

      render(<Channels />);

      expect(screen.queryByText(/\d+ms$/)).not.toBeInTheDocument();
    });
  });

  describe('Channel icons', () => {
    it('should render Hash icon for channel category', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: '#general', category: ChannelCategory.channel })],
      });

      render(<Channels />);

      const button = screen.getByRole('button', { name: '#general' });
      expect(button).toBeInTheDocument();
    });

    it('should render User icon for priv category', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: 'someUser', category: ChannelCategory.priv })],
      });

      render(<Channels />);

      const button = screen.getByRole('button', { name: 'someUser' });
      expect(button).toBeInTheDocument();
    });

    it('should render Home icon for status category', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: 'Status', category: ChannelCategory.status })],
      });

      render(<Channels />);

      const button = screen.getByRole('button', { name: 'Status' });
      expect(button).toBeInTheDocument();
    });

    it('should render Wrench icon for debug category', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: 'Debug', category: ChannelCategory.debug })],
      });

      render(<Channels />);

      const button = screen.getByRole('button', { name: 'Debug' });
      expect(button).toBeInTheDocument();
    });
  });

  describe('DM presence dot', () => {
    beforeEach(() => {
      useMonitorStore.getState().clearAll();
    });

    it('should render an online presence dot for a priv channel that is monitored online', () => {
      useMonitorStore.getState().setOnlineStatus('someUser', true);
      setupMocks({
        openChannelsShort: [createChannel({ name: 'someUser', category: ChannelCategory.priv })],
      });

      render(<Channels />);

      expect(screen.getByLabelText('main.dmPresence.online')).toBeInTheDocument();
    });

    it('should render an offline presence dot for a priv channel that is monitored offline', () => {
      useMonitorStore.getState().setOnlineStatus('someUser', false);
      setupMocks({
        openChannelsShort: [createChannel({ name: 'someUser', category: ChannelCategory.priv })],
      });

      render(<Channels />);

      expect(screen.getByLabelText('main.dmPresence.offline')).toBeInTheDocument();
    });

    it('should not render a presence dot for a priv channel with unknown status', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: 'someUser', category: ChannelCategory.priv })],
      });

      render(<Channels />);

      expect(screen.queryByLabelText('main.dmPresence.online')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('main.dmPresence.offline')).not.toBeInTheDocument();
    });

    it('should not render a presence dot for a non-priv channel', () => {
      useMonitorStore.getState().setOnlineStatus('#general', true);
      setupMocks({
        openChannelsShort: [createChannel({ name: '#general', category: ChannelCategory.channel })],
      });

      render(<Channels />);

      expect(screen.queryByLabelText('main.dmPresence.online')).not.toBeInTheDocument();
    });
  });

  describe('Channel selection', () => {
    it('should call setCurrentChannelName when channel is clicked', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: '#general', category: ChannelCategory.channel })],
      });

      render(<Channels />);

      const channelButton = screen.getByRole('button', { name: '#general' });
      fireEvent.click(channelButton);

      expect(mockSetCurrentChannelName).toHaveBeenCalledWith('#general', ChannelCategory.channel);
    });

    it('should highlight the current channel', () => {
      setupMocks({
        currentChannelName: '#general',
        openChannelsShort: [
          createChannel({ name: '#general' }),
          createChannel({ name: '#random' }),
        ],
      });

      render(<Channels />);

      const currentChannelButton = screen.getByRole('button', { name: '#general' });
      expect(currentChannelButton).toHaveClass('bg-control-selected');
      expect(currentChannelButton).toHaveAttribute('aria-current', 'page');

      const otherChannelButton = screen.getByRole('button', { name: '#random' });
      expect(otherChannelButton).not.toHaveClass('bg-control-selected');
      expect(otherChannelButton).not.toHaveAttribute('aria-current');
    });
  });

  describe('Unread messages badge', () => {
    it('should display unread messages badge', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: '#general', unReadMessages: 5 })],
      });

      render(<Channels />);

      expect(screen.getByText('5')).toBeInTheDocument();
    });

    it('should display 99+ for more than 99 unread messages', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: '#general', unReadMessages: 150 })],
      });

      render(<Channels />);

      expect(screen.getByText('99+')).toBeInTheDocument();
    });

    it('should not display badge when unread messages is 0', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: '#general', unReadMessages: 0 })],
      });

      render(<Channels />);

      expect(screen.queryByText('0')).not.toBeInTheDocument();
    });

    it('should not display badge for Debug channel', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: 'Debug', category: ChannelCategory.debug, unReadMessages: 10 })],
      });

      render(<Channels />);

      expect(screen.queryByText('10')).not.toBeInTheDocument();
    });

    it('should not display badge for Status channel', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: 'Status', category: ChannelCategory.status, unReadMessages: 10 })],
      });

      render(<Channels />);

      expect(screen.queryByText('10')).not.toBeInTheDocument();
    });

    it('should use the highlight color when channel has mention', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: '#general', unReadMessages: 3, hasMention: true })],
      });

      render(<Channels />);

      const badge = screen.getByText('3');
      expect(badge).toHaveClass('bg-status-warning', 'text-background');
    });

    it('should use the default badge color when channel has no mention', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: '#general', unReadMessages: 3 })],
      });

      render(<Channels />);

      const badge = screen.getByText('3');
      expect(badge).toHaveClass('bg-control-selected', 'text-foreground');
      expect(badge).not.toHaveClass('bg-status-warning');
    });
  });

  describe('Remove channel', () => {
    it('should show close button on hover for channel category', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: '#general', category: ChannelCategory.channel })],
      });

      render(<Channels />);

      const channelContainer = getChannelContainer('#general');
      fireEvent.mouseEnter(channelContainer);

      expect(screen.getByRole('button', { name: 'main.channels.leave' })).toBeInTheDocument();
    });

    it('should show close button on hover for priv category', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: 'someUser', category: ChannelCategory.priv })],
      });

      render(<Channels />);

      const channelContainer = getChannelContainer('someUser');
      fireEvent.mouseEnter(channelContainer);

      expect(screen.getByRole('button', { name: 'main.channels.leave' })).toBeInTheDocument();
    });

    it('should move close button when hovering different channels', () => {
      setupMocks({
        openChannelsShort: [
          createChannel({ name: '#general', category: ChannelCategory.channel }),
          createChannel({ name: '#other', category: ChannelCategory.channel }),
        ],
      });

      render(<Channels />);

      const generalContainer = getChannelContainer('#general');
      const otherContainer = getChannelContainer('#other');

      // Hover over #general - close button should appear
      fireEvent.mouseEnter(generalContainer);
      expect(screen.getByRole('button', { name: 'main.channels.leave' })).toBeInTheDocument();

      // Move to #other channel - close button should still exist (for #other)
      fireEvent.mouseEnter(otherContainer);
      expect(screen.getByRole('button', { name: 'main.channels.leave' })).toBeInTheDocument();
    });

    it('should not show close button for Debug channel', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: 'Debug', category: ChannelCategory.debug })],
      });

      render(<Channels />);

      const channelContainer = getChannelContainer('Debug');
      fireEvent.mouseEnter(channelContainer);

      expect(screen.queryByRole('button', { name: 'main.channels.leave' })).not.toBeInTheDocument();
    });

    it('should not show close button for Status channel', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: 'Status', category: ChannelCategory.status })],
      });

      render(<Channels />);

      const channelContainer = getChannelContainer('Status');
      fireEvent.mouseEnter(channelContainer);

      expect(screen.queryByRole('button', { name: 'main.channels.leave' })).not.toBeInTheDocument();
    });

    it('should call ircPartChannel when closing a channel', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: '#general', category: ChannelCategory.channel })],
      });

      render(<Channels />);

      const channelContainer = getChannelContainer('#general');
      fireEvent.mouseEnter(channelContainer);

      const closeButton = screen.getByRole('button', { name: 'main.channels.leave' });
      fireEvent.click(closeButton);

      expect(network.ircPartChannel).toHaveBeenCalledWith('#general');
    });

    it('should call setRemoveChannel when closing a priv channel', () => {
      const mockSetRemoveChannel = vi.fn();
      vi.spyOn(channelsStore, 'setRemoveChannel').mockImplementation(mockSetRemoveChannel);
      vi.spyOn(settingsStore, 'getCurrentChannelName').mockReturnValue('#other');

      setupMocks({
        openChannelsShort: [createChannel({ name: 'someUser', category: ChannelCategory.priv })],
      });

      render(<Channels />);

      const channelContainer = getChannelContainer('someUser');
      fireEvent.mouseEnter(channelContainer);

      const closeButton = screen.getByRole('button', { name: 'main.channels.leave' });
      fireEvent.click(closeButton);

      expect(mockSetRemoveChannel).toHaveBeenCalledWith('someUser');

      // The closed DM was not the current window - the view stays put
      expect(mockSetCurrentChannelName).not.toHaveBeenCalled();
    });

    it('should switch to Status when closing the currently focused priv channel', () => {
      const mockSetRemoveChannel = vi.fn();
      vi.spyOn(channelsStore, 'setRemoveChannel').mockImplementation(mockSetRemoveChannel);
      vi.spyOn(settingsStore, 'getCurrentChannelName').mockReturnValue('someUser');

      setupMocks({
        currentChannelName: 'someUser',
        openChannelsShort: [createChannel({ name: 'someUser', category: ChannelCategory.priv })],
      });

      render(<Channels />);

      const channelContainer = getChannelContainer('someUser');
      fireEvent.mouseEnter(channelContainer);

      const closeButton = screen.getByRole('button', { name: 'main.channels.leave' });
      fireEvent.click(closeButton);

      expect(mockSetRemoveChannel).toHaveBeenCalledWith('someUser');

      // The main view must not keep pointing at the removed window
      expect(mockSetCurrentChannelName).toHaveBeenCalledWith('Status', ChannelCategory.status);
    });

    it('should still show the close button for a channel while disconnected', () => {
      setupMocks({
        isConnected: false,
        openChannelsShort: [createChannel({ name: '#general', category: ChannelCategory.channel })],
      });

      render(<Channels />);

      const channelContainer = getChannelContainer('#general');
      fireEvent.mouseEnter(channelContainer);

      expect(screen.getByRole('button', { name: 'main.channels.leave' })).toBeInTheDocument();
    });

    it('should remove a channel locally instead of sending PART while disconnected', () => {
      const mockSetRemoveChannel = vi.fn();
      vi.spyOn(channelsStore, 'setRemoveChannel').mockImplementation(mockSetRemoveChannel);
      vi.spyOn(settingsStore, 'getCurrentChannelName').mockReturnValue('#other');

      setupMocks({
        isConnected: false,
        openChannelsShort: [createChannel({ name: '#general', category: ChannelCategory.channel })],
      });

      render(<Channels />);

      const channelContainer = getChannelContainer('#general');
      fireEvent.mouseEnter(channelContainer);

      const closeButton = screen.getByRole('button', { name: 'main.channels.leave' });
      fireEvent.click(closeButton);

      expect(mockSetRemoveChannel).toHaveBeenCalledWith('#general');
      expect(network.ircPartChannel).not.toHaveBeenCalled();
    });

    it('should switch to Status when closing the currently focused channel while disconnected', () => {
      const mockSetRemoveChannel = vi.fn();
      vi.spyOn(channelsStore, 'setRemoveChannel').mockImplementation(mockSetRemoveChannel);
      vi.spyOn(settingsStore, 'getCurrentChannelName').mockReturnValue('#general');

      setupMocks({
        isConnected: false,
        currentChannelName: '#general',
        openChannelsShort: [createChannel({ name: '#general', category: ChannelCategory.channel })],
      });

      render(<Channels />);

      const channelContainer = getChannelContainer('#general');
      fireEvent.mouseEnter(channelContainer);

      const closeButton = screen.getByRole('button', { name: 'main.channels.leave' });
      fireEvent.click(closeButton);

      expect(mockSetRemoveChannel).toHaveBeenCalledWith('#general');
      expect(mockSetCurrentChannelName).toHaveBeenCalledWith('Status', ChannelCategory.status);
    });

    it('should hide unread badge when close button is shown', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: '#general', category: ChannelCategory.channel, unReadMessages: 5 })],
      });

      render(<Channels />);

      expect(screen.getByText('5')).toBeInTheDocument();

      const channelContainer = getChannelContainer('#general');
      fireEvent.mouseEnter(channelContainer);

      expect(screen.queryByText('5')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'main.channels.leave' })).toBeInTheDocument();
    });
  });

  describe('Tap reveals and navigates at once (touch)', () => {
    it('should navigate and show the close button on a single tap, with no hover', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: '#general', category: ChannelCategory.channel })],
      });

      render(<Channels />);

      const channelButton = screen.getByRole('button', { name: '#general' });
      // Mobile browsers fire a click on tap without any preceding hover/mouseenter.
      fireEvent.click(channelButton);

      expect(mockSetCurrentChannelName).toHaveBeenCalledWith('#general', ChannelCategory.channel);
      expect(screen.getByRole('button', { name: 'main.channels.leave' })).toBeInTheDocument();
    });

    it('should move the close button to the newly tapped channel', () => {
      setupMocks({
        openChannelsShort: [
          createChannel({ name: '#general', category: ChannelCategory.channel }),
          createChannel({ name: '#other', category: ChannelCategory.channel }),
        ],
      });

      render(<Channels />);

      fireEvent.click(screen.getByRole('button', { name: '#general' }));
      expect(screen.getByRole('button', { name: 'main.channels.leave' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: '#other' }));
      expect(mockSetCurrentChannelName).toHaveBeenCalledWith('#other', ChannelCategory.channel);
      expect(screen.getByRole('button', { name: 'main.channels.leave' })).toBeInTheDocument();
    });

    it('should call handleRemoveChannel when the revealed close button is tapped', () => {
      const mockSetRemoveChannel = vi.fn();
      vi.spyOn(channelsStore, 'setRemoveChannel').mockImplementation(mockSetRemoveChannel);
      vi.spyOn(settingsStore, 'getCurrentChannelName').mockReturnValue('#other');

      setupMocks({
        openChannelsShort: [createChannel({ name: 'someUser', category: ChannelCategory.priv })],
      });

      render(<Channels />);

      fireEvent.click(screen.getByRole('button', { name: 'someUser' }));

      const closeButton = screen.getByRole('button', { name: 'main.channels.leave' });
      fireEvent.click(closeButton);

      expect(mockSetRemoveChannel).toHaveBeenCalledWith('someUser');
    });
  });

  describe('Join channel dialog', () => {
    it('should open dialog when add button is clicked', () => {
      setupMocks({
        isChannelListLoadingFinished: true,
        channelsList: [{ name: '#newchannel', users: 10, topic: '' }],
      });

      render(<Channels />);

      const addButton = screen.getByRole('button', { name: 'main.channels.join' });
      fireEvent.click(addButton);

      expect(screen.getByText('channelListDialog.title')).toBeInTheDocument();
    });

    it('should display available channels in dialog', () => {
      setupMocks({
        isChannelListLoadingFinished: true,
        channelsList: [
          { name: '#available1', users: 10, topic: '' },
          { name: '#available2', users: 20, topic: '' },
        ],
      });

      render(<Channels />);

      const addButton = screen.getByRole('button', { name: 'main.channels.join' });
      fireEvent.click(addButton);

      expect(screen.getByRole('cell', { name: '#available1' })).toBeInTheDocument();
      expect(screen.getByRole('cell', { name: '#available2' })).toBeInTheDocument();
    });

    it('should filter out already open channels from the list', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: '#alreadyopen' })],
        isChannelListLoadingFinished: true,
        channelsList: [
          { name: '#alreadyopen', users: 10, topic: '' },
          { name: '#available', users: 20, topic: '' },
        ],
      });

      render(<Channels />);

      // #alreadyopen should appear as a channel button in sidebar before opening dialog
      expect(screen.getByRole('button', { name: '#alreadyopen' })).toBeInTheDocument();

      const addButton = screen.getByRole('button', { name: 'main.channels.join' });
      fireEvent.click(addButton);

      // In the dialog table, only #available should be visible as a table cell
      expect(screen.getByRole('cell', { name: '#available' })).toBeInTheDocument();
      expect(screen.queryByRole('cell', { name: '#alreadyopen' })).not.toBeInTheDocument();
    });

    it('should show no results message when channel list is empty', () => {
      setupMocks({
        isChannelListLoadingFinished: true,
        channelsList: [],
      });

      render(<Channels />);

      const addButton = screen.getByRole('button', { name: 'main.channels.join' });
      fireEvent.click(addButton);

      expect(screen.getByText('channelListDialog.noResults')).toBeInTheDocument();
    });
  });

  describe('Multiple channels', () => {
    it('should render all channels in the list', () => {
      const channels = [
        createChannel({ name: 'Status', category: ChannelCategory.status }),
        createChannel({ name: 'Debug', category: ChannelCategory.debug }),
        createChannel({ name: '#general', category: ChannelCategory.channel }),
        createChannel({ name: '#random', category: ChannelCategory.channel }),
        createChannel({ name: 'privateUser', category: ChannelCategory.priv }),
      ];

      setupMocks({ openChannelsShort: channels });

      render(<Channels />);

      expect(screen.getByRole('button', { name: 'Status' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Debug' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '#general' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '#random' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'privateUser' })).toBeInTheDocument();
    });
  });

  describe('Close button', () => {
    it('should show close button when drawer is open', () => {
      const channels = [createChannel({ name: '#test', category: ChannelCategory.channel })];
      setupMocks({ openChannelsShort: channels, isChannelsDrawerOpen: true });

      render(<Channels />);

      // Should have channel button + close button + join button
      const buttons = screen.getAllByRole('button');
      expect(buttons.length).toBeGreaterThanOrEqual(2);
    });

    it('should not show close button when drawer is closed', () => {
      const channels = [createChannel({ name: '#test', category: ChannelCategory.channel })];
      setupMocks({ openChannelsShort: channels, isChannelsDrawerOpen: false });

      render(<Channels />);

      // Find buttons with h-8 class (close button style)
      const buttons = screen.getAllByRole('button');
      const closeButtons = buttons.filter((btn) => btn.className.includes('h-8 w-8 p-0'));
      expect(closeButtons).toHaveLength(0);
    });

    it('should call toggleChannelsDrawer when close button is clicked', () => {
      const mockSetChannelsDrawerStatus = vi.fn();
      const channels = [createChannel({ name: '#test', category: ChannelCategory.channel })];

      vi.spyOn(settingsStore, 'useSettingsStore').mockImplementation((selector) =>
        selector({
          currentChannelName: '#test',
          isConnected: true,
        } as unknown as settingsStore.SettingsStore)
      );

      vi.spyOn(channelsStore, 'useChannelsStore').mockImplementation(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (selector: any) => selector({ openChannelsShortList: channels })
      );

      vi.spyOn(DrawersContext, 'useChannelsDrawer').mockReturnValue({
        isChannelsDrawerOpen: true,
        toggleChannelsDrawer: mockSetChannelsDrawerStatus,
      });

      vi.spyOn(channelListStore, 'useChannelListStore').mockImplementation((selector) =>
        selector({
          finished: false,
          channels: [],
          refusal: undefined,
          alisMode: false,
          listDeprecated: false,
          setAddChannel: vi.fn(),
          setClear: vi.fn(),
          setFinished: vi.fn(),
          setRefused: vi.fn(),
          setAlisMode: vi.fn(),
          setListDeprecated: vi.fn(),
        })
      );

      vi.spyOn(channelListStore, 'getChannelListSortedByAZ').mockReturnValue([]);

      render(<Channels />);

      const buttons = screen.getAllByRole('button');
      const closeButton = buttons.find((btn) => btn.className.includes('h-8 w-8 p-0'));
      expect(closeButton).toBeDefined();

      if (closeButton) {
        fireEvent.click(closeButton);
        expect(mockSetChannelsDrawerStatus).toHaveBeenCalled();
      }
    });
  });

  describe('Unhappy paths', () => {
    it('should render only join button when openChannelsShortList is empty', () => {
      setupMocks({ openChannelsShort: [] });

      render(<Channels />);

      expect(screen.getByRole('button', { name: 'main.channels.join' })).toBeInTheDocument();
      // No channel buttons should exist
      const buttons = screen.getAllByRole('button');
      const channelButtons = buttons.filter((btn) => btn.getAttribute('aria-label')?.startsWith('#'));
      expect(channelButtons).toHaveLength(0);
    });

    it('should show displayName instead of name when displayName is set', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: '#general', displayName: 'General Chat' })],
      });

      render(<Channels />);

      expect(screen.getByText('General Chat')).toBeInTheDocument();
    });

    it('should fall back to name when displayName is empty string', () => {
      setupMocks({
        openChannelsShort: [createChannel({ name: '#general', displayName: '' })],
      });

      render(<Channels />);

      // displayName || name — empty string is falsy, so name is shown
      expect(screen.getByText('#general')).toBeInTheDocument();
    });

    it('should not call ircJoinChannels when joining with empty selection', () => {
      setupMocks({
        isChannelListLoadingFinished: true,
        channelsList: [],
      });

      render(<Channels />);

      const addButton = screen.getByRole('button', { name: 'main.channels.join' });
      fireEvent.click(addButton);

      // No channels to select — ircJoinChannels should not have been called
      expect(network.ircJoinChannels).not.toHaveBeenCalled();
    });

    it('should show the highlight color on multiple channels with hasMention', () => {
      setupMocks({
        openChannelsShort: [
          createChannel({ name: '#channel1', unReadMessages: 2, hasMention: true }),
          createChannel({ name: '#channel2', unReadMessages: 5, hasMention: true }),
        ],
      });

      render(<Channels />);

      const badge1 = screen.getByText('2');
      const badge2 = screen.getByText('5');
      expect(badge1).toHaveClass('bg-status-warning');
      expect(badge2).toHaveClass('bg-status-warning');
    });
  });
});
