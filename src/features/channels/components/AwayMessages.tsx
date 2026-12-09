import { useTranslation } from 'react-i18next';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { clearAwayMessages, useActiveAwayMessages } from '@features/channels/store/awayMessages';
import { format, isToday } from 'date-fns';
import { getDateFnsLocale } from '@/shared/lib/dateLocale';
import { timePattern } from '@shared/lib/dateTime';
import { useSettingsStore } from '@features/settings/store/settings';

interface AwayMessagesProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const AwayMessageList = () => {
  const { t } = useTranslation();
  const awayMessages = useActiveAwayMessages((slice) => slice.messages);
  const timeFormat = useSettingsStore((state) => state.timeFormat);
  const showSeconds = useSettingsStore((state) => state.showSeconds);
  const time = timePattern({ timeFormat, showSeconds });

  return (
    <div className="flex-1 overflow-y-auto py-4">
      {awayMessages.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center">{t('currentUser.noAwayMessages')}</p>
      ) : (
        <div className="space-y-3">
          {awayMessages.map((msg) => (
            <div key={msg.id} className="border rounded-lg p-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground mb-1">
                <span className="font-medium">{msg.channel}</span>
                <span>{format(new Date(msg.time), isToday(new Date(msg.time)) ? time : `${time} (d MMM yyyy)`, { locale: getDateFnsLocale() })}</span>
              </div>
              <div className="text-sm">
                <span className="font-semibold">{typeof msg.nick === 'string' ? msg.nick : msg.nick?.nick}:</span>{' '}
                {msg.message}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// The dialog stays mounted, so only the list (rendered while open) subscribes to the messages
const AwayMessages = ({ open, onOpenChange }: AwayMessagesProps) => {
  const { t } = useTranslation();

  const handleMarkAsRead = (): void => {
    clearAwayMessages();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[80dvh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle>{t('currentUser.awayMessages')}</DialogTitle>
          <DialogDescription>{t('currentUser.awayMessagesDescription')}</DialogDescription>
        </DialogHeader>
        <AwayMessageList />
        <DialogFooter>
          <Button type="button" onClick={handleMarkAsRead}>
            {t('currentUser.markAsRead')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AwayMessages;
