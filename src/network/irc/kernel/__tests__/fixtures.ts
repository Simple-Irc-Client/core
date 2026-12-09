import { afterEach, beforeEach, vi } from 'vitest';
import * as networkFile from '@/network/irc/network';
import * as attentionFile from '@/runtime/attention';
import { endIrcSession } from '@/network/irc/session';

export const defaultUserModes = [
  { symbol: '!', flag: 'y' }, // LibraIRC
  { symbol: '~', flag: 'q' },
  { symbol: '&', flag: 'a' },
  { symbol: '@', flag: 'o' },
  { symbol: '%', flag: 'h' },
  { symbol: '+', flag: 'v' },
];

/** Registers the hooks every kernel test file needs; call inside the top-level describe. */
export const setupKernelTest = (): void => {
  beforeEach(() => {
    // handleConnected (on 001) starts a real 30s keepalive interval; stub it by
    // default so tests don't leak timers. Tests that assert on it re-spy.
    vi.spyOn(networkFile, 'startKeepalive').mockImplementation(() => {});
    // A close would otherwise start a real reconnect cycle; tests that assert on it re-spy
    vi.spyOn(networkFile, 'reconnectUnlessServerClosed').mockImplementation(() => {});
    // Kernel tests run without a page: the user is looking at the app unless a test says otherwise
    vi.spyOn(attentionFile, 'isAppInFront').mockReturnValue(true);
  });

  // Every test starts on a connection of its own
  afterEach(() => {
    endIrcSession();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });
};
