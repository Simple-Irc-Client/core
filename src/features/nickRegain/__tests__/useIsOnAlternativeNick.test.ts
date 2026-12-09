import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { connectTestNetwork, resetNetworks, setTestSession } from '@/test/networks';
import { useIsOnAlternativeNick } from '../useIsOnAlternativeNick';

const isOnAlternativeNick = (state: { isConnected: boolean; nick: string; wantedNick: string | undefined }): boolean => {
  resetNetworks();
  connectTestNetwork();
  setTestSession(state);
  return renderHook(() => useIsOnAlternativeNick()).result.current;
};

describe('useIsOnAlternativeNick', () => {
  it('is true when connected under another nick than the wanted one', () => {
    expect(isOnAlternativeNick({ isConnected: true, nick: 'piotr_', wantedNick: 'piotr' })).toBe(true);
  });

  it('is false without a wanted nick', () => {
    expect(isOnAlternativeNick({ isConnected: true, nick: 'piotr', wantedNick: undefined })).toBe(false);
  });

  it('is false when disconnected', () => {
    expect(isOnAlternativeNick({ isConnected: false, nick: 'piotr_', wantedNick: 'piotr' })).toBe(false);
  });

  it('is false when the nicks differ only in case', () => {
    expect(isOnAlternativeNick({ isConnected: true, nick: 'makoo', wantedNick: 'Makoo' })).toBe(false);
  });
});
