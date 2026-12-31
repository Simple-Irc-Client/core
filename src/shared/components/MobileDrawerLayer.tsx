import { useEffect, useRef, useState } from 'react';
import { useDrawers } from '@/providers/DrawersContext';
import { cn } from '@shared/lib/utils';
import { getClosingDistance, getDrawerTranslation, shouldCompleteDrawerClose, type DrawerSide } from '@shared/lib/drawerGesture';

const MOBILE_MEDIA = '(max-width: 1023px)';
const DRAG_START_PX = 6;
const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

type DrawerName = 'channels' | 'users';

interface GestureState {
  pointerId: number;
  startX: number;
  startY: number;
  lastTime: number;
  distance: number;
  velocity: number;
  width: number;
  isDragging: boolean;
}

const useMobileMedia = (onDesktop: () => void): boolean => {
  const [isMobile, setIsMobile] = useState(() => globalThis.matchMedia?.(MOBILE_MEDIA).matches ?? false);

  useEffect(() => {
    const media = globalThis.matchMedia?.(MOBILE_MEDIA);
    if (!media) {
      return;
    }

    const update = (): void => {
      setIsMobile(media.matches);
      if (!media.matches) {
        onDesktop();
      }
    };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [onDesktop]);

  return isMobile;
};

const getFocusableElements = (drawer: HTMLElement): HTMLElement[] =>
  Array.from(drawer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));

const isInteractiveTarget = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('button, a, input, textarea, select') !== null;

const clearGestureStyles = (drawer: HTMLElement, backdrop: HTMLButtonElement | null): void => {
  drawer.style.transition = '';
  drawer.style.transform = '';
  if (backdrop) {
    backdrop.style.transition = '';
    backdrop.style.opacity = '';
  }
};

const MobileDrawerLayer = () => {
  const { isChannelsDrawerOpen, isUsersDrawerOpen, closeDrawers } = useDrawers();
  const isMobile = useMobileMedia(closeDrawers);
  const openDrawer: DrawerName | null = isChannelsDrawerOpen ? 'channels' : isUsersDrawerOpen ? 'users' : null;
  const isDrawerOpen = isMobile && openDrawer !== null;
  const backdropRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isDrawerOpen || openDrawer === null) {
      return;
    }

    const drawer = document.querySelector<HTMLElement>(`[data-mobile-drawer="${openDrawer}"]`);
    if (!drawer) {
      return;
    }

    const trigger = document.querySelector<HTMLElement>(`[data-drawer-trigger="${openDrawer}"]`);
    const activeElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousFocus = trigger ?? activeElement;
    const originalRole = drawer.getAttribute('role');
    const originalAriaModal = drawer.getAttribute('aria-modal');
    const originalTabIndex = drawer.getAttribute('tabindex');
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-modal', 'true');

    const focusableElements = getFocusableElements(drawer);
    if (focusableElements.length === 0) {
      drawer.tabIndex = -1;
    }
    (focusableElements[0] ?? drawer).focus();

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeDrawers();
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }

      const elements = getFocusableElements(drawer);
      const first = elements[0];
      const last = elements.at(-1);
      if (!first || !last) {
        event.preventDefault();
        drawer.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (originalRole === null) {
        drawer.removeAttribute('role');
      } else {
        drawer.setAttribute('role', originalRole);
      }
      if (originalAriaModal === null) {
        drawer.removeAttribute('aria-modal');
      } else {
        drawer.setAttribute('aria-modal', originalAriaModal);
      }
      if (originalTabIndex === null) {
        drawer.removeAttribute('tabindex');
      } else {
        drawer.setAttribute('tabindex', originalTabIndex);
      }
      if (previousFocus?.isConnected) {
        previousFocus.focus();
      }
    };
  }, [closeDrawers, isDrawerOpen, openDrawer]);

  useEffect(() => {
    if (!isDrawerOpen || openDrawer === null) {
      return;
    }

    const drawer = document.querySelector<HTMLElement>(`[data-mobile-drawer="${openDrawer}"]`);
    const handle = drawer?.querySelector<HTMLElement>('[data-drawer-gesture-handle]');
    if (!drawer || !handle) {
      return;
    }

    const side: DrawerSide = openDrawer === 'channels' ? 'left' : 'right';
    const backdrop = backdropRef.current;
    let gesture: GestureState | null = null;

    const handlePointerDown = (event: PointerEvent): void => {
      if (event.pointerType === 'mouse' || event.button !== 0 || isInteractiveTarget(event.target)) {
        return;
      }

      gesture = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastTime: event.timeStamp,
        distance: 0,
        velocity: 0,
        width: drawer.getBoundingClientRect().width,
        isDragging: false,
      };
      handle.setPointerCapture?.(event.pointerId);
    };

    const handlePointerMove = (event: PointerEvent): void => {
      if (!gesture || gesture.pointerId !== event.pointerId) {
        return;
      }

      const deltaX = event.clientX - gesture.startX;
      const deltaY = event.clientY - gesture.startY;
      if (!gesture.isDragging) {
        if (Math.abs(deltaX) < DRAG_START_PX && Math.abs(deltaY) < DRAG_START_PX) {
          return;
        }
        if (Math.abs(deltaY) > Math.abs(deltaX)) {
          if (handle.hasPointerCapture?.(event.pointerId)) {
            handle.releasePointerCapture(event.pointerId);
          }
          gesture = null;
          return;
        }
        gesture.isDragging = true;
        drawer.style.transition = 'none';
        if (backdrop) {
          backdrop.style.transition = 'none';
        }
      }

      event.preventDefault();
      const distance = getClosingDistance(side, gesture.startX, event.clientX);
      const elapsed = event.timeStamp - gesture.lastTime;
      if (elapsed > 0) {
        gesture.velocity = Math.max(0, (distance - gesture.distance) / elapsed);
      }
      gesture.distance = distance;
      gesture.lastTime = event.timeStamp;
      drawer.style.transform = getDrawerTranslation(side, distance);
      if (backdrop) {
        backdrop.style.opacity = String(gesture.width > 0 ? Math.max(0, 1 - distance / gesture.width) : 1);
      }
    };

    const handlePointerEnd = (event: PointerEvent, cancelled: boolean): void => {
      if (!gesture || gesture.pointerId !== event.pointerId) {
        return;
      }

      const currentGesture = gesture;
      gesture = null;
      if (handle.hasPointerCapture?.(event.pointerId)) {
        handle.releasePointerCapture(event.pointerId);
      }
      if (!currentGesture.isDragging) {
        return;
      }

      event.preventDefault();
      const shouldClose = !cancelled && shouldCompleteDrawerClose(currentGesture.distance, currentGesture.width, currentGesture.velocity);
      if (shouldClose) {
        closeDrawers();
        return;
      }

      // Flush the dragged position before restoring the CSS transition for the snap-back.
      void drawer.offsetWidth;
      clearGestureStyles(drawer, backdrop);
    };

    const handlePointerUp = (event: PointerEvent): void => handlePointerEnd(event, false);
    const handlePointerCancel = (event: PointerEvent): void => handlePointerEnd(event, true);
    handle.addEventListener('pointerdown', handlePointerDown);
    handle.addEventListener('pointermove', handlePointerMove, { passive: false });
    handle.addEventListener('pointerup', handlePointerUp);
    handle.addEventListener('pointercancel', handlePointerCancel);

    return () => {
      if (gesture && handle.hasPointerCapture?.(gesture.pointerId)) {
        handle.releasePointerCapture(gesture.pointerId);
      }
      gesture = null;
      handle.removeEventListener('pointerdown', handlePointerDown);
      handle.removeEventListener('pointermove', handlePointerMove);
      handle.removeEventListener('pointerup', handlePointerUp);
      handle.removeEventListener('pointercancel', handlePointerCancel);
      clearGestureStyles(drawer, backdrop);
    };
  }, [closeDrawers, isDrawerOpen, openDrawer]);

  return (
    <button
      ref={backdropRef}
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      data-testid="mobile-drawer-backdrop"
      data-state={isDrawerOpen ? 'open' : 'closed'}
      onClick={closeDrawers}
      className={cn(
        'fixed inset-0 z-20 bg-surface-veil backdrop-blur-[2px] backdrop-saturate-75 transition-opacity duration-200 lg:hidden',
        isDrawerOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
      )}
    />
  );
};

export default MobileDrawerLayer;
