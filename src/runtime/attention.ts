/** The app is on screen and has the keyboard: what shows in its open window is being read */
export const isAppInFront = (): boolean =>
  typeof document !== 'undefined' && document.visibilityState === 'visible' && document.hasFocus();
