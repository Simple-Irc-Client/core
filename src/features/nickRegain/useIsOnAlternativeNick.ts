import { isSameName, useSettingsStore } from '@features/settings/store/settings';

/** Connected under another nick than the one the user chose, because the server had it taken */
export const useIsOnAlternativeNick = (): boolean =>
  useSettingsStore((state) => state.isConnected && state.wantedNick !== undefined && !isSameName(state.wantedNick, state.nick));
