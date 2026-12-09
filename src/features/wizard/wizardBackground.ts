import { isEmbedded } from '@shared/lib/platform';
import { getBackgroundParam } from '@shared/lib/queryParams';

/** `?background=none`: the page embedding the client shows through */
const TRANSPARENT_BACKGROUND = 'none';

export type WizardBackground =
  | { kind: 'gradient' }
  | { kind: 'image'; url: string }
  /** The theme's own background: a colourful one looks out of place in someone else's page */
  | { kind: 'plain' }
  | { kind: 'transparent' };

export const resolveWizardBackground = (backgroundParam: string | undefined, isInFrame: boolean): WizardBackground => {
  if (backgroundParam === TRANSPARENT_BACKGROUND) {
    return { kind: 'transparent' };
  }
  if (backgroundParam !== undefined && backgroundParam !== '') {
    return { kind: 'image', url: backgroundParam };
  }
  return isInFrame ? { kind: 'plain' } : { kind: 'gradient' };
};

export const getWizardBackground = (): WizardBackground => resolveWizardBackground(getBackgroundParam(), isEmbedded());
