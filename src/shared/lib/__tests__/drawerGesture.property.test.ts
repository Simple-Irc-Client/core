import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { getClosingDistance, getDrawerTranslation, shouldCompleteDrawerClose } from '../drawerGesture';

describe('drawer gestures', () => {
  it('follows only the closing direction for either side', () => {
    expect(getClosingDistance('left', 200, 150)).toBe(50);
    expect(getClosingDistance('left', 200, 250)).toBe(0);
    expect(getClosingDistance('right', 200, 250)).toBe(50);
    expect(getClosingDistance('right', 200, 150)).toBe(0);
    expect(getDrawerTranslation('left', 50)).toBe('translateX(-50px)');
    expect(getDrawerTranslation('right', 50)).toBe('translateX(50px)');
  });

  it('uses the distance and flick thresholds for every positive width', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 1000 }),
      fc.integer({ min: 0, max: 1500 }),
      fc.integer({ min: 0, max: 2000 }),
      (width, distance, velocity) => {
        const expected = Math.min(distance, width) / width >= 0.25 || velocity * 1000 >= width;
        expect(shouldCompleteDrawerClose(distance, width, velocity)).toBe(expected);
      },
    ));
  });

  it('never closes for an invalid width or reverse movement', () => {
    expect(shouldCompleteDrawerClose(100, 0, 10)).toBe(false);
    expect(shouldCompleteDrawerClose(-10, 300, -1)).toBe(false);
  });
});
