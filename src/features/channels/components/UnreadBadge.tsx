import { useTranslation } from 'react-i18next';
import { Badge } from '@shared/components/ui/badge';
import { cn } from '@shared/lib/utils';
import { type Channel } from '@shared/types';

const UnreadBadge = ({ channel }: { channel: Channel }) => {
  const { t } = useTranslation();

  return (
    <Badge
      variant="default"
      className={cn(
        'flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs',
        channel.hasMention
          ? 'border-transparent bg-status-warning text-background shadow-none hover:bg-status-warning'
          : 'border-transparent bg-control-selected text-foreground shadow-none hover:bg-control-selected',
      )}
      aria-label={channel.hasMention ? t('main.channels.unreadMentions', { count: channel.unReadMessages }) : t('main.channels.unreadCount', { count: channel.unReadMessages })}
    >
      {channel.unReadMessages > 99 ? '99+' : channel.unReadMessages}
    </Badge>
  );
};

export default UnreadBadge;
