import { isSameName, useActiveSession } from '@features/networks/store/networks';

/** Connected under another nick than the one the user chose, because the server had it taken */
export const useIsOnAlternativeNick = (): boolean =>
  useActiveSession((session) => session.isConnected && session.wantedNick !== undefined && !isSameName(session.wantedNick, session.nick));
