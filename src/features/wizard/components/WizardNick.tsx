import { useState } from 'react';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import { useTranslation } from 'react-i18next';
import { useSettingsStore, setWizardStep, setNick, setServer, setIsConnecting } from '@features/settings/store/settings';
import { forgetWantedNick } from '@features/nickRegain/nickRegain';
import { ircConnect } from '@/network/irc/network';
import { resolveServerFromParams, isKnownServerParam } from '@shared/lib/resolveServerFromParams';
import { getServerParam } from '@shared/lib/queryParams';

const WizardNick = () => {
  const { t } = useTranslation();

  const savedNick = useSettingsStore((s) => s.nick);
  const [formNick, setFormNick] = useState(savedNick);
  const serverParam = getServerParam();
  const isCustomServer = serverParam && !isKnownServerParam();

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    handleClick();
  };

  const handleClick = (): void => {
    if (formNick.length !== 0) {
      setNick(formNick);
      forgetWantedNick();

      const serverToConnect = resolveServerFromParams();
      if (serverToConnect) {
        setServer(serverToConnect);
        ircConnect(serverToConnect, formNick);
        setIsConnecting(true);
        setWizardStep('loading');
      } else {
        setWizardStep('server');
      }
    }
  };

  return (
    <>
      {serverParam && (
        <div
          className={
            isCustomServer
              ? 'mb-6 rounded-lg border border-status-warning/20 bg-status-warning/10 p-4 text-center text-status-warning'
              : 'mb-6 rounded-lg border border-status-info/20 bg-status-info/10 p-4 text-center text-status-info'
          }
        >
          <p className="text-sm font-medium">
            {isCustomServer ? t('wizard.nick.customServerWarning') : t('wizard.nick.serverInfo')}
          </p>
          <p className="mt-1 font-mono text-base font-semibold">{serverParam}</p>
        </div>
      )}
      <h1 className="text-2xl font-semibold text-center">{t('wizard.nick.title')}</h1>
      <form className="mt-8" onSubmit={handleSubmit}>
        <div className="space-y-2">
          <Label htmlFor="nick">{t('wizard.nick.nick')}</Label>
          <Input
            id="nick"
            required
            aria-label={t('wizard.nick.nick')}
            autoComplete="nick"
            autoFocus
            onChange={(event) => {
              setFormNick(event.target.value);
            }}
            value={formNick}
          />
        </div>
        <Button onClick={handleClick} type="button" className="w-full mt-8 mb-4" disabled={formNick === ''}>
          {t('wizard.nick.button.next')}
        </Button>
      </form>
    </>
  );
};

export default WizardNick;
