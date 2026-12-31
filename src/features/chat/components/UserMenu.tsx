import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { User as UserIcon, MessageSquare, Moon, Sun, LogIn, LogOut, ArrowLeftRight, Network, Keyboard, Settings, ChevronDown } from 'lucide-react';
import { useSettingsStore, resetAndGoToStart, changeServer, toggleDarkMode } from '@features/settings/store/settings';
import { ircReconnect } from '@/network/irc/network';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@shared/components/ui/dropdown-menu';
import { useAwayMessagesStore } from '@features/channels/store/awayMessages';
import { openShortcutsHelp } from '@features/shortcuts/store/shortcuts';
import ProfileSettings from '@features/settings/components/ProfileSettings/ProfileSettings';
import AwayMessages from '@features/channels/components/AwayMessages';
import BouncerNetworksDialog from '@features/bouncer/components/BouncerNetworksDialog';
import { useIsOnAlternativeNick } from '@features/nickRegain/useIsOnAlternativeNick';
import Avatar from '@shared/components/Avatar';
import { shortenInMiddle } from '@shared/lib/shortenInMiddle';
import { Button } from '@shared/components/ui/button';

// Cut in the middle, not at the end, where an alternative nick has the suffix that tells it apart
const MAX_NICK_LABEL_LENGTH = 16;

// The avatar alone does not say that it opens a menu
const menuChevron = (
  <span data-testid="user-menu-chevron" className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-surface-content text-foreground ring-1 ring-border" aria-hidden="true">
    <ChevronDown className="h-3.5 w-3.5" strokeWidth={2.25} />
  </span>
);

const UserMenu = () => {
  const { t } = useTranslation();
  const [profileDialogOpen, setProfileDialogOpen] = useState(false);
  const [awayDialogOpen, setAwayDialogOpen] = useState(false);
  const [bouncerNetworksDialogOpen, setBouncerNetworksDialogOpen] = useState(false);

  const nick = useSettingsStore((state) => state.nick);
  const currentUserAvatar = useSettingsStore((state) => state.currentUserAvatar);
  const isAway = useSettingsStore((state) => state.currentUserFlags.includes('away'));
  const isConnected = useSettingsStore((state) => state.isConnected);
  const isConnecting = useSettingsStore((state) => state.isConnecting);
  const isDarkMode = useSettingsStore((state) => state.isDarkMode);
  const isOnBouncer = useSettingsStore((state) => state.server?.bouncer !== undefined);
  const awayMessagesCount = useAwayMessagesStore((state) => state.messages.length);
  const isOnAlternativeNick = useIsOnAlternativeNick();

  return (
    <>
      <div className="relative" data-testid="user-menu">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {isConnected ? (
              <button
                type="button"
                data-avatar-button
                aria-label={isOnAlternativeNick ? t('main.toolbar.userMenuAs', { nick }) : t('main.toolbar.userMenu')}
                className={`flex shrink-0 items-center gap-2 rounded-full hover:ring-2 hover:ring-ring/50 focus:outline-hidden focus:ring-2 focus:ring-ring ${isOnAlternativeNick ? 'sm:pr-3' : ''}`}
              >
                <span className="relative">
                  <Avatar className="h-10 w-10" src={currentUserAvatar} alt={nick} fallback={nick.substring(0, 1).toUpperCase()} />
                  {menuChevron}
                </span>
                {isOnAlternativeNick && (
                  <span data-testid="user-menu-nick" title={nick} className="hidden whitespace-nowrap text-sm font-medium sm:inline">
                    {shortenInMiddle(nick, MAX_NICK_LABEL_LENGTH)}
                  </span>
                )}
              </button>
            ) : (
              <Button type="button" variant="ghost" size="icon" data-avatar-button aria-label={t('main.toolbar.userMenu')} className="shrink-0">
                <Settings aria-hidden="true" />
              </Button>
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onClick={() => setProfileDialogOpen(true)}>
              <UserIcon className="mr-2 h-4 w-4" />
              {t('profileSettings.title')}
            </DropdownMenuItem>
            {awayMessagesCount > 0 && (
              <DropdownMenuItem onClick={() => setAwayDialogOpen(true)}>
                <MessageSquare className="mr-2 h-4 w-4" />
                {t('currentUser.awayMessages')}
                <span className="ml-auto rounded-full bg-status-negative px-1.5 py-0.5 text-xs text-background">
                  {awayMessagesCount}
                </span>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={toggleDarkMode}>
              {isDarkMode ? (
                <Sun className="mr-2 h-4 w-4" />
              ) : (
                <Moon className="mr-2 h-4 w-4" />
              )}
              {isDarkMode ? t('currentUser.lightMode') : t('currentUser.darkMode')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={openShortcutsHelp}>
              <Keyboard className="mr-2 h-4 w-4" />
              {t('currentUser.keyboardShortcuts')}
            </DropdownMenuItem>
            {isConnected && isOnBouncer && (
              <DropdownMenuItem onClick={() => setBouncerNetworksDialogOpen(true)}>
                <Network className="mr-2 h-4 w-4" />
                {t('currentUser.bouncerNetworks')}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            {isConnected ? (
              <DropdownMenuItem onClick={() => resetAndGoToStart(true)}>
                <LogOut className="mr-2 h-4 w-4" />
                {t('currentUser.disconnect')}
              </DropdownMenuItem>
            ) : (
              <>
                <DropdownMenuItem onClick={() => ircReconnect()} disabled={isConnecting}>
                  <LogIn className="mr-2 h-4 w-4" />
                  {isConnecting ? t('currentUser.connecting') : t('currentUser.connect')}
                </DropdownMenuItem>
                {!isConnecting && (
                  <DropdownMenuItem onClick={changeServer}>
                    <ArrowLeftRight className="mr-2 h-4 w-4" />
                    {t('currentUser.changeServer')}
                  </DropdownMenuItem>
                )}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        {isAway && (
          <span data-testid="away-status-indicator" className="absolute -left-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-status-warning text-background" aria-hidden="true">
            <Moon className="h-2.5 w-2.5" />
          </span>
        )}
        {awayMessagesCount > 0 && (
          <span data-testid="away-message-badge" className="absolute -top-1 left-7 flex h-4 min-w-4 items-center justify-center rounded-full bg-status-negative px-1.5 text-[10px] font-medium leading-none text-background" aria-label={t('main.toolbar.awayMessageCount', { count: awayMessagesCount })}>
            {awayMessagesCount > 99 ? '99+' : awayMessagesCount}
          </span>
        )}
      </div>
      <ProfileSettings open={profileDialogOpen} onOpenChange={setProfileDialogOpen} currentNick={nick} />
      <AwayMessages open={awayDialogOpen} onOpenChange={setAwayDialogOpen} />
      <BouncerNetworksDialog open={bouncerNetworksDialogOpen} onOpenChange={setBouncerNetworksDialogOpen} />
    </>
  );
};

export default UserMenu;
