import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { isSafeImageUrl } from '@shared/lib/utils';

interface AvatarProps {
  src?: string;
  alt: string;
  fallback: ReactNode;
  className?: string;
  onContextMenu?: (event: React.MouseEvent<HTMLElement>) => void;
}

const isAlreadyLoaded = (image: HTMLImageElement | null): boolean => image !== null && image.complete && image.naturalWidth > 0;

// The image stays hidden until it has loaded, so a slow or broken URL shows the fallback instead
const Avatar = ({ src, alt, fallback, className = '', onContextMenu }: AvatarProps) => {
  const [loadedSrc, setLoadedSrc] = useState<string | undefined>(undefined);
  const imageRef = useRef<HTMLImageElement>(null);

  const safeSrc = src && isSafeImageUrl(src) ? src : undefined;
  const isLoaded = safeSrc !== undefined && loadedSrc === safeSrc;

  // A cached image fires its load event only after the first paint; showing it before that avoids flashing the fallback
  useLayoutEffect(() => {
    if (safeSrc !== undefined && isAlreadyLoaded(imageRef.current)) {
      setLoadedSrc(safeSrc);
    }
  }, [safeSrc]);

  return (
    <div className={`relative flex shrink-0 overflow-hidden rounded-full ${className}`} onContextMenu={onContextMenu}>
      {!isLoaded && (
        <span className="flex h-full w-full items-center justify-center rounded-full bg-muted dark:bg-muted-foreground/55 dark:text-foreground">
          {fallback}
        </span>
      )}
      {safeSrc !== undefined && (
        <img
          // One element per URL, so a late load of the previous URL cannot mark this one loaded
          key={safeSrc}
          ref={imageRef}
          className="aspect-square h-full w-full"
          alt={alt}
          src={safeSrc}
          hidden={!isLoaded}
          onLoad={() => setLoadedSrc(safeSrc)}
        />
      )}
    </div>
  );
};

export default Avatar;
