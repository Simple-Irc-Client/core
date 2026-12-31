import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '@/app/i18n';
import { languages, type LanguageSetting } from '@/config/languages';
import { type Density, type FontSize, type MotionPreference, type TimeFormat, useSettingsStore } from '@features/settings/store/settings';
import { type MembershipEventsDisplay } from '@features/chat/membershipEvents';
import { isBuiltinTheme } from '@features/themes/builtinThemes';
import { getThemeList } from '@features/themes/themeSelectors';
import ThemeEditorDialog from '@features/themes/components/ThemeEditorDialog';
import ThemeCreatorDialog from '@features/themes/components/ThemeCreatorDialog';
import { Button } from '@shared/components/ui/button';
import { Label } from '@shared/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { Switch } from '@shared/components/ui/switch';
import { cn } from '@shared/lib/utils';
import { SETTING_LABEL, SETTING_ROW, SETTINGS_GRID } from '../../settingsLayout';

const FONT_SIZES: { size: FontSize; label: string }[] = [
  { size: 'small', label: 'profileSettings.fontSizeSmall' },
  { size: 'medium', label: 'profileSettings.fontSizeMedium' },
  { size: 'large', label: 'profileSettings.fontSizeLarge' },
];

const TIME_FORMATS: { format: TimeFormat; label: string }[] = [
  { format: '24h', label: 'profileSettings.timeFormat24h' },
  { format: '12h', label: 'profileSettings.timeFormat12h' },
];

const DENSITIES: { density: Density; label: string }[] = [
  { density: 'comfortable', label: 'profileSettings.densityComfortable' },
  { density: 'compact', label: 'profileSettings.densityCompact' },
];

const MOTION_PREFERENCES: { preference: MotionPreference; label: string }[] = [
  { preference: 'system', label: 'profileSettings.motionSystem' },
  { preference: 'full', label: 'profileSettings.motionFull' },
  { preference: 'reduced', label: 'profileSettings.motionReduced' },
];

const MEMBERSHIP_EVENTS: { display: MembershipEventsDisplay; label: string }[] = [
  { display: 'all', label: 'profileSettings.membershipEventsAll' },
  { display: 'collapse', label: 'profileSettings.membershipEventsCollapse' },
  { display: 'collapseHideIdle', label: 'profileSettings.membershipEventsCollapseHideIdle' },
];

const AppearanceTab = () => {
  const { t } = useTranslation();
  const theme = useSettingsStore((state) => state.theme);
  const setTheme = useSettingsStore((state) => state.setTheme);
  const customThemes = useSettingsStore((state) => state.customThemes);
  const builtinThemeOverrides = useSettingsStore((state) => state.builtinThemeOverrides);
  const deleteCustomTheme = useSettingsStore((state) => state.deleteCustomTheme);
  const fontSize = useSettingsStore((state) => state.fontSize);
  const setFontSize = useSettingsStore((state) => state.setFontSize);
  const language = useSettingsStore((state) => state.language);
  const setLanguage = useSettingsStore((state) => state.setLanguage);
  const hideAvatarsInUsersList = useSettingsStore((state) => state.hideAvatarsInUsersList);
  const setHideAvatarsInUsersList = useSettingsStore((state) => state.setHideAvatarsInUsersList);
  const hideTypingIndicator = useSettingsStore((state) => state.hideTypingIndicator);
  const membershipEvents = useSettingsStore((state) => state.membershipEvents);
  const setMembershipEvents = useSettingsStore((state) => state.setMembershipEvents);
  const setHideTypingIndicator = useSettingsStore((state) => state.setHideTypingIndicator);
  const timeFormat = useSettingsStore((state) => state.timeFormat);
  const setTimeFormat = useSettingsStore((state) => state.setTimeFormat);
  const showSeconds = useSettingsStore((state) => state.showSeconds);
  const setShowSeconds = useSettingsStore((state) => state.setShowSeconds);
  const density = useSettingsStore((state) => state.density);
  const setDensity = useSettingsStore((state) => state.setDensity);
  const motionPreference = useSettingsStore((state) => state.motionPreference);
  const setMotionPreference = useSettingsStore((state) => state.setMotionPreference);
  const showLag = useSettingsStore((state) => state.showLag);
  const setShowLag = useSettingsStore((state) => state.setShowLag);
  const [themeDialog, setThemeDialog] = useState<{
    kind: 'editor' | 'creator';
    mode: 'edit' | 'create';
    draft?: { name: string; css: string };
  } | null>(null);

  return (
    <div className={SETTINGS_GRID}>
      <div className={SETTING_ROW}>
        <Label id="theme-label" className={SETTING_LABEL}>
          {t('profileSettings.theme')}
        </Label>
        <div className="col-span-full grid gap-2 sm:col-span-3">
          <Select value={theme} onValueChange={setTheme}>
            <SelectTrigger data-testid="theme-select" aria-labelledby="theme-label">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {getThemeList({ theme, customThemes, builtinThemeOverrides }, t).map(({ id, name }) => (
                <SelectItem key={id} value={id} data-testid={`theme-${id}`}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="flex-1"
              onClick={() => setThemeDialog({ kind: 'creator', mode: 'edit' })}
              data-testid="theme-edit"
            >
              {t('profileSettings.themeEdit')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="flex-1"
              onClick={() => setThemeDialog({ kind: 'creator', mode: 'create' })}
              data-testid="theme-new"
            >
              {t('profileSettings.themeNew')}
            </Button>
            {!isBuiltinTheme(theme) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={() => deleteCustomTheme(theme)}
                data-testid="theme-delete"
              >
                {t('profileSettings.themeDelete')}
              </Button>
            )}
          </div>
        </div>
      </div>
      {themeDialog?.kind === 'editor' && (
        <ThemeEditorDialog
          open
          onOpenChange={(isOpen) => { if (!isOpen) { setThemeDialog(null); } }}
          mode={themeDialog.mode}
          themeId={themeDialog.mode === 'edit' ? theme : undefined}
          draft={themeDialog.draft}
        />
      )}
      {themeDialog?.kind === 'creator' && (
        <ThemeCreatorDialog
          open
          onOpenChange={(isOpen) => { if (!isOpen) { setThemeDialog(null); } }}
          mode={themeDialog.mode}
          themeId={themeDialog.mode === 'edit' ? theme : undefined}
          onEditCss={(draft) => setThemeDialog({ kind: 'editor', mode: themeDialog.mode, draft })}
        />
      )}
      <div className={SETTING_ROW}>
        <Label id="font-size-label" className={SETTING_LABEL}>
          {t('profileSettings.fontSize')}
        </Label>
        <div className="col-span-full flex gap-2 sm:col-span-3" role="group" aria-labelledby="font-size-label">
          {FONT_SIZES.map(({ size, label }) => (
            <Button
              key={size}
              type="button"
              variant={fontSize === size ? 'default' : 'outline'}
              size="sm"
              onClick={() => setFontSize(size)}
              className={cn('flex-1', fontSize === size && 'pointer-events-none')}
              data-testid={`font-size-${size}`}
              aria-pressed={fontSize === size}
            >
              {t(label)}
            </Button>
          ))}
        </div>
      </div>
      <div className={SETTING_ROW}>
        <Label id="density-label" className={SETTING_LABEL}>
          {t('profileSettings.density')}
        </Label>
        <div className="col-span-full flex gap-2 sm:col-span-3" role="group" aria-labelledby="density-label">
          {DENSITIES.map(({ density: option, label }) => (
            <Button
              key={option}
              type="button"
              variant={density === option ? 'default' : 'outline'}
              size="sm"
              onClick={() => setDensity(option)}
              className={cn('flex-1', density === option && 'pointer-events-none')}
              data-testid={`density-${option}`}
              aria-pressed={density === option}
            >
              {t(label)}
            </Button>
          ))}
        </div>
      </div>
      <div className={SETTING_ROW}>
        <Label id="motion-preference-label" className={SETTING_LABEL}>
          {t('profileSettings.motionPreference')}
        </Label>
        <div className="col-span-full sm:col-span-3">
          <Select value={motionPreference} onValueChange={(value) => setMotionPreference(value as MotionPreference)}>
            <SelectTrigger data-testid="motion-preference-select" aria-labelledby="motion-preference-label">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MOTION_PREFERENCES.map(({ preference, label }) => (
                <SelectItem key={preference} value={preference} data-testid={`motion-${preference}`}>
                  {t(label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className={SETTING_ROW}>
        <Label id="time-format-label" className={SETTING_LABEL}>
          {t('profileSettings.timeFormat')}
        </Label>
        <div className="col-span-full sm:col-span-3">
          <Select value={timeFormat} onValueChange={(value) => setTimeFormat(value as TimeFormat)}>
            <SelectTrigger data-testid="time-format-select" aria-labelledby="time-format-label">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TIME_FORMATS.map(({ format, label }) => (
                <SelectItem key={format} value={format}>
                  {t(label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className={SETTING_ROW}>
        <Label className={SETTING_LABEL}>
          {t('profileSettings.language')}
        </Label>
        <div className="col-span-full sm:col-span-3">
          <Select
            value={language}
            onValueChange={(value: LanguageSetting) => {
              setLanguage(value);
              i18n.changeLanguage(value === 'auto' ? navigator.language : value);
            }}
          >
            <SelectTrigger data-testid="language-select">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto" data-testid="language-auto">
                {t('profileSettings.languageAuto')}
              </SelectItem>
              {languages.map(({ code, label, flag }) => (
                <SelectItem key={code} value={code} data-testid={`language-${code}`}>
                  {flag} {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className={SETTING_ROW}>
        <Label id="membership-events-label" className={SETTING_LABEL}>
          {t('profileSettings.membershipEvents')}
        </Label>
        <div className="col-span-full sm:col-span-3">
          <Select value={membershipEvents} onValueChange={(value) => setMembershipEvents(value as MembershipEventsDisplay)}>
            <SelectTrigger data-testid="membership-events-select" aria-labelledby="membership-events-label">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MEMBERSHIP_EVENTS.map(({ display, label }) => (
                <SelectItem key={display} value={display}>
                  {t(label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="col-span-full flex items-center gap-4">
        <Switch
          id="hide-avatars"
          checked={hideAvatarsInUsersList}
          onCheckedChange={setHideAvatarsInUsersList}
          data-testid="hide-avatars-toggle"
        />
        <Label htmlFor="hide-avatars">
          {t('profileSettings.hideAvatars')}
        </Label>
      </div>
      <div className="col-span-full flex items-center gap-4">
        <Switch
          id="hide-typing"
          checked={hideTypingIndicator}
          onCheckedChange={setHideTypingIndicator}
          data-testid="hide-typing-toggle"
        />
        <Label htmlFor="hide-typing">
          {t('profileSettings.hideTyping')}
        </Label>
      </div>
      <div className="col-span-full flex items-center gap-4">
        <Switch
          id="show-seconds"
          checked={showSeconds}
          onCheckedChange={setShowSeconds}
          data-testid="show-seconds-toggle"
        />
        <Label htmlFor="show-seconds">
          {t('profileSettings.showSeconds')}
        </Label>
      </div>
      <div className="col-span-full flex items-center gap-4">
        <Switch
          id="show-lag"
          checked={showLag}
          onCheckedChange={setShowLag}
          data-testid="show-lag-toggle"
        />
        <Label htmlFor="show-lag">
          {t('profileSettings.showLag')}
        </Label>
      </div>
    </div>
  );
};

export default AppearanceTab;
