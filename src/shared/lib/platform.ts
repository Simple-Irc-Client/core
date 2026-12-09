export const isMac = typeof navigator !== 'undefined' && navigator.platform.toUpperCase().includes('MAC');

/** Shown inside another site's page; a cross-origin parent can't be compared, which only an embedding has */
export const isEmbedded = (): boolean => {
  try {
    return globalThis.self !== globalThis.top;
  } catch {
    return true;
  }
};
