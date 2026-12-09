import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { User as UserIcon, MessageSquare, Moon, Sun, LogIn, LogOut, ArrowLeftRight, Network, Keyboard, Settings, ChevronDown } from 'lucide-react';
import { useSettingsStore, toggleDarkMode } from '@features/settings/store/settings';
import { useActiveSession } from '@features/networks/store/networks';
import { ircReconnect } from '@/network/irc/network';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@shared/components/ui/dropdown-menu';
import { useActiveAwayMessages } from '@features/channels/store/awayMessages';
import { openShortcutsHelp } from '@features/shortcuts/store/shortcuts';
import ProfileSettings from '@features/settings/components/ProfileSettings/ProfileSettings';
import AwayMessages from '@features/channels/components/AwayMessages';
import BouncerNetworksDialog from '@features/bouncer/components/BouncerNetworksDialog';
import { resetAndGoToStart, changeServer } from '@features/networks/networkLifecycle';
import { useIsOnAlternativeNick } from '@features/nickRegain/useIsOnAlternativeNick';
import Avatar from '@shared/components/Avatar';
import { shortenInMiddle } from '@shared/lib/shortenInMiddle';
import { Button } from '@shared/components/ui/button';

// Cut in the middle, not at the end, where an alternative nick has the suffix that tells it apart
const MAX_NICK_LABEL_LENGTH = 16;

// The avatar alone does not say that it opens a menu
const menuChevron = (
  <span data-testid="user-menu-chevron" className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-background ring-1 ring-border text-foreground" aria-hidden="true">
    <ChevronDown className="h-3.5 w-3.5" strokeWidth={2.25} />
  </span>
);

const UserMenu = () => {
  const { t } = useTranslation();
  const [profileDialogOpen, setProfileDialogOpen] = useState(false);
  const [awayDialogOpen, setAwayDialogOpen] = useState(false);
  const [bouncerNetworksDialogOpen, setBouncerNetworksDialogOpen] = useState(false);

  const nick = useActiveSession((session) => session.nick);
  const currentUserAvatar = useActiveSession((session) => session.currentUserAvatar);
  const isAway = useActiveSession((session) => session.currentUserFlags.includes('away'));
  const isConnected = useActiveSession((session) => session.isConnected);
  const isConnecting = useActiveSession((session) => session.isConnecting);
  const isDarkMode = useSettingsStore((state) => state.isDarkMode);
  const isOnBouncer = useActiveSession((session) => session.server?.bouncer !== undefined);
  const awayMessagesCount = useActiveAwayMessages((slice) => slice.messages.length);
  const isOnAlternativeNick = useIsOnAlternativeNick();

  return (
    <>
      <div className="relative mr-2">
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
              <Button type="button" variant="ghost" size="icon" data-avatar-button aria-label={t('main.toolbar.userMenu')} className="shrink-0 data-[state=open]:bg-accent data-[state=open]:text-accent-foreground">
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
                <span className="ml-auto bg-red-500 text-white text-xs px-1.5 py-0.5 rounded-full">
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
          <span className="absolute -top-1 -left-1 flex h-4 w-4 items-center justify-center rounded-full bg-yellow-500" aria-hidden="true">
            <Moon className="h-2.5 w-2.5 text-white" />
          </span>
        )}
        {awayMessagesCount > 0 && (
          <span className="absolute -top-1 left-7 flex h-4 min-w-4 px-1.5 items-center justify-center rounded-full bg-red-500 text-[10px] leading-none text-white font-medium" aria-label={t('main.toolbar.awayMessageCount', { count: awayMessagesCount })}>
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
