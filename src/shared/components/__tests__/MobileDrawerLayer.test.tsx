import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import MobileDrawerLayer from '../MobileDrawerLayer';
import { DrawersProvider } from '@/providers/DrawersProvider';
import { useChannelsDrawer } from '@/providers/DrawersContext';

let isMobile = true;

const DrawerToggle = () => {
  const { isChannelsDrawerOpen, toggleChannelsDrawer } = useChannelsDrawer();
  return <button data-testid="drawer-toggle" data-drawer-trigger="channels" className={isChannelsDrawerOpen ? 'hidden' : undefined} onClick={toggleChannelsDrawer}>Toggle</button>;
};

const renderLayer = () => render(
  <DrawersProvider>
    <DrawerToggle />
    <MobileDrawerLayer />
    <nav data-mobile-drawer="channels" aria-label="Channels">
      <div data-drawer-gesture-handle>
        <button data-testid="drawer-first">First</button>
      </div>
      <button data-testid="drawer-last">Last</button>
    </nav>
  </DrawersProvider>,
);

const openDrawer = (): void => {
  const toggle = screen.getByTestId('drawer-toggle');
  toggle.focus();
  fireEvent.click(toggle);
};

const getDrawer = (): HTMLElement => {
  const drawer = document.querySelector<HTMLElement>('[data-mobile-drawer="channels"]');
  if (!drawer) {
    throw new Error('Drawer not rendered');
  }
  return drawer;
};

const getGestureHandle = (): HTMLElement => {
  const handle = getDrawer().querySelector<HTMLElement>('[data-drawer-gesture-handle]');
  if (!handle) {
    throw new Error('Gesture handle not rendered');
  }
  return handle;
};

describe('MobileDrawerLayer', () => {
  beforeAll(() => {
    HTMLElement.prototype.setPointerCapture = vi.fn();
    HTMLElement.prototype.hasPointerCapture = vi.fn(() => true);
    HTMLElement.prototype.releasePointerCapture = vi.fn();
  });

  beforeEach(() => {
    isMobile = true;
    Object.defineProperty(globalThis, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: isMobile,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
  });

  it('keeps the backdrop inactive while the drawer is closed', () => {
    renderLayer();

    expect(screen.getByTestId('mobile-drawer-backdrop')).toHaveAttribute('data-state', 'closed');
    expect(getDrawer()).not.toHaveAttribute('role', 'dialog');
  });

  it('makes an open drawer modal and focuses its first control', () => {
    renderLayer();
    openDrawer();

    expect(getDrawer()).toHaveAttribute('role', 'dialog');
    expect(getDrawer()).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByTestId('drawer-first')).toHaveFocus();
    expect(screen.getByTestId('mobile-drawer-backdrop')).toHaveAttribute('data-state', 'open');
  });

  it('wraps Tab in both directions', () => {
    renderLayer();
    openDrawer();
    const first = screen.getByTestId('drawer-first');
    const last = screen.getByTestId('drawer-last');

    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(first).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
  });

  it('closes on Escape and restores trigger focus', () => {
    renderLayer();
    const toggle = screen.getByTestId('drawer-toggle');
    openDrawer();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(getDrawer()).not.toHaveAttribute('role', 'dialog');
    expect(toggle).toHaveFocus();
  });

  it('closes when the backdrop is pressed', () => {
    renderLayer();
    openDrawer();

    fireEvent.click(screen.getByTestId('mobile-drawer-backdrop'));

    expect(screen.getByTestId('mobile-drawer-backdrop')).toHaveAttribute('data-state', 'closed');
  });

  it('does not make desktop sidebars modal', () => {
    isMobile = false;
    renderLayer();
    openDrawer();

    expect(getDrawer()).not.toHaveAttribute('role', 'dialog');
    expect(screen.getByTestId('mobile-drawer-backdrop')).toHaveAttribute('data-state', 'closed');
  });

  it('moves the drawer with a horizontal touch and snaps back on cancel', () => {
    renderLayer();
    openDrawer();
    const drawer = getDrawer();
    const handle = getGestureHandle();
    vi.spyOn(drawer, 'getBoundingClientRect').mockReturnValue({ width: 300 } as DOMRect);

    fireEvent.pointerDown(handle, { pointerId: 1, pointerType: 'touch', button: 0, clientX: 300, clientY: 10 });
    fireEvent.pointerMove(handle, { pointerId: 1, pointerType: 'touch', clientX: 260, clientY: 10, timeStamp: 16 });
    expect(drawer.style.transform).toBe('translateX(-40px)');

    fireEvent.pointerCancel(handle, { pointerId: 1, pointerType: 'touch', clientX: 260, clientY: 10 });
    expect(drawer.style.transform).toBe('');
    expect(drawer).toHaveAttribute('role', 'dialog');
  });

  it('closes after a drag past one quarter of the drawer width', () => {
    renderLayer();
    openDrawer();
    const drawer = getDrawer();
    const handle = getGestureHandle();
    vi.spyOn(drawer, 'getBoundingClientRect').mockReturnValue({ width: 300 } as DOMRect);

    fireEvent.pointerDown(handle, { pointerId: 1, pointerType: 'touch', button: 0, clientX: 300, clientY: 10 });
    fireEvent.pointerMove(handle, { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 10, timeStamp: 1000 });
    fireEvent.pointerUp(handle, { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 10, timeStamp: 1000 });

    expect(drawer).not.toHaveAttribute('role', 'dialog');
  });

  it('leaves vertical scrolling alone', () => {
    renderLayer();
    openDrawer();
    const drawer = getDrawer();
    const handle = getGestureHandle();

    fireEvent.pointerDown(handle, { pointerId: 1, pointerType: 'touch', button: 0, clientX: 300, clientY: 10 });
    fireEvent.pointerMove(handle, { pointerId: 1, pointerType: 'touch', clientX: 298, clientY: 40 });

    expect(drawer.style.transform).toBe('');
    expect(handle.releasePointerCapture).toHaveBeenCalledWith(1);
  });
});
