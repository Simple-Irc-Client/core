import { useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useChannelsDrawer, useUsersDrawer } from '@/providers/DrawersContext';
import { Menu, Save, Search, Users } from 'lucide-react';
import { useCurrentStore } from '@features/chat/store/current';
import { isSameName, useSettingsStore, type TimeSettings } from '@features/settings/store/settings';
import { useUsersStore } from '@features/users/store/users';
import { getCurrentNick } from '@features/settings/store/settings';
import { getTopicSetBy, getTopicTime } from '@features/channels/store/channels';
import { ircSendCommand } from '@/network/irc/network';
import { DEBUG_CHANNEL, STATUS_CHANNEL } from '@/config/config';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@shared/components/ui/tooltip';
import { formatDateTime } from '@shared/lib/dateTime';
import type { TFunction } from 'i18next';
import { parseIrcFormatting, renderFormattedSegments } from '@/shared/lib/ircFormatting';
import { getUserDisplayName } from '@shared/lib/displayName';
import { useThemeBackgroundStore } from '@features/themes/themeBackground';
import ChannelSettingsButton from '@features/channels/components/ChannelSettings/ChannelSettingsButton';
import E2eeStatusButton from '@features/e2ee/components/E2eeStatusButton';
import ChannelEncryptionHint from '@features/e2ee/components/ChannelEncryptionHint';
import { openMessageSearch } from '@features/shortcuts/store/shortcuts';
import { cn } from '@shared/lib/utils';

const TOPIC_EDIT_FLAGS = new Set(['q', 'a', 'o']);

const formatTopicTooltip = (channelName: string, t: TFunction, timeSettings: TimeSettings): string | undefined => {
  const topicSetBy = getTopicSetBy(channelName);
  const topicTime = getTopicTime(channelName);

  if (!topicSetBy || !topicTime) {
    return undefined;
  }

  const date = new Date(topicTime * 1000);
  return t('main.topic.setBy', {
    nick: getUserDisplayName(topicSetBy),
    date: formatDateTime(date, timeSettings),
    interpolation: { escapeValue: false },
  });
};

// Keyed by channel and topic: a new topic, or another channel with the same one, drops an unsaved edit
const TopicInput = ({ topic, currentChannelName }: { topic: string; currentChannelName: string }) => {
  const { t } = useTranslation();
  const [editedTopic, setEditedTopic] = useState(topic);
  const timeFormat = useSettingsStore((state) => state.timeFormat);
  const showSeconds = useSettingsStore((state) => state.showSeconds);

  const canEditTopic = useUsersStore((state) => {
    const nick = getCurrentNick();
    const user = state.users.find((u) => u.nick === nick);
    const channel = user?.channels.find((ch) => isSameName(ch.name, currentChannelName));
    return channel?.flags.some((flag) => TOPIC_EDIT_FLAGS.has(flag)) ?? false;
  });

  const handleSaveTopic = () => {
    if (editedTopic !== topic) {
      ircSendCommand(`TOPIC ${currentChannelName} :${editedTopic}`, { window: currentChannelName });
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && canEditTopic) {
      handleSaveTopic();
    }
  };

  const topicTooltip = formatTopicTooltip(currentChannelName, t, { timeFormat, showSeconds });
  const formattedSegments = parseIrcFormatting(topic);
  const backgroundLuminance = useThemeBackgroundStore((s) => s.luminance);

  return (
    <>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <div className="flex-1 min-w-0">
              {canEditTopic ? (
                <Input
                  data-testid="topic-input"
                  value={editedTopic}
                  onChange={(e) => setEditedTopic(e.target.value)}
                  onKeyDown={handleKeyDown}
                  className="min-h-8 h-8"
                  aria-label={t('main.topic.topicInput')}
                />
              ) : (
                <div data-testid="topic-display" className="flex min-h-8 w-full items-center truncate rounded-md px-3 text-sm transition-colors hover:bg-control-hover/50">
                  {renderFormattedSegments(formattedSegments, undefined, backgroundLuminance)}
                </div>
              )}
            </div>
          </TooltipTrigger>
          {topicTooltip && <TooltipContent>{topicTooltip}</TooltipContent>}
        </Tooltip>
      </TooltipProvider>
      {canEditTopic && editedTopic !== topic && (
        <Button variant="ghost" onClick={handleSaveTopic} className="h-8 ml-2" aria-label={t('main.topic.saveTopic')}>
          <Save className="h-4 w-4" />
        </Button>
      )}
    </>
  );
};

const Topic = () => {
  const { t } = useTranslation();
  const topic: string = useCurrentStore((state) => state.topic);
  const currentChannelName = useSettingsStore((state) => state.currentChannelName);
  const currentChannelCategory = useSettingsStore((state) => state.currentChannelCategory);

  const { isChannelsDrawerOpen, toggleChannelsDrawer } = useChannelsDrawer();
  const { isUsersDrawerOpen, toggleUsersDrawer } = useUsersDrawer();

  const isDebugChannel = [DEBUG_CHANNEL, STATUS_CHANNEL].includes(currentChannelName);
  const showUsersToggle = currentChannelCategory === 'channel' || currentChannelCategory === 'priv';
  const isAnyDrawerOpen = isChannelsDrawerOpen || isUsersDrawerOpen;

  return (
    <div className="flex h-12 min-w-0 shrink-0 items-center gap-1 border-b border-border bg-surface-chrome pt-safe pl-safe-4 pr-safe-4">
      <Button
        variant="ghost"
        data-drawer-trigger="channels"
        onClick={toggleChannelsDrawer}
        className={cn('mr-1 h-9 w-9 shrink-0 lg:hidden', isAnyDrawerOpen && 'hidden')}
        aria-label={t('main.topic.toggleChannels')}
      >
        <Menu className="h-4 w-4" />
      </Button>
      <span data-testid="chat-header-name" className="flex shrink-0 items-center gap-1.5 text-sm font-semibold text-foreground">
        {currentChannelName}
      </span>
      {!isDebugChannel && (
        <>
          <span className="mx-1 shrink-0 text-border" aria-hidden="true">|</span>
          <TopicInput key={`${currentChannelName} ${topic}`} topic={topic} currentChannelName={currentChannelName} />
        </>
      )}
      {!isAnyDrawerOpen && (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" onClick={openMessageSearch} className="ml-auto h-9 w-9 shrink-0" aria-label={t('search.open')}>
                <Search className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('search.open')}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
      {!isDebugChannel && !isAnyDrawerOpen && <ChannelSettingsButton channelName={currentChannelName} />}
      {currentChannelCategory === 'priv' && !isAnyDrawerOpen && <E2eeStatusButton channelName={currentChannelName} />}
      {currentChannelCategory === 'channel' && !isAnyDrawerOpen && <ChannelEncryptionHint />}
      {showUsersToggle && (
        <Button
          variant="ghost"
          data-drawer-trigger="users"
          onClick={toggleUsersDrawer}
          className={cn('h-9 w-9 shrink-0 lg:hidden', isAnyDrawerOpen && 'hidden')}
          aria-label={t('main.topic.toggleUsers')}
        >
          <Users className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
};

export default Topic;
