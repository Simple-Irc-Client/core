import { useTranslation } from 'react-i18next';
import { Bot } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@shared/components/ui/tooltip';

const BotIndicator = () => {
  const { t } = useTranslation();
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Bot className="relative top-0.75 ml-1 inline-block h-4 w-4 text-status-info" aria-label={t('main.users.bot')} />
        </TooltipTrigger>
        <TooltipContent>{t('main.users.bot')}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

export default BotIndicator;
