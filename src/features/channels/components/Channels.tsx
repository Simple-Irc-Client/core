import { useMemo, useState } from 'react';
import { X, Plus } from 'lucide-react';
import { getCurrentChannelName, isSameName, setCurrentChannelName, useSettingsStore, fontSizeClasses } from '@features/settings/store/settings';
import { ChannelCategory, type Channel } from '@shared/types';
import Avatar from '@shared/components/Avatar';
import { serverIcons } from '@/network/irc/servers';
import { useTranslation } from 'react-i18next';
import { CHANNEL_CATEGORY_ORDER, setRemoveChannel, useChannelsStore } from '@features/channels/store/channels';
import { channelsWidth as defaultChannelsWidth } from '@/config/theme';
import { ircJoinChannels, ircPartChannel } from '@/network/irc/network';
import { useChannelsDrawer } from '@/providers/DrawersContext';
import { DEBUG_CHANNEL, STATUS_CHANNEL } from '@/config/config';
import { getChannelListSortedByUsers, useChannelListStore } from '@features/channels/store/channelList';
import { Button } from '@shared/components/ui/button';
import { cn } from '@shared/lib/utils';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@shared/components/ui/tooltip';
import ChannelListDialog from '@shared/components/ChannelListDialog';
import Friends from '@features/friends/components/Friends';
import { unsubscribeDmPresence } from '@features/dmPresence/dmPresence';
import DmPresenceDot from '@features/dmPresence/components/DmPresenceDot';
import AppVersion from './AppVersion';
import ChannelIcon from './ChannelIcon';
import UnreadBadge from './UnreadBadge';
import ConnectionStatus from '@shared/components/ConnectionStatus';

interface ChannelsProps {
  width?: number;
}

// Bounded width: a stalled connection or clock jump can produce huge readings
const formatLagMs = (ms: number): string => {
  if (ms < 1000) {
    return `${ms}ms`;
  }
  const seconds = ms / 1000;
  return seconds < 100 ? `${seconds.toFixed(1)}s` : '99s+';
};

const Channels = ({ width = defaultChannelsWidth }: ChannelsProps) => {
  const { t } = useTranslation();

  const currentChannelName = useSettingsStore((state) => state.currentChannelName);
  const isConnected = useSettingsStore((state) => state.isConnected);
  const fontSize = useSettingsStore((state) => state.fontSize);
  const server = useSettingsStore((state) => state.server);
  const networkName = useSettingsStore((state) => state.networkName);
  // ISUPPORT NETWORK once connected, else the network picked in the wizard
  const network = networkName ?? server?.network;
  const networkIcon = network !== undefined && Object.hasOwn(serverIcons, network) ? serverIcons[network] : undefined;
  const lagMs = useSettingsStore((state) => state.lagMs);
  const showLag = useSettingsStore((state) => state.showLag);
  const openChannelsShort = useChannelsStore((state) => state.openChannelsShortList);
  const fontSizeClass = fontSizeClasses[fontSize];

  const { isChannelsDrawerOpen, toggleChannelsDrawer } = useChannelsDrawer();

  const isChannelListLoadingFinished = useChannelListStore((state) => state.finished);
  const channelListRefusal = useChannelListStore((state) => state.refusal);

  const channelsList = useMemo(() => (isChannelListLoadingFinished ? getChannelListSortedByUsers() : []), [isChannelListLoadingFinished]);

  const [showRemoveChannelIcon, setShowRemoveChannelIcon] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);

  const openChannelNames = useMemo(() => openChannelsShort.map((ch) => ch.name), [openChannelsShort]);

  const groupedChannels = useMemo(() => {
    const groups: { category: ChannelCategory; label: string; channels: Channel[] }[] = [];
    const labelKeys: Record<ChannelCategory, string> = {
      [ChannelCategory.status]: '',
      [ChannelCategory.debug]: '',
      [ChannelCategory.channel]: 'main.channels.categoryChannels',
      [ChannelCategory.priv]: 'main.channels.categoryDirectMessages',
    };

    for (const cat of CHANNEL_CATEGORY_ORDER) {
      const channels = openChannelsShort.filter((ch) => ch.category === cat);
      if (channels.length > 0) {
        groups.push({ category: cat, label: labelKeys[cat], channels });
      }
    }
    if (!groups.some((g) => g.category === ChannelCategory.channel)) {
      const insertIdx = groups.findIndex((g) => g.category === ChannelCategory.priv);
      groups.splice(insertIdx === -1 ? groups.length : insertIdx, 0, { category: ChannelCategory.channel, label: labelKeys[ChannelCategory.channel], channels: [] });
    }
    return groups;
  }, [openChannelsShort]);

  const handleHover = (channel: string, visible: boolean): void => {
    if (visible) {
      setShowRemoveChannelIcon(channel);
    } else {
      setShowRemoveChannelIcon('');
    }
  };

  const handleRemoveChannel = (channel: Channel): void => {
    // Only local state: no PART to wait for
    if (channel.category === ChannelCategory.priv || !isConnected) {
      if (channel.category === ChannelCategory.priv) {
        unsubscribeDmPresence(channel.name);
      }
      setRemoveChannel(channel.name);

      if (isSameName(getCurrentChannelName(), channel.name)) {
        setCurrentChannelName(STATUS_CHANNEL, ChannelCategory.status);
      }
    } else {
      // The row is removed when the server echoes the PART (kernel's onPart)
      ircPartChannel(channel.name);
    }
  };

  const handleJoinChannels = (channels: string[]): void => {
    if (channels.length > 0) {
      ircJoinChannels(channels);
    }
  };

  const handleListItemClick = (channel: Channel): void => {
    // Touch has no hover to reveal the close icon
    setShowRemoveChannelIcon(channel.name);
    setCurrentChannelName(channel.name, channel.category);
    if (globalThis.matchMedia?.('(max-width: 1023px)').matches) {
      toggleChannelsDrawer();
    }
  };

  return (
    <nav
      data-testid="channels-sidebar"
      data-mobile-drawer="channels"
      aria-label={t('main.channels.title')}
      className={cn(
        'flex shrink-0 flex-col overflow-y-auto border-r border-border bg-surface-sidebar pt-safe pl-safe max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:z-30 max-lg:shadow-[var(--shadow-floating)] max-lg:transition-transform max-lg:duration-200',
        isChannelsDrawerOpen ? 'max-lg:visible max-lg:translate-x-0' : 'max-lg:invisible max-lg:-translate-x-full',
      )}
      style={{
        width: `${width}px`,
        minWidth: `${defaultChannelsWidth}px`,
      }}
    >
      <div className="flex-1">
          <div data-drawer-gesture-handle className="flex h-12 shrink-0 touch-pan-y items-center justify-between border-b border-border bg-surface-chrome px-4">
            <div className="flex items-center gap-2 min-w-0 overflow-hidden">
              {networkIcon !== undefined && (
                <span
                  className="h-5 w-5 flex-shrink-0"
                  aria-hidden="true"
                  dangerouslySetInnerHTML={{ __html: networkIcon }}
                />
              )}
              <h3 className={`${fontSizeClass} font-semibold truncate`}>{network ?? t('main.channels.title')}</h3>
            </div>
            {isConnected && showLag && lagMs !== undefined && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      data-testid="lag-indicator"
                      className={cn(
                        'ml-1.5 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium tabular-nums',
                        lagMs < 150 && 'bg-status-positive/10 text-status-positive',
                        lagMs >= 150 && lagMs < 400 && 'bg-status-warning/10 text-status-warning',
                        lagMs >= 400 && 'bg-status-negative/10 text-status-negative',
                      )}
                    >
                      {formatLagMs(lagMs)}
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{t('main.channels.lag', { ms: lagMs })}</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
            {isChannelsDrawerOpen && (
              <Button variant="ghost" onClick={toggleChannelsDrawer} className="h-8 w-8 p-0 lg:hidden flex-shrink-0" aria-label={t('main.channels.closeDrawer')}>
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
          <ConnectionStatus />
          <div>
            {groupedChannels.map((group) => (
              <div key={group.category}>
                {group.label && (
                  <div className="flex items-center justify-between px-4 pt-3 pb-1">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t(group.label)}</span>
                    {group.category === ChannelCategory.channel && (
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              onClick={() => setDialogOpen(true)}
                              disabled={!isConnected}
                              aria-label={t('main.channels.join')}
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>{t('main.channels.join')}</TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    )}
                  </div>
                )}
                {group.channels.map((channel) => (
                  <div
                    key={channel.name}
                    onMouseEnter={() => {
                      handleHover(channel.name, true);
                    }}
                    onMouseLeave={() => {
                      handleHover(channel.name, false);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                    }}
                    className="relative mx-2 select-none rounded-md [-webkit-touch-callout:none]"
                  >
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            aria-label={channel.name}
                            aria-current={isSameName(currentChannelName, channel.name) ? 'page' : undefined}
                            onClick={() => {
                              handleListItemClick(channel);
                            }}
                            className={cn(
                              `flex w-full items-center gap-2 rounded-md py-2 pl-2 pr-10 text-left transition-colors hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-control-pressed ${fontSizeClass}`,
                              isSameName(currentChannelName, channel.name) && 'bg-control-selected text-foreground shadow-[inset_0_0_0_1px_var(--border)]',
                            )}
                          >
                            <span className="min-w-7.5 flex items-center justify-center">
                              <span className="relative inline-flex h-4 w-4">
                                {channel.avatar ? (
                                  <Avatar
                                    src={channel.avatar}
                                    alt={channel.name}
                                    fallback={channel.name.substring(1, 2).toUpperCase()}
                                    className="h-4 w-4"
                                  />
                                ) : (
                                  <ChannelIcon category={channel.category} />
                                )}
                                {channel.category === ChannelCategory.priv && (
                                  <DmPresenceDot nick={channel.name} className="absolute -bottom-0.5 -right-0.5 ring-2 ring-surface-sidebar" />
                                )}
                              </span>
                            </span>
                            <span className="flex-1 min-w-0 flex items-center gap-1.5">
                              <span className="truncate">{channel.displayName || channel.name}</span>
                            </span>
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>{channel.displayName || channel.name}</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                    <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                      {![DEBUG_CHANNEL, STATUS_CHANNEL].includes(channel.name) && (
                        <>
                          {showRemoveChannelIcon !== channel.name && channel.unReadMessages > 0 && (
                            <UnreadBadge channel={channel} />
                          )}
                          {(channel.category === ChannelCategory.channel || channel.category === ChannelCategory.priv) && showRemoveChannelIcon === channel.name && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={t('main.channels.leave', { channel: channel.name })}
                              className="h-7 w-7 rounded-md bg-control-hover/70 text-muted-foreground hover:bg-control-hover hover:text-foreground"
                              onClick={() => {
                                handleRemoveChannel(channel);
                              }}
                            >
                              <X className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ))}
            <Friends fontSizeClass={fontSizeClass} />
          </div>
        </div>
      <AppVersion />
      <ChannelListDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        channelList={channelsList}
        isLoading={!isChannelListLoadingFinished}
        refusal={channelListRefusal}
        onJoin={handleJoinChannels}
        excludeChannels={openChannelNames}
      />
    </nav>
  );
};

export default Channels;
