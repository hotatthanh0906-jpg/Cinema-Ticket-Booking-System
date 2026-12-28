import { useState } from 'react';
import { Film } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  getPosterSpritePosition,
  getSeedPosterIndex,
  isPlaceholderPosterUrl,
  isSafePosterUrl,
} from '@/features/catalog/catalog-utils.js';
import '@/features/catalog/catalog.css';

const SIZE_CLASSES = {
  sm: 'w-11 rounded-lg',
  md: 'w-16 rounded-xl',
};

export function MoviePosterThumb({
  title = '',
  posterUrl = null,
  size = 'sm',
  className = '',
  decorative = false,
}) {
  const [failedUrl, setFailedUrl] = useState(null);

  const normalizedUrl = typeof posterUrl === 'string' ? posterUrl.trim() : '';
  const useRealImage =
    isSafePosterUrl(normalizedUrl) &&
    !isPlaceholderPosterUrl(normalizedUrl) &&
    failedUrl !== normalizedUrl;

  const spriteIndex = useRealImage ? -1 : getSeedPosterIndex(title);
  const label = title ? `Áp phích phim ${title}` : 'Áp phích phim';

  return (
    <div
      className={cn(
        'catalog-poster-frame shrink-0 border border-border/80 bg-muted shadow-2xs',
        SIZE_CLASSES[size] ?? SIZE_CLASSES.sm,
        className,
      )}
    >
      {useRealImage ? (
        <img
          src={normalizedUrl}
          alt={decorative ? '' : label}
          aria-hidden={decorative ? 'true' : undefined}
          loading="lazy"
          onError={() => setFailedUrl(normalizedUrl)}
          data-poster-source="image"
          className="h-full w-full object-cover"
        />
      ) : spriteIndex >= 0 ? (
        <div
          role={decorative ? undefined : 'img'}
          aria-label={decorative ? undefined : label}
          aria-hidden={decorative ? 'true' : undefined}
          data-poster-source="sprite"
          data-sprite-index={spriteIndex}
          className="catalog-poster-sprite"
          style={{ backgroundPosition: getPosterSpritePosition(spriteIndex).backgroundPosition }}
        />
      ) : (
        <div
          role={decorative ? undefined : 'img'}
          aria-label={decorative ? undefined : label}
          aria-hidden={decorative ? 'true' : undefined}
          data-poster-source="fallback"
          className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-muted to-secondary/90 text-muted-foreground dark:from-[#171a21] dark:to-[#0f1116]"
        >
          <Film
            className={cn(
              'text-[#b8860b]/80 dark:text-[#f5c518]/80',
              size === 'md' ? 'size-5' : 'size-4',
            )}
            aria-hidden="true"
          />
        </div>
      )}
    </div>
  );
}
