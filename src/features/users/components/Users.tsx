import { isSameName, useSettingsStore, fontSizeClasses } from '@features/settings/store/settings';
import { ChannelCategory, type User, type UserMode } from '@shared/types';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { usersWidth as defaultUsersWidth } from '@/config/theme';
import { useCurrentStore } from '@features/chat/store/current';
import { useContextMenuActions } from '@/providers/ContextMenuContext';
import { useUsersDrawer } from '@/providers/DrawersContext';
import { Crown, ShieldCheck, Shield, ShieldHalf, Mic, Moon, X, Bot } from 'lucide-react';
import { cn, isSafeCssColor, ensureReadableColor } from '@shared/lib/utils';
import { useThemeBackgroundStore } from '@features/themes/themeBackground';
import Avatar from '@shared/components/Avatar';
import { Button } from '@shared/components/ui/button';

const getModeIcons = (flags: string[], userModes: UserMode[]) => {
  if (flags.length === 0 || userModes.length === 0) { return null; }

  const icons: React.ReactNode[] = [];

  for (const mode of userModes) {
    if (flags.includes(mode.flag)) {
      switch (mode.symbol) {
        case '~':
          icons.push(<span key={mode.flag} title="Owner" aria-label="Owner"><Crown className="h-4 w-4 text-status-warning" /></span>);
          break;
        case '&':
          icons.push(<span key={mode.flag} title="Admin" aria-label="Admin"><ShieldCheck className="h-4 w-4 text-status-info" /></span>);
          break;
        case '@':
          icons.push(<span key={mode.flag} title="Operator" aria-label="Operator"><Shield className="h-4 w-4 text-status-positive" /></span>);
          break;
        case '%':
          icons.push(<span key={mode.flag} title="Half-Op" aria-label="Half-Op"><ShieldHalf className="h-4 w-4 text-status-info" /></span>);
          break;
        case '+':
          icons.push(<span key={mode.flag} title="Voice" aria-label="Voice"><Mic className="h-4 w-4 text-muted-foreground" /></span>);
          break;
        default:
          icons.push(<span key={mode.flag} className="text-xs font-bold" title={mode.flag} aria-label={mode.flag}>{mode.symbol}</span>);
          break;
      }
    }
  }

  return icons.length > 0 ? icons : null;
};

interface UserRowProps {
  user: User;
  currentChannelName: string;
  userModes: UserMode[];
  hideAvatar: boolean;
  fontSizeClass: string;
  backgroundLuminance: number;
}

// Roster updates replace `users` but keep unchanged User identities, so memo re-renders only the affected row
const UserRow = memo(({ user, currentChannelName, userModes, hideAvatar, fontSizeClass, backgroundLuminance }: UserRowProps) => {
  const { t } = useTranslation();
  const { handleContextMenuUserClick } = useContextMenuActions();

  const channelFlags = user.channels.find((ch) => isSameName(ch.name, currentChannelName))?.flags ?? [];
  const isAway = user.away || channelFlags.includes('a');

  return (
    <button
      onClick={(event) => {
        handleContextMenuUserClick(event, 'user', user.nick);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        handleContextMenuUserClick(event, 'user', user.nick);
      }}
      className="mx-2 flex w-[calc(100%-1rem)] items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-control-pressed"
    >
      {!hideAvatar && (
        <Avatar
          src={user.avatar}
          alt={user.displayName || user.nick}
          fallback={(user.displayName || user.nick).substring(0, 1).toUpperCase()}
          className="h-9 w-9"
        />
      )}
      <div className="flex min-w-0 flex-col">
        <div className="flex items-center gap-1 [&_svg]:stroke-[1.75]">
          {getModeIcons(channelFlags, userModes)}
          {user.bot && (
            <span title={t('main.users.bot')} aria-label={t('main.users.bot')}>
              <Bot className="h-4 w-4 text-status-info" />
            </span>
          )}
          {isAway && (
            <span title={user.awayReason || 'Away'} aria-label={user.awayReason || 'Away'}>
              <Moon className="h-4 w-4 text-status-warning" />
            </span>
          )}
          <span className={`min-w-0 truncate ${fontSizeClass}`} style={{ color: user.color && isSafeCssColor(user.color) ? ensureReadableColor(user.color, backgroundLuminance) : 'inherit' }}>
            {user.displayName || user.nick}
          </span>
        </div>
        {user.status && (
          <span className="text-xs text-muted-foreground truncate max-w-37.5">
            {user.status}
          </span>
        )}
      </div>
    </button>
  );
});

UserRow.displayName = 'UserRow';

interface UsersProps {
  width?: number;
}

const Users = ({ width = defaultUsersWidth }: UsersProps) => {
  const { t } = useTranslation();

  const { isUsersDrawerOpen, toggleUsersDrawer } = useUsersDrawer();

  const currentChannelCategory: ChannelCategory = useSettingsStore((state) => state.currentChannelCategory);
  const currentChannelName = useSettingsStore((state) => state.currentChannelName);
  const userModes = useSettingsStore((state) => state.userModes);
  const hideAvatarsInUsersList = useSettingsStore((state) => state.hideAvatarsInUsersList);
  const fontSize = useSettingsStore((state) => state.fontSize);
  const backgroundLuminance = useThemeBackgroundStore((s) => s.luminance);
  const isConnected = useSettingsStore((state) => state.isConnected);
  const users = useCurrentStore((state) => state.users);
  const fontSizeClass = fontSizeClasses[fontSize];

  // Only channels and DMs have a user list; while disconnected it shows the notice
  const hasUserList = currentChannelCategory === ChannelCategory.channel || currentChannelCategory === ChannelCategory.priv || !isConnected;
  if (!hasUserList) {
    return null;
  }

  return (
    <aside
      data-testid="users-sidebar"
      data-mobile-drawer="users"
      aria-label={t('main.users.title')}
      className={cn(
        'shrink-0 overflow-y-auto border-l border-border bg-surface-sidebar pt-safe pr-safe max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-30 max-lg:shadow-[var(--shadow-floating)] max-lg:transition-transform max-lg:duration-200',
        isUsersDrawerOpen ? 'max-lg:visible max-lg:translate-x-0' : 'max-lg:invisible max-lg:translate-x-full',
      )}
      style={{ width: `${width}px`, minWidth: `${defaultUsersWidth}px` }}
    >
      <div>
        <div data-drawer-gesture-handle className="flex h-12 shrink-0 touch-pan-y items-center justify-between border-b border-border bg-surface-chrome px-4">
          <h3 className={`${fontSizeClass} font-semibold uppercase tracking-wider`}>{t('main.users.title')} <span className="text-muted-foreground font-normal">({users.length})</span></h3>
          {isUsersDrawerOpen && (
            <Button variant="ghost" onClick={toggleUsersDrawer} className="h-8 w-8 p-0 lg:hidden" aria-label={t('main.users.closeDrawer')}>
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
        <div className="space-y-0.5 py-1">
          {users.map((user) => (
            <UserRow
              key={user.nick}
              user={user}
              currentChannelName={currentChannelName}
              userModes={userModes}
              hideAvatar={hideAvatarsInUsersList}
              fontSizeClass={fontSizeClass}
              backgroundLuminance={backgroundLuminance}
            />
          ))}
        </div>
      </div>
    </aside>
  );
};

export default Users;
