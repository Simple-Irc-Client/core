import { describe, expect, it } from 'vitest';
import { resolveWizardBackground } from '../wizardBackground';

describe('resolveWizardBackground', () => {
  it('shows the time of day gradient on the client\'s own page', () => {
    expect(resolveWizardBackground(undefined, false)).toEqual({ kind: 'gradient' });
  });

  it('uses the theme\'s plain background inside another site\'s page', () => {
    expect(resolveWizardBackground(undefined, true)).toEqual({ kind: 'plain' });
  });

  it.each([false, true])('shows the picture given in the address (in a frame: %s)', (isInFrame) => {
    expect(resolveWizardBackground('https://example.com/bg.png', isInFrame)).toEqual({ kind: 'image', url: 'https://example.com/bg.png' });
  });

  it.each([false, true])('lets the page underneath show through for background=none (in a frame: %s)', (isInFrame) => {
    expect(resolveWizardBackground('none', isInFrame)).toEqual({ kind: 'transparent' });
  });

  it('treats an empty background like none given', () => {
    expect(resolveWizardBackground('', true)).toEqual({ kind: 'plain' });
  });
});
