import { WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSettingsStore } from '@features/settings/store/settings';

const ConnectionStatus = () => {
  const { t } = useTranslation();
  const isConnected = useSettingsStore((state) => state.isConnected);

  if (isConnected) {
    return null;
  }

  return (
    <div role="status" aria-live="polite" className="flex items-center justify-center gap-1.5 border-b border-status-warning/20 bg-status-warning/10 px-4 py-2.5 text-xs text-status-warning">
      <WifiOff className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{t('main.chat.notConnected')}</span>
    </div>
  );
};

export default ConnectionStatus;
