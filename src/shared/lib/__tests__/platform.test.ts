import { afterEach, describe, expect, it, vi } from 'vitest';
import { isEmbedded } from '../platform';

describe('isEmbedded', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is false on a page of its own', () => {
    expect(isEmbedded()).toBe(false);
  });

  it('is true in a frame of a page from the same site', () => {
    vi.stubGlobal('top', {});

    expect(isEmbedded()).toBe(true);
  });

  it('is true in a frame of another site, whose page cannot be reached', () => {
    vi.spyOn(globalThis, 'top', 'get').mockImplementation(() => {
      throw new DOMException('Blocked a frame', 'SecurityError');
    });

    expect(isEmbedded()).toBe(true);
  });
});
