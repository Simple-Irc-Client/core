import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Avatar from '../Avatar';

describe('Avatar', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Basic rendering', () => {
    it('should display fallback letter when no src is provided', () => {
      render(<Avatar alt="TestUser" fallback="T" />);

      expect(screen.getByText('T')).toBeInTheDocument();
    });

    it('shows the fallback until the image has loaded', () => {
      render(<Avatar src="https://example.com/a.png" alt="TestUser" fallback="T" />);

      expect(screen.getByText('T')).toBeInTheDocument();
      expect(screen.getByAltText('TestUser')).not.toBeVisible();
    });

    it('shows the image once it has loaded', () => {
      render(<Avatar src="https://example.com/a.png" alt="TestUser" fallback="T" />);

      fireEvent.load(screen.getByAltText('TestUser'));

      expect(screen.getByRole('img')).toHaveAttribute('src', 'https://example.com/a.png');
      expect(screen.queryByText('T')).not.toBeInTheDocument();
    });

    it('falls back again until a changed src has loaded', () => {
      const { rerender } = render(<Avatar src="https://example.com/a.png" alt="TestUser" fallback="T" />);
      fireEvent.load(screen.getByAltText('TestUser'));

      rerender(<Avatar src="https://example.com/b.png" alt="TestUser" fallback="T" />);

      expect(screen.getByText('T')).toBeInTheDocument();
      expect(screen.getByAltText('TestUser')).not.toBeVisible();
    });

    it('shows an image the browser already has at once', () => {
      vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
      vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(40);

      render(<Avatar src="https://example.com/cached.png" alt="TestUser" fallback="T" />);

      expect(screen.getByAltText('TestUser')).toBeVisible();
      expect(screen.queryByText('T')).not.toBeInTheDocument();
    });

    it('ignores a late load of the previous src', () => {
      const { rerender } = render(<Avatar src="https://example.com/a.png" alt="TestUser" fallback="T" />);
      const previousImage = screen.getByAltText('TestUser');

      rerender(<Avatar src="https://example.com/b.png" alt="TestUser" fallback="T" />);
      fireEvent.load(previousImage);

      expect(screen.getByText('T')).toBeInTheDocument();
    });

    it('renders a node as the fallback', () => {
      render(<Avatar alt="TestUser" fallback={<svg data-testid="gear" />} />);

      expect(screen.getByTestId('gear')).toBeInTheDocument();
    });

    it('should apply custom className', () => {
      const { container } = render(
        <Avatar alt="TestUser" fallback="T" className="h-10 w-10" />
      );

      const avatarDiv = container.firstChild;
      expect(avatarDiv).toHaveClass('h-10', 'w-10');
    });
  });

  describe('Error handling', () => {
    it('keeps the fallback when the image fails to load', () => {
      render(<Avatar src="https://example.com/missing.png" alt="TestUser" fallback="T" />);

      fireEvent.error(screen.getByAltText('TestUser'));

      expect(screen.getByText('T')).toBeInTheDocument();
      expect(screen.getByAltText('TestUser')).not.toBeVisible();
    });
  });

  describe('Context menu', () => {
    it('should call onContextMenu when right-clicked', () => {
      const mockContextMenu = vi.fn();
      const { container } = render(
        <Avatar
          alt="TestUser"
          fallback="T"
          onContextMenu={mockContextMenu}
        />
      );

      const avatarDiv = container.firstChild as HTMLElement;
      fireEvent.contextMenu(avatarDiv);

      expect(mockContextMenu).toHaveBeenCalledTimes(1);
    });

    it('should call onContextMenu when right-clicked on image', () => {
      const mockContextMenu = vi.fn();
      const { container } = render(
        <Avatar
          src="https://example.com/avatar.png"
          alt="TestUser"
          fallback="T"
          onContextMenu={mockContextMenu}
        />
      );

      const avatarDiv = container.firstChild as HTMLElement;
      fireEvent.contextMenu(avatarDiv);

      expect(mockContextMenu).toHaveBeenCalledTimes(1);
    });
  });

  describe('Unhappy paths', () => {
    it('should show fallback when src is empty string', () => {
      render(<Avatar src="" alt="TestUser" fallback="T" />);

      expect(screen.getByText('T')).toBeInTheDocument();
      expect(screen.queryByAltText('TestUser')).not.toBeInTheDocument();
    });

    it('should render without crashing when the fallback is empty', () => {
      render(<Avatar alt="TestUser" fallback="" />);

      const fallback = document.querySelector('span');
      expect(fallback).toBeInTheDocument();
      expect(fallback).toHaveTextContent('');
    });

    it('should show fallback when src has javascript: scheme', () => {
      render(<Avatar src="javascript:alert(1)" alt="TestUser" fallback="T" />);

      expect(screen.getByText('T')).toBeInTheDocument();
      expect(screen.queryByAltText('TestUser')).not.toBeInTheDocument();
    });

    it('should show fallback when src has data: scheme', () => {
      render(<Avatar src="data:text/html,<h1>hi</h1>" alt="TestUser" fallback="T" />);

      expect(screen.getByText('T')).toBeInTheDocument();
      expect(screen.queryByAltText('TestUser')).not.toBeInTheDocument();
    });

    it('should show fallback for http src (mixed content — blocked by CSP in the desktop webview)', () => {
      // The desktop webview is a secure context and CSP allows only https images,
      // so an http avatar would never load. Reject it up front and show fallback.
      render(<Avatar src="http://example.com/avatar.png" alt="TestUser" fallback="T" />);

      expect(screen.getByText('T')).toBeInTheDocument();
      expect(screen.queryByAltText('TestUser')).not.toBeInTheDocument();
    });

    it('should show fallback for https src on a private/internal host', () => {
      render(<Avatar src="https://192.168.1.10/avatar.png" alt="TestUser" fallback="T" />);

      expect(screen.getByText('T')).toBeInTheDocument();
      expect(screen.queryByAltText('TestUser')).not.toBeInTheDocument();
    });

    it('shows a changed src once it has loaded after a broken one', () => {
      const { rerender } = render(<Avatar src="https://example.com/broken.png" alt="TestUser" fallback="T" />);
      fireEvent.error(screen.getByAltText('TestUser'));

      rerender(<Avatar src="https://example.com/valid.png" alt="TestUser" fallback="T" />);
      fireEvent.load(screen.getByAltText('TestUser'));

      expect(screen.getByRole('img')).toHaveAttribute('src', 'https://example.com/valid.png');
    });
  });

  describe('Styling', () => {
    it('should have rounded-full class for circular avatar', () => {
      const { container } = render(
        <Avatar alt="TestUser" fallback="T" />
      );

      const avatarDiv = container.firstChild;
      expect(avatarDiv).toHaveClass('rounded-full');
    });

    it('should have overflow-hidden to clip image', () => {
      const { container } = render(
        <Avatar alt="TestUser" fallback="T" />
      );

      const avatarDiv = container.firstChild;
      expect(avatarDiv).toHaveClass('overflow-hidden');
    });

    it('keeps the light fallback muted and increases its contrast in dark mode', () => {
      render(<Avatar alt="TestUser" fallback="T" />);

      const fallback = screen.getByText('T');
      expect(fallback).toHaveClass(
        'flex',
        'items-center',
        'justify-center',
        'bg-muted',
        'dark:bg-muted-foreground/55',
        'dark:text-foreground',
      );
    });
  });
});
