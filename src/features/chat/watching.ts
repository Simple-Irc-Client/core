import { isAppInFront } from '@/runtime/attention';
import { getCurrentChannelName, isSameName } from '@features/networks/store/networks';

/** The window is open in front of the user, so what arrives in it is read as it comes */
export const isWatching = (window: string): boolean => isSameName(window, getCurrentChannelName()) && isAppInFront();
