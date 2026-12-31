export type DrawerSide = 'left' | 'right';

const CLOSE_DISTANCE_RATIO = 0.25;
const FLICK_WINDOW_MS = 1000;

export const getClosingDistance = (side: DrawerSide, startX: number, currentX: number): number =>
  side === 'left' ? Math.max(0, startX - currentX) : Math.max(0, currentX - startX);

export const getDrawerTranslation = (side: DrawerSide, distance: number): string =>
  `translateX(${side === 'left' ? -distance : distance}px)`;

/** Close after 25% of the width, or when a flick could cover the rest within one second. */
export const shouldCompleteDrawerClose = (distance: number, width: number, velocity: number): boolean => {
  if (width <= 0) {
    return false;
  }

  const clampedDistance = Math.max(0, Math.min(distance, width));
  const closingVelocity = Math.max(0, velocity);
  return clampedDistance / width >= CLOSE_DISTANCE_RATIO || closingVelocity * FLICK_WINDOW_MS >= width;
};
