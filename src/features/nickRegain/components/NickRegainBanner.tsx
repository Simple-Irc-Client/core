import { useTranslation } from 'react-i18next';
import { UserX } from 'lucide-react';
import { useSettingsStore } from '@features/settings/store/settings';
import { forgetWantedNick, reclaimWantedNick } from '../nickRegain';
import { useIsOnAlternativeNick } from '../useIsOnAlternativeNick';

/** While connected under another nick than the one chosen: waits for it, or the user frees it or settles */
const NickRegainBanner = () => {
  const { t } = useTranslation();
  const nick = useSettingsStore((state) => state.nick);
  const wantedNick = useSettingsStore((state) => state.wantedNick);
  const isOnAlternativeNick = useIsOnAlternativeNick();

  if (!isOnAlternativeNick) {
    return null;
  }

  return (
    <div role="status" aria-live="polite" data-testid="nick-regain-banner" className="flex flex-wrap items-center justify-center gap-1.5 border-b border-status-info/20 bg-status-info-surface px-4 py-2.5 text-xs text-status-info">
      <UserX className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{t('nickRegain.banner', { nick: wantedNick, current: nick })}</span>
      <button type="button" onClick={reclaimWantedNick} className="ml-1 underline whitespace-nowrap hover:no-underline cursor-pointer" title={t('nickRegain.reclaimHint')}>
        {t('nickRegain.reclaim')}
      </button>
      <span aria-hidden="true">|</span>
      <button type="button" onClick={forgetWantedNick} className="underline whitespace-nowrap hover:no-underline cursor-pointer">
        {t('nickRegain.keep', { nick })}
      </button>
    </div>
  );
};

export default NickRegainBanner;
