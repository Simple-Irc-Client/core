import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  useSettingsStore,
  setWizardCompleted,
  setIsConnecting,
  setIsConnected,
  setConnectedTime,
  setNick,
  setServer,
  setWizardStep,
  setIsPasswordRequired,
  setTheme,
  setUserModes,
  setChannelModes,
  getChannelModes,
  setListRequestRemainingSeconds,
  setChannelTypes,
  getCurrentNick,
  getServer,
  getCurrentChannelName,
  getCurrentChannelCategory,
  getChannelTypes,
  getUserModes,
  getConnectedTime,
  getIsWizardCompleted,
  getIsPasswordRequired,
  setSupportedOption,
  isSupportedOption,
  setWizardProgress,
  getWizardProgress,
  setCurrentUserFlag,
  getCurrentUserFlags,
  setWatchLimit,
  setMonitorLimit,
  getWatchLimit,
  getMonitorLimit,
  setSilenceLimit,
  getSilenceLimit,
  toggleDarkMode,
  setHideAvatarsInUsersList,
  setFontSize,
  setFontFormatting,
  setHideTypingIndicator,
  setCurrentUserHomepage,
  setCurrentUserColor,
  setCurrentUserAvatar,
  setCurrentUserDisplayName,
  setCurrentUserStatus,
  setEncryptedPassword,
  getEncryptedPassword,
  getPasswordNick,
  changeServer,
  clearForAnotherNetwork,
  setWizardHintDismissed,
  setCurrentChannelName,
  getHighlightWords,
} from '../settings';
import { ChannelCategory, MessageCategory } from '@shared/types';
import { clearMonitorList } from '@features/monitor/store/monitor';
import { forgetChannelsToAutoJoin, setChannelsClearAll } from '@features/channels/store/channels';
import { readWindow } from '@features/chat/newMessages';
import { getReplyTo, setReplyTo } from '@features/replies/store/replyTo';

vi.mock('@features/channels/store/channels', () => ({
  getMessages: vi.fn(() => []),
  getTopic: vi.fn(() => ''),
  getTyping: vi.fn(() => []),
  setChannelsClearAll: vi.fn(),
  forgetChannelsToAutoJoin: vi.fn(),
}));

vi.mock('@features/chat/store/current', () => ({
  useCurrentStore: {
    getState: () => ({
      setUpdateTopic: vi.fn(),
      setUpdateMessages: vi.fn(),
      setUpdateUsers: vi.fn(),
      setUpdateTyping: vi.fn(),
    }),
  },
  setCurrentClearAll: vi.fn(),
}));

vi.mock('@features/users/store/users', () => ({
  getUsersFromChannelSortedByMode: vi.fn(() => []),
  flushCurrentUsers: vi.fn(),
  setUsersClearAll: vi.fn(),
}));

vi.mock('@features/channels/store/channelList', () => ({
  setChannelListClear: vi.fn(),
}));

vi.mock('@features/monitor/store/monitor', () => ({
  clearMonitorList: vi.fn(),
}));

vi.mock('@/network/irc/network', () => ({
  ircDisconnect: vi.fn(),
}));

vi.mock('@features/chat/newMessages', () => ({
  readWindow: vi.fn(),
}));

describe('settings store', () => {
  beforeEach(() => {
    localStorage.clear();
    useSettingsStore.setState({
      isConnecting: false,
      isConnected: false,
      isWizardCompleted: false,
      wizardStep: 'nick',
      nick: '',
      server: undefined,
      isPasswordRequired: undefined,
      connectedTime: 0,
      currentChannelName: 'Status',
      currentChannelCategory: ChannelCategory.status,
      theme: 'modern',
      customThemes: {},
      builtinThemeOverrides: {},
      userModes: [],
      channelModes: { A: [], B: [], C: [], D: [] },
      listRequestRemainingSeconds: -1,
      channelTypes: [],
      supportedOptions: [],
      wizardProgress: { value: 0, label: '' },
      currentUserFlags: [],
      watchLimit: 0,
      monitorLimit: 0,
      silenceLimit: 0,
      isDarkMode: false,
      fontSize: 'medium',
      currentUserHomepage: undefined,
      currentUserColor: undefined,
      highlightWords: [],
    });
    vi.clearAllMocks();
  });

  describe('connection state', () => {
    it('should set isConnecting', () => {
      setIsConnecting(true);
      expect(useSettingsStore.getState().isConnecting).toBe(true);

      setIsConnecting(false);
      expect(useSettingsStore.getState().isConnecting).toBe(false);
    });

    it('should set isConnected', () => {
      setIsConnected(true);
      expect(useSettingsStore.getState().isConnected).toBe(true);

      setIsConnected(false);
      expect(useSettingsStore.getState().isConnected).toBe(false);
    });

    it('should set connected time', () => {
      const timestamp = Date.now();
      setConnectedTime(timestamp);

      expect(getConnectedTime()).toBe(timestamp);
    });
  });

  describe('wizard state', () => {
    it('should set wizard completed status', () => {
      setWizardCompleted(true);
      expect(getIsWizardCompleted()).toBe(true);

      setWizardCompleted(false);
      expect(getIsWizardCompleted()).toBe(false);
    });

    it('should set wizard step', () => {
      setWizardStep('server');
      expect(useSettingsStore.getState().wizardStep).toBe('server');

      setWizardStep('loading');
      expect(useSettingsStore.getState().wizardStep).toBe('loading');

      setWizardStep('password');
      expect(useSettingsStore.getState().wizardStep).toBe('password');

      setWizardStep('channels');
      expect(useSettingsStore.getState().wizardStep).toBe('channels');
    });

    it('should set wizard progress', () => {
      setWizardProgress(50, 'Loading...');

      const progress = getWizardProgress();
      expect(progress.value).toBe(50);
      expect(progress.label).toBe('Loading...');
    });

    it('should update wizard progress', () => {
      setWizardProgress(25, 'Step 1');
      setWizardProgress(75, 'Step 3');

      const progress = getWizardProgress();
      expect(progress.value).toBe(75);
      expect(progress.label).toBe('Step 3');
    });

    it('should dismiss wizard hint permanently', () => {
      expect(useSettingsStore.getState().isWizardHintDismissed).toBe(false);

      setWizardHintDismissed();

      expect(useSettingsStore.getState().isWizardHintDismissed).toBe(true);
    });
  });

  describe('nick management', () => {
    it('should set nick', () => {
      setNick('TestUser');
      expect(getCurrentNick()).toBe('TestUser');
    });

    it('should update nick', () => {
      setNick('OldNick');
      setNick('NewNick');

      expect(getCurrentNick()).toBe('NewNick');
    });

    it('should handle empty nick', () => {
      setNick('');
      expect(getCurrentNick()).toBe('');
    });
  });

  describe('nick change clears user metadata', () => {
    it('should clear all currentUser metadata when nick changes', () => {
      setNick('OldNick');
      setCurrentUserAvatar('https://example.com/avatar.png');
      setCurrentUserDisplayName('Old Display Name');
      setCurrentUserStatus('Away');
      setCurrentUserHomepage('https://example.com');
      setCurrentUserColor('#ff5500');

      setNick('NewNick');

      const state = useSettingsStore.getState();
      expect(state.nick).toBe('NewNick');
      expect(state.currentUserAvatar).toBeUndefined();
      expect(state.currentUserDisplayName).toBeUndefined();
      expect(state.currentUserStatus).toBeUndefined();
      expect(state.currentUserHomepage).toBeUndefined();
      expect(state.currentUserColor).toBeUndefined();
    });

    it('should NOT clear metadata when nick is set to the same value', () => {
      setNick('SameNick');
      setCurrentUserAvatar('https://example.com/avatar.png');
      setCurrentUserDisplayName('My Name');
      setCurrentUserStatus('Online');
      setCurrentUserHomepage('https://example.com');
      setCurrentUserColor('#00ff00');

      setNick('SameNick');

      const state = useSettingsStore.getState();
      expect(state.currentUserAvatar).toBe('https://example.com/avatar.png');
      expect(state.currentUserDisplayName).toBe('My Name');
      expect(state.currentUserStatus).toBe('Online');
      expect(state.currentUserHomepage).toBe('https://example.com');
      expect(state.currentUserColor).toBe('#00ff00');
    });

    it('should clear metadata on reconnect with different nick (simulates failed SASL)', () => {
      // Simulate initial connection with authenticated nick
      setNick('Merovingian');
      setCurrentUserAvatar('https://example.com/merovingian.png');
      setCurrentUserDisplayName('The Merovingian');

      // Simulate reconnect where SASL failed and server assigned a different nick
      setNick('unknown59356');

      const state = useSettingsStore.getState();
      expect(state.nick).toBe('unknown59356');
      expect(state.currentUserAvatar).toBeUndefined();
      expect(state.currentUserDisplayName).toBeUndefined();
    });

    it('should allow setting new metadata after nick change', () => {
      setNick('OldNick');
      setCurrentUserAvatar('https://example.com/old.png');

      setNick('NewNick');
      expect(useSettingsStore.getState().currentUserAvatar).toBeUndefined();

      // New metadata arrives for new nick
      setCurrentUserAvatar('https://example.com/new.png');
      expect(useSettingsStore.getState().currentUserAvatar).toBe('https://example.com/new.png');
    });
  });

  describe('server management', () => {
    it('should set server', () => {
      const server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.com:6667'],
      };

      useSettingsStore.getState().setServer(server);
      expect(useSettingsStore.getState().server).toEqual(server);
    });

    it('should set password required status', () => {
      setIsPasswordRequired(true);
      expect(getIsPasswordRequired()).toBe(true);

      setIsPasswordRequired(false);
      expect(getIsPasswordRequired()).toBe(false);
    });
  });

  describe('channel management', () => {
    it('should get current channel name', () => {
      expect(getCurrentChannelName()).toBe('Status');
    });

    it('should get current channel category', () => {
      expect(getCurrentChannelCategory()).toBe(ChannelCategory.status);
    });

    it('should set channel types', () => {
      setChannelTypes(['#', '&']);
      expect(getChannelTypes()).toEqual(['#', '&']);
    });

    it('should return default channel types when empty (before 005 arrives)', () => {
      setChannelTypes([]);
      expect(getChannelTypes()).toEqual(['#', '&']);
    });

    it('should read the channel it switches to', () => {
      setCurrentChannelName('#chan', ChannelCategory.channel);

      expect(getCurrentChannelName()).toBe('#chan');
      expect(readWindow).toHaveBeenCalledWith('#chan');
    });
  });

  describe('theme management', () => {
    it('should set theme to modern', () => {
      setTheme('modern');
      expect(useSettingsStore.getState().theme).toBe('modern');
    });

    it('should set theme to classic', () => {
      setTheme('classic');
      expect(useSettingsStore.getState().theme).toBe('classic');
    });

    it('should toggle theme', () => {
      setTheme('modern');
      expect(useSettingsStore.getState().theme).toBe('modern');

      setTheme('classic');
      expect(useSettingsStore.getState().theme).toBe('classic');
    });

    it('should set theme to a custom theme id', () => {
      const id = useSettingsStore.getState().addCustomTheme('My theme', '.sic-msg {}');
      setTheme(id);
      expect(useSettingsStore.getState().theme).toBe(id);
    });
  });

  describe('custom themes', () => {
    it('should add a custom theme and return its id', () => {
      const id = useSettingsStore.getState().addCustomTheme('Neon', '.sic-msg { color: lime; }');

      expect(id).toBeTruthy();
      expect(useSettingsStore.getState().customThemes[id]).toEqual({ name: 'Neon', css: '.sic-msg { color: lime; }' });
    });

    it('should update a custom theme', () => {
      const id = useSettingsStore.getState().addCustomTheme('Neon', '.sic-msg {}');

      useSettingsStore.getState().updateCustomTheme(id, { css: '.sic-msg { color: red; }' });

      expect(useSettingsStore.getState().customThemes[id]).toEqual({ name: 'Neon', css: '.sic-msg { color: red; }' });
    });

    it('should ignore updates to a nonexistent custom theme', () => {
      useSettingsStore.getState().updateCustomTheme('missing-id', { css: 'x' });

      expect(useSettingsStore.getState().customThemes).toEqual({});
    });

    it('should delete a custom theme', () => {
      const id = useSettingsStore.getState().addCustomTheme('Neon', '.sic-msg {}');

      useSettingsStore.getState().deleteCustomTheme(id);

      expect(useSettingsStore.getState().customThemes[id]).toBeUndefined();
    });

    it('should fall back to the default theme when deleting the active custom theme', () => {
      const id = useSettingsStore.getState().addCustomTheme('Neon', '.sic-msg {}');
      setTheme(id);

      useSettingsStore.getState().deleteCustomTheme(id);

      expect(useSettingsStore.getState().theme).toBe('modern');
    });

    it('should keep the active theme when deleting another custom theme', () => {
      const id = useSettingsStore.getState().addCustomTheme('Neon', '.sic-msg {}');
      setTheme('classic');

      useSettingsStore.getState().deleteCustomTheme(id);

      expect(useSettingsStore.getState().theme).toBe('classic');
    });
  });

  describe('builtin theme overrides', () => {
    it('should store edited CSS for a builtin theme', () => {
      useSettingsStore.getState().setBuiltinThemeCss('classic', '.sic-msg { color: red; }');

      expect(useSettingsStore.getState().builtinThemeOverrides.classic).toBe('.sic-msg { color: red; }');
    });

    it('should drop the override when the CSS equals the shipped default', async () => {
      const { BUILTIN_THEMES } = await import('@features/themes/builtinThemes');
      useSettingsStore.getState().setBuiltinThemeCss('classic', '.sic-msg { color: red; }');

      useSettingsStore.getState().setBuiltinThemeCss('classic', BUILTIN_THEMES.classic.css);

      expect(useSettingsStore.getState().builtinThemeOverrides.classic).toBeUndefined();
    });

    it('should reset a builtin theme override', () => {
      useSettingsStore.getState().setBuiltinThemeCss('modern', '.sic-msg { color: red; }');

      useSettingsStore.getState().resetBuiltinThemeCss('modern');

      expect(useSettingsStore.getState().builtinThemeOverrides.modern).toBeUndefined();
    });

    it('should keep other overrides when resetting one builtin theme', () => {
      useSettingsStore.getState().setBuiltinThemeCss('modern', '.a {}');
      useSettingsStore.getState().setBuiltinThemeCss('classic', '.b {}');

      useSettingsStore.getState().resetBuiltinThemeCss('modern');

      expect(useSettingsStore.getState().builtinThemeOverrides).toEqual({ classic: '.b {}' });
    });
  });

  describe('theme persistence and migration', () => {
    it('should persist theme, customThemes and builtinThemeOverrides', () => {
      const id = useSettingsStore.getState().addCustomTheme('Neon', '.sic-msg {}');
      useSettingsStore.getState().setBuiltinThemeCss('classic', '.override {}');
      setTheme(id);

      const persisted = JSON.parse(localStorage.getItem('sic-settings') ?? '{}');
      expect(persisted.state.theme).toBe(id);
      expect(persisted.state.customThemes[id]).toEqual({ name: 'Neon', css: '.sic-msg {}' });
      expect(persisted.state.builtinThemeOverrides).toEqual({ classic: '.override {}' });
    });

    it('should keep classic theme when migrating from version 3', async () => {
      localStorage.setItem('sic-settings', JSON.stringify({ state: { theme: 'classic' }, version: 3 }));

      await useSettingsStore.persist.rehydrate();

      expect(useSettingsStore.getState().theme).toBe('classic');
      expect(useSettingsStore.getState().customThemes).toEqual({});
      expect(useSettingsStore.getState().builtinThemeOverrides).toEqual({});
    });

    it('should fall back to modern when migrating an unknown theme value', async () => {
      localStorage.setItem('sic-settings', JSON.stringify({ state: { theme: 'weird' }, version: 3 }));

      await useSettingsStore.persist.rehydrate();

      expect(useSettingsStore.getState().theme).toBe('modern');
    });
  });

  describe('modes management', () => {
    it('should set user modes', () => {
      const modes = [
        { symbol: '@', flag: 'o' },
        { symbol: '+', flag: 'v' },
      ];

      setUserModes(modes);
      expect(getUserModes()).toEqual(modes);
    });

    it('should set channel modes', () => {
      const modes = {
        A: ['b', 'e', 'I'],
        B: ['k'],
        C: ['l'],
        D: ['i', 'm', 'n', 's', 't'],
      };

      setChannelModes(modes);
      expect(getChannelModes()).toEqual(modes);
    });

    it('should update user modes', () => {
      setUserModes([{ symbol: '@', flag: 'o' }]);
      setUserModes([{ symbol: '+', flag: 'v' }]);

      expect(getUserModes()).toEqual([{ symbol: '+', flag: 'v' }]);
    });
  });

  describe('list request', () => {
    it('should set list request remaining seconds', () => {
      setListRequestRemainingSeconds(60);
      expect(useSettingsStore.getState().listRequestRemainingSeconds).toBe(60);
    });

    it('should handle negative value', () => {
      setListRequestRemainingSeconds(-1);
      expect(useSettingsStore.getState().listRequestRemainingSeconds).toBe(-1);
    });
  });

  describe('supported options', () => {
    it('should add supported option', () => {
      setSupportedOption('WHOX');
      expect(isSupportedOption('WHOX')).toBe(true);
    });

    it('should return false for unsupported option', () => {
      expect(isSupportedOption('UNKNOWN')).toBe(false);
    });

    it('should accumulate supported options', () => {
      setSupportedOption('WHOX');
      setSupportedOption('MONITOR');
      setSupportedOption('WATCH');

      expect(isSupportedOption('WHOX')).toBe(true);
      expect(isSupportedOption('MONITOR')).toBe(true);
      expect(isSupportedOption('WATCH')).toBe(true);
    });
  });

  describe('current user flags', () => {
    it('should add flag to current user', () => {
      setCurrentUserFlag('r', true);
      expect(getCurrentUserFlags()).toContain('r');
    });

    it('should remove flag from current user', () => {
      setCurrentUserFlag('r', true);
      setCurrentUserFlag('r', false);

      expect(getCurrentUserFlags()).not.toContain('r');
    });

    it('should handle multiple flags', () => {
      setCurrentUserFlag('r', true);
      setCurrentUserFlag('x', true);
      setCurrentUserFlag('i', true);

      const flags = getCurrentUserFlags();
      expect(flags).toContain('r');
      expect(flags).toContain('x');
      expect(flags).toContain('i');
    });

    it('should remove specific flag only', () => {
      setCurrentUserFlag('r', true);
      setCurrentUserFlag('x', true);
      setCurrentUserFlag('r', false);

      const flags = getCurrentUserFlags();
      expect(flags).not.toContain('r');
      expect(flags).toContain('x');
    });
  });

  describe('limits', () => {
    it('should set and get watch limit', () => {
      setWatchLimit(100);
      expect(getWatchLimit()).toBe(100);
    });

    it('should set and get monitor limit', () => {
      setMonitorLimit(200);
      expect(getMonitorLimit()).toBe(200);
    });

    it('should set and get silence limit', () => {
      setSilenceLimit(50);
      expect(getSilenceLimit()).toBe(50);
    });

    it('should default limits to 0', () => {
      expect(getWatchLimit()).toBe(0);
      expect(getMonitorLimit()).toBe(0);
      expect(getSilenceLimit()).toBe(0);
    });
  });

  describe('immutability', () => {
    it('should not mutate supported options array', () => {
      setSupportedOption('WHOX');
      const optionsBefore = useSettingsStore.getState().supportedOptions;

      setSupportedOption('MONITOR');
      const optionsAfter = useSettingsStore.getState().supportedOptions;

      expect(optionsBefore).not.toBe(optionsAfter);
    });

    it('should not mutate current user flags array', () => {
      setCurrentUserFlag('r', true);
      const flagsBefore = useSettingsStore.getState().currentUserFlags;

      setCurrentUserFlag('x', true);
      const flagsAfter = useSettingsStore.getState().currentUserFlags;

      expect(flagsBefore).not.toBe(flagsAfter);
    });
  });

  describe('setIsAutoAway', () => {
    it('should set isAutoAway to true', () => {
      useSettingsStore.getState().setIsAutoAway(true);

      expect(useSettingsStore.getState().isAutoAway).toBe(true);
    });

    it('should set isAutoAway to false', () => {
      useSettingsStore.getState().setIsAutoAway(true);
      useSettingsStore.getState().setIsAutoAway(false);

      expect(useSettingsStore.getState().isAutoAway).toBe(false);
    });

    it('should reset isAutoAway on resetWizardState', () => {
      useSettingsStore.getState().setIsAutoAway(true);
      useSettingsStore.getState().resetWizardState();

      expect(useSettingsStore.getState().isAutoAway).toBe(false);
    });
  });

  describe('dark mode', () => {
    it('should toggle dark mode', () => {
      expect(useSettingsStore.getState().isDarkMode).toBe(false);

      toggleDarkMode();
      expect(useSettingsStore.getState().isDarkMode).toBe(true);

      toggleDarkMode();
      expect(useSettingsStore.getState().isDarkMode).toBe(false);
    });

    it('should preserve isDarkMode on resetWizardState', () => {
      useSettingsStore.setState({ isDarkMode: true });
      useSettingsStore.getState().resetWizardState();

      expect(useSettingsStore.getState().isDarkMode).toBe(true);
    });
  });

  describe('hide avatars in users list', () => {
    it('should set hideAvatarsInUsersList to true', () => {
      setHideAvatarsInUsersList(true);
      expect(useSettingsStore.getState().hideAvatarsInUsersList).toBe(true);
    });

    it('should set hideAvatarsInUsersList to false', () => {
      setHideAvatarsInUsersList(true);
      setHideAvatarsInUsersList(false);
      expect(useSettingsStore.getState().hideAvatarsInUsersList).toBe(false);
    });

    it('should default hideAvatarsInUsersList to false', () => {
      expect(useSettingsStore.getState().hideAvatarsInUsersList).toBe(false);
    });

    it('should preserve hideAvatarsInUsersList on resetWizardState', () => {
      setHideAvatarsInUsersList(true);
      useSettingsStore.getState().resetWizardState();

      expect(useSettingsStore.getState().hideAvatarsInUsersList).toBe(true);
    });
  });

  describe('font size', () => {
    it('should set fontSize to small', () => {
      setFontSize('small');
      expect(useSettingsStore.getState().fontSize).toBe('small');
    });

    it('should set fontSize to medium', () => {
      setFontSize('small');
      setFontSize('medium');
      expect(useSettingsStore.getState().fontSize).toBe('medium');
    });

    it('should set fontSize to large', () => {
      setFontSize('large');
      expect(useSettingsStore.getState().fontSize).toBe('large');
    });

    it('should default fontSize to medium', () => {
      expect(useSettingsStore.getState().fontSize).toBe('medium');
    });

    it('should preserve fontSize on resetWizardState', () => {
      setFontSize('large');
      useSettingsStore.getState().resetWizardState();

      expect(useSettingsStore.getState().fontSize).toBe('large');
    });
  });

  describe('current user homepage', () => {
    it('should set currentUserHomepage', () => {
      setCurrentUserHomepage('https://example.com');
      expect(useSettingsStore.getState().currentUserHomepage).toBe('https://example.com');
    });

    it('should clear currentUserHomepage with undefined', () => {
      setCurrentUserHomepage('https://example.com');
      setCurrentUserHomepage(undefined);
      expect(useSettingsStore.getState().currentUserHomepage).toBeUndefined();
    });

    it('should default currentUserHomepage to undefined', () => {
      expect(useSettingsStore.getState().currentUserHomepage).toBeUndefined();
    });

    it('should reset currentUserHomepage on resetWizardState', () => {
      setCurrentUserHomepage('https://example.com');
      useSettingsStore.getState().resetWizardState();

      expect(useSettingsStore.getState().currentUserHomepage).toBeUndefined();
    });
  });

  describe('current user color', () => {
    it('should set currentUserColor', () => {
      setCurrentUserColor('#ff5500');
      expect(useSettingsStore.getState().currentUserColor).toBe('#ff5500');
    });

    it('should clear currentUserColor with undefined', () => {
      setCurrentUserColor('#ff5500');
      setCurrentUserColor(undefined);
      expect(useSettingsStore.getState().currentUserColor).toBeUndefined();
    });

    it('should default currentUserColor to undefined', () => {
      expect(useSettingsStore.getState().currentUserColor).toBeUndefined();
    });

    it('should reset currentUserColor on resetWizardState', () => {
      setCurrentUserColor('#ff5500');
      useSettingsStore.getState().resetWizardState();

      expect(useSettingsStore.getState().currentUserColor).toBeUndefined();
    });
  });

  describe('persistence', () => {
    it('should write preferences to localStorage', () => {
      useSettingsStore.setState({ isDarkMode: true });
      setTheme('classic');
      setFontSize('large');
      setHideAvatarsInUsersList(true);
      setHideTypingIndicator(true);
      useSettingsStore.getState().setMotionPreference('reduced');
      setFontFormatting({ bold: true });

      const stored = JSON.parse(localStorage.getItem('sic-settings') ?? '{}');
      expect(stored.state.isDarkMode).toBe(true);
      expect(stored.state.theme).toBe('classic');
      expect(stored.state.fontSize).toBe('large');
      expect(stored.state.hideAvatarsInUsersList).toBe(true);
      expect(stored.state.hideTypingIndicator).toBe(true);
      expect(stored.state.motionPreference).toBe('reduced');
      expect(stored.state.fontFormatting.bold).toBe(true);
    });

    it('should write highlight words to localStorage', () => {
      useSettingsStore.getState().setHighlightWords(['deploy', 'release']);

      const stored = JSON.parse(localStorage.getItem('sic-settings') ?? '{}');
      expect(stored.state.highlightWords).toEqual(['deploy', 'release']);
      expect(getHighlightWords()).toEqual(['deploy', 'release']);
    });

    it('should have no highlight words when restoring settings saved before they existed', async () => {
      localStorage.setItem('sic-settings', JSON.stringify({ state: { nick: 'SavedNick' }, version: 4 }));

      await useSettingsStore.persist.rehydrate();

      expect(getCurrentNick()).toBe('SavedNick');
      expect(getHighlightWords()).toEqual([]);
    });

    it('should default motion to system when restoring settings saved before the preference existed', async () => {
      localStorage.setItem('sic-settings', JSON.stringify({ state: { nick: 'SavedNick' }, version: 4 }));

      await useSettingsStore.persist.rehydrate();

      expect(useSettingsStore.getState().motionPreference).toBe('system');
    });

    it('should write nick and server to localStorage', () => {
      setNick('PersistUser');
      const server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.com:6667'],
      };
      setServer(server);

      const stored = JSON.parse(localStorage.getItem('sic-settings') ?? '{}');
      expect(stored.state.nick).toBe('PersistUser');
      expect(stored.state.server).toEqual(server);
    });

    it('should NOT write transient connection state to localStorage', () => {
      setIsConnecting(true);
      setIsConnected(true);
      setConnectedTime(123456);

      const stored = JSON.parse(localStorage.getItem('sic-settings') ?? '{}');
      expect(stored.state.isConnecting).toBeUndefined();
      expect(stored.state.isConnected).toBeUndefined();
      expect(stored.state.connectedTime).toBeUndefined();
    });

    it('should write isWizardCompleted to localStorage', () => {
      setWizardCompleted(true);

      const stored = JSON.parse(localStorage.getItem('sic-settings') ?? '{}');
      expect(stored.state.isWizardCompleted).toBe(true);
    });

    it('should update isWizardCompleted in localStorage when reset', () => {
      setWizardCompleted(true);
      setWizardCompleted(false);

      const stored = JSON.parse(localStorage.getItem('sic-settings') ?? '{}');
      expect(stored.state.isWizardCompleted).toBe(false);
    });

    it('should rehydrate isWizardCompleted after page reload', () => {
      const persistedData = {
        state: {
          isWizardCompleted: true,
          nick: 'SavedNick',
          server: { default: 0, encoding: 'utf8', network: 'Net', servers: ['irc.net:6667'] },
        },
        version: 1,
      };
      localStorage.setItem('sic-settings', JSON.stringify(persistedData));

      useSettingsStore.persist.rehydrate();

      expect(getIsWizardCompleted()).toBe(true);
    });

    it('should stay in main view after page reload when wizard was completed', () => {
      // Simulate localStorage as saved from a previous session where wizard was completed
      localStorage.setItem('sic-settings', JSON.stringify({ state: { isWizardCompleted: true }, version: 1 }));

      // beforeEach already reset in-memory state to false — confirm fresh-page defaults
      expect(getIsWizardCompleted()).toBe(false);

      // Rehydrate simulates the store reading localStorage on page load
      useSettingsStore.persist.rehydrate();

      // Should restore completed state — no wizard shown
      expect(getIsWizardCompleted()).toBe(true);
    });

    it('should return to wizard after page reload when wizard was never completed', () => {
      // isWizardCompleted defaults to false and is never set true
      // so localStorage either has false or the key is missing

      useSettingsStore.persist.rehydrate();

      expect(getIsWizardCompleted()).toBe(false);
    });

    it('should rehydrate preferences from localStorage', () => {
      const persistedData = {
        state: {
          isDarkMode: true,
          theme: 'classic',
          fontSize: 'small',
          hideAvatarsInUsersList: true,
          hideTypingIndicator: true,
          fontFormatting: { colorCode: 4, bold: true, italic: false, underline: false },
          nick: 'SavedNick',
          server: { default: 0, encoding: 'utf8', network: 'Net', servers: ['irc.net:6667'] },
          isWizardCompleted: true,
        },
        version: 1,
      };
      localStorage.setItem('sic-settings', JSON.stringify(persistedData));

      // Trigger rehydration
      useSettingsStore.persist.rehydrate();

      expect(useSettingsStore.getState().isDarkMode).toBe(true);
      expect(useSettingsStore.getState().theme).toBe('classic');
      expect(useSettingsStore.getState().fontSize).toBe('small');
      expect(useSettingsStore.getState().hideAvatarsInUsersList).toBe(true);
      expect(useSettingsStore.getState().hideTypingIndicator).toBe(true);
      expect(useSettingsStore.getState().fontFormatting.bold).toBe(true);
      expect(getCurrentNick()).toBe('SavedNick');
      expect(getServer()).toEqual(persistedData.state.server);
      expect(getIsWizardCompleted()).toBe(true);
    });

    it('should preserve nick and server on resetWizardState', () => {
      setNick('MyNick');
      const server = {
        default: 0,
        encoding: 'utf8',
        network: 'TestNet',
        servers: ['irc.test.com:6667'],
      };
      setServer(server);

      useSettingsStore.getState().resetWizardState();

      expect(getCurrentNick()).toBe('MyNick');
      expect(getServer()).toEqual(server);
    });

    it('should preserve fontFormatting on resetWizardState', () => {
      setFontFormatting({ bold: true, italic: true });
      useSettingsStore.getState().resetWizardState();

      const formatting = useSettingsStore.getState().fontFormatting;
      expect(formatting.bold).toBe(true);
      expect(formatting.italic).toBe(true);
    });

    it('should write serverPasswords to localStorage', () => {
      setServer({ default: 0, network: 'TestNet', servers: ['irc.test.com:6667'], encoding: 'utf-8', tls: false });
      setEncryptedPassword('encrypted-data', 'TestNick');

      const stored = JSON.parse(localStorage.getItem('sic-settings') ?? '{}');
      expect(stored.state.serverPasswords).toEqual({ TestNet: { encrypted: 'encrypted-data', nick: 'TestNick' } });
    });

    it('should rehydrate serverPasswords from localStorage', () => {
      const persistedData = {
        state: {
          serverPasswords: { TestNet: { encrypted: 'saved-encrypted', nick: 'SavedNick' } },
          server: { default: 0, network: 'TestNet', servers: ['irc.test.com:6667'], encoding: 'utf-8', tls: false },
          nick: 'SavedNick',
        },
        version: 3,
      };
      localStorage.setItem('sic-settings', JSON.stringify(persistedData));

      useSettingsStore.persist.rehydrate();

      expect(getEncryptedPassword()).toBe('saved-encrypted');
      expect(getPasswordNick()).toBe('SavedNick');
    });
  });

  describe('encrypted password', () => {
    const testServer = { default: 0, network: 'TestNet', servers: ['irc.test.com:6667'], encoding: 'utf-8', tls: false };

    beforeEach(() => {
      setServer(testServer);
    });

    it('should set encrypted password and nick', () => {
      setEncryptedPassword('encrypted-data', 'TestNick');

      expect(getEncryptedPassword()).toBe('encrypted-data');
      expect(getPasswordNick()).toBe('TestNick');
    });

    it('should clear encrypted password with undefined', () => {
      setEncryptedPassword('encrypted-data', 'TestNick');
      setEncryptedPassword(undefined, undefined);

      expect(getEncryptedPassword()).toBeUndefined();
      expect(getPasswordNick()).toBeUndefined();
    });

    it('should default encrypted password to undefined', () => {
      expect(getEncryptedPassword()).toBeUndefined();
      expect(getPasswordNick()).toBeUndefined();
    });

    it('should preserve encrypted password on resetWizardState', () => {
      setEncryptedPassword('encrypted-data', 'TestNick');
      useSettingsStore.getState().resetWizardState();

      // Server is cleared by resetWizardState, so re-set it to read the password
      setServer(testServer);
      expect(getEncryptedPassword()).toBe('encrypted-data');
      expect(getPasswordNick()).toBe('TestNick');
    });

    it('should preserve encrypted password when nick changes', () => {
      setNick('OldNick');
      setEncryptedPassword('encrypted-data', 'OldNick');

      setNick('NewNick');

      // Password is preserved per server, passwordNick still reflects who saved it
      expect(getEncryptedPassword()).toBe('encrypted-data');
      expect(getPasswordNick()).toBe('OldNick');
    });

    it('should NOT clear encrypted password when nick is set to the same value', () => {
      setNick('SameNick');
      setEncryptedPassword('encrypted-data', 'SameNick');

      setNick('SameNick');

      expect(getEncryptedPassword()).toBe('encrypted-data');
      expect(getPasswordNick()).toBe('SameNick');
    });

    it('should store passwords per server', () => {
      setEncryptedPassword('pass1', 'Nick1');

      const otherServer = { default: 0, network: 'OtherNet', servers: ['irc.other.com:6667'], encoding: 'utf-8', tls: false };
      setServer(otherServer);
      setEncryptedPassword('pass2', 'Nick2');

      expect(getEncryptedPassword()).toBe('pass2');
      expect(getPasswordNick()).toBe('Nick2');

      setServer(testServer);
      expect(getEncryptedPassword()).toBe('pass1');
      expect(getPasswordNick()).toBe('Nick1');
    });

    it('should return undefined when no server is set', () => {
      useSettingsStore.setState({ server: undefined });
      expect(getEncryptedPassword()).toBeUndefined();
      expect(getPasswordNick()).toBeUndefined();
    });
  });

  describe('changeServer', () => {
    it('should reset wizard state', () => {
      setWizardCompleted(true);
      setIsConnected(true);
      setNick('TestNick');

      changeServer();

      expect(getIsWizardCompleted()).toBe(false);
      expect(useSettingsStore.getState().isConnected).toBe(false);
      expect(useSettingsStore.getState().wizardStep).toBe('nick');
    });

    it('should clear nick and server', () => {
      setNick('TestNick');
      setServer({ default: 0, network: 'test', servers: ['irc.test.com:6667'], encoding: 'utf-8', tls: false });

      changeServer();

      expect(getCurrentNick()).toBe('');
      expect(getServer()).toBeUndefined();
    });

    it('should preserve encrypted password per server after changing server', () => {
      setServer({ default: 0, network: 'TestNet', servers: ['irc.test.com:6667'], encoding: 'utf-8', tls: false });
      setEncryptedPassword('encrypted-data', 'TestNick');

      changeServer();

      // No server set, so getters return undefined
      expect(getEncryptedPassword()).toBeUndefined();

      // But password is still stored for TestNet
      setServer({ default: 0, network: 'TestNet', servers: ['irc.test.com:6667'], encoding: 'utf-8', tls: false });
      expect(getEncryptedPassword()).toBe('encrypted-data');
      expect(getPasswordNick()).toBe('TestNick');
    });

    it('should preserve user preferences', () => {
      useSettingsStore.setState({ isDarkMode: true });
      setFontSize('large');
      setHideAvatarsInUsersList(true);

      changeServer();

      expect(useSettingsStore.getState().isDarkMode).toBe(true);
      expect(useSettingsStore.getState().fontSize).toBe('large');
      expect(useSettingsStore.getState().hideAvatarsInUsersList).toBe(true);
    });

    it('should clear the monitor list so friend statuses do not leak across servers', () => {
      changeServer();

      expect(vi.mocked(clearMonitorList)).toHaveBeenCalled();
    });

    it('should drop replies being written to messages of the server before', () => {
      setReplyTo('#chan', { id: 'm1', message: 'hi', target: '#chan', time: '2026-10-23T10:00:00.000Z', category: MessageCategory.default });

      changeServer();

      expect(getReplyTo('#chan')).toBeUndefined();
    });
  });

  describe('clearForAnotherNetwork', () => {
    it('forgets what was learned on the network before, and its channels', () => {
      useSettingsStore.setState({ networkName: 'Libera.Chat', channelTypes: ['#'], currentUserFlags: ['away'], monitorLimit: 100, isConnected: true });

      clearForAnotherNetwork();

      const state = useSettingsStore.getState();
      expect(state.networkName).toBeUndefined();
      expect(state.channelTypes).toEqual([]);
      expect(state.currentUserFlags).toEqual([]);
      expect(state.monitorLimit).toBe(0);
      expect(state.isConnected).toBe(false);
      expect(vi.mocked(setChannelsClearAll)).toHaveBeenCalled();
      expect(vi.mocked(forgetChannelsToAutoJoin)).toHaveBeenCalled();
      expect(vi.mocked(clearMonitorList)).toHaveBeenCalled();
    });

    it('keeps the wizard where it is, and the server and nick', () => {
      const server = { default: 0, network: 'bouncer', servers: ['bouncer.example.net'], encoding: 'utf-8' };
      setServer(server);
      setNick('alice');
      useSettingsStore.setState({ isWizardCompleted: false, wizardStep: 'loading', wizardProgress: { value: 2, label: 'Connected' } });

      clearForAnotherNetwork();

      const state = useSettingsStore.getState();
      expect(state.wizardStep).toBe('loading');
      expect(state.wizardProgress).toEqual({ value: 2, label: 'Connected' });
      expect(state.isWizardCompleted).toBe(false);
      expect(getServer()).toEqual(server);
      expect(getCurrentNick()).toBe('alice');
    });
  });
});
