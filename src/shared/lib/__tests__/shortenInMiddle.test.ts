import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { ELLIPSIS, shortenInMiddle } from '../shortenInMiddle';

describe('shortenInMiddle', () => {
  it('leaves text that fits unchanged', () => {
    expect(shortenInMiddle('makoo_', 16)).toBe('makoo_');
  });

  it('keeps the start and the end of text that does not fit', () => {
    expect(shortenInMiddle('regain-cr-30-long_', 12)).toBe('regain…long_');
  });

  describe('for any text', () => {
    const text = fc.string({ maxLength: 60 });
    const maxLength = fc.integer({ min: 3, max: 40 });

    it('is never longer than the limit', () => {
      fc.assert(fc.property(text, maxLength, (value, limit) => {
        expect(shortenInMiddle(value, limit).length).toBeLessThanOrEqual(limit);
      }));
    });

    it('keeps the last characters, where an alternative nick has its suffix', () => {
      fc.assert(fc.property(text, maxLength, (value, limit) => {
        const shortened = shortenInMiddle(value, limit);
        const kept = shortened.split(ELLIPSIS).at(-1) ?? '';
        expect(value.endsWith(kept)).toBe(true);
        expect(kept.length).toBeGreaterThanOrEqual(Math.min(value.length, Math.floor((limit - 1) / 2)));
      }));
    });

    it('is the text itself when it fits', () => {
      fc.assert(fc.property(text, maxLength, (value, limit) => {
        fc.pre(value.length <= limit);
        expect(shortenInMiddle(value, limit)).toBe(value);
      }));
    });
  });
});
