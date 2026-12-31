import { Reply, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getDisplayNickFromMessage } from '@shared/lib/displayName';
import { plainText } from '@features/chat/spoilers';
import { type Message } from '@shared/types';

interface ReplyBarProps {
  message: Message;
  onCancel: () => void;
}

/** Above the input: the message the next one answers */
const ReplyBar = ({ message, onCancel }: ReplyBarProps) => {
  const { t } = useTranslation();

  return (
    <div className="sic-reply-bar flex items-center gap-2 border-b border-border bg-control-hover/40 px-3 py-2 text-xs text-muted-foreground">
      <Reply className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate">
        {t('main.toolbar.replyingTo', { nick: getDisplayNickFromMessage(message) })} {plainText(message.message)}
      </span>
      <button type="button" className="ml-auto shrink-0 rounded-md p-1 transition-colors hover:bg-control-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={t('main.toolbar.cancelReply')} onClick={onCancel}>
        <X className="h-3 w-3" />
      </button>
    </div>
  );
};

export default ReplyBar;
