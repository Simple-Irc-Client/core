import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { useSettingsStore, setWizardHintDismissed } from '@features/settings/store/settings';
import { getWizardBackground, type WizardBackground } from '../wizardBackground';
import WizardBouncer from '../components/WizardBouncer';
import WizardChannelList from '../components/WizardChannelList';
import WizardNetworks from '../components/WizardNetworks';
import WizardNick from '../components/WizardNick';
import WizardPassword from '../components/WizardPassword';
import WizardServer from '../components/WizardServer';
import WizardLoading from '../components/WizardLoading';

export const getTimeOfDayGradient = (isDarkMode: boolean): string => {
  const hour = new Date().getHours();
  const isDay = hour >= 6 && hour < 18;

  if (isDarkMode) {
    return isDay
      // Day 6-18: dark teal → deep slate
      ? 'linear-gradient(135deg, oklch(0.32 0.05 155) 0%, oklch(0.25 0.04 220) 100%)'
      // Night 18-6: deep navy → near black teal
      : 'linear-gradient(135deg, oklch(0.22 0.04 260) 0%, oklch(0.18 0.03 200) 100%)';
  }

  return isDay
    // Day 6-18: teal → slate blue
    ? 'linear-gradient(135deg, oklch(0.65 0.08 155) 0%, oklch(0.55 0.06 220) 100%)'
    // Night 18-6: deep navy → dark teal
    : 'linear-gradient(135deg, oklch(0.35 0.05 260) 0%, oklch(0.30 0.04 200) 100%)';
};

// On a plain or see-through background the cards stand on their own, without a frosted glass look
const FROSTED_SURFACE = 'bg-background/90 backdrop-blur-md shadow-lg';
const SOLID_SURFACE = 'bg-background border';
const FROSTED_HINT_SURFACE = 'bg-background/80 backdrop-blur-sm shadow-xs';

const isOverPicture = (background: WizardBackground): boolean => background.kind === 'gradient' || background.kind === 'image';

/** The page under the wizard lets the embedding site show through */
const TRANSPARENT_PAGE_ATTRIBUTE = 'data-transparent-page';

const useTransparentPage = (isTransparent: boolean): void => {
  useEffect(() => {
    if (!isTransparent) {
      return;
    }
    document.documentElement.setAttribute(TRANSPARENT_PAGE_ATTRIBUTE, '');
    return () => document.documentElement.removeAttribute(TRANSPARENT_PAGE_ATTRIBUTE);
  }, [isTransparent]);
};

const WizardBackgroundLayer = ({ background, isDarkMode }: { background: WizardBackground; isDarkMode: boolean }) => {
  if (background.kind === 'image') {
    return (
      <>
        <img src={background.url} alt="" className="absolute inset-0 w-full h-full object-cover" />
        <div className="absolute inset-0 bg-black/40 dark:bg-black/60" />
      </>
    );
  }
  if (background.kind === 'gradient') {
    return <div className="absolute inset-0" style={{ background: getTimeOfDayGradient(isDarkMode) }} />;
  }
  return null;
};

const Wizard = () => {
  const { t } = useTranslation();
  const wizardStep = useSettingsStore((state) => state.wizardStep);
  const isDarkMode = useSettingsStore((state) => state.isDarkMode);
  const isWizardHintDismissed = useSettingsStore((state) => state.isWizardHintDismissed);
  const background = getWizardBackground();
  const isFrosted = isOverPicture(background);
  const cardClass = `rounded-2xl p-8 ${isFrosted ? FROSTED_SURFACE : SOLID_SURFACE}`;
  const hintClass = isFrosted ? FROSTED_HINT_SURFACE : SOLID_SURFACE;
  useTransparentPage(background.kind === 'transparent');
  const isWideStep = wizardStep === 'channels';
  const showHint = wizardStep === 'nick' && !isWizardHintDismissed;

  return (
    <div className="relative h-screen" data-background={background.kind}>
      <div className="absolute inset-0" aria-hidden="true">
        <WizardBackgroundLayer background={background} isDarkMode={isDarkMode} />
      </div>
      <div className={`relative mx-auto h-full ${isWideStep ? 'max-w-screen-md' : 'max-w-screen-sm'}`}>
        <div className="h-full flex flex-col items-center gap-4 pb-[15%]">
          {showHint && (
            <div className="w-full mt-6" role="status">
              <div className={`flex items-start gap-3 rounded-xl px-4 py-3 text-sm text-foreground/80 ${hintClass}`}>
                <p className="flex-1">{t('wizard.hint.message')}</p>
                <button
                  onClick={setWizardHintDismissed}
                  className="shrink-0 rounded-md p-1 hover:bg-foreground/10 transition-colors"
                  aria-label={t('wizard.hint.dismiss')}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
          {wizardStep === 'nick' && (
            <div className={`my-auto w-full ${cardClass}`}>
              <WizardNick />
            </div>
          )}
          {wizardStep === 'server' && (
            <div className={`my-auto w-full ${cardClass}`}>
              <WizardServer />
            </div>
          )}
          {wizardStep === 'bouncer' && (
            <div className={`my-auto w-full ${cardClass}`}>
              <WizardBouncer />
            </div>
          )}
          {wizardStep === 'networks' && (
            <div className={`my-auto w-full ${cardClass}`}>
              <WizardNetworks />
            </div>
          )}
          {wizardStep === 'password' && (
            <div className={`my-auto w-full ${cardClass}`}>
              <WizardPassword />
            </div>
          )}
          {wizardStep === 'loading' && (
            <div className={`my-auto w-full ${cardClass}`}>
              <WizardLoading />
            </div>
          )}
          {wizardStep === 'channels' && (
            <div className={`my-auto w-full ${cardClass}`}>
              <WizardChannelList />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Wizard;
