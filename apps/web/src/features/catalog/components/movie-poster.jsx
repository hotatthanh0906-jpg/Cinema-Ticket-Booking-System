import { useState } from 'react';
import { Film } from 'lucide-react';
import { cn } from 'cn';
import {
  getPosterSpritePosition,
  getSeedPosterIndex,
  isPlaceholderPosterUrl,
  isSafePosterUrl,
} from '@/features/catalog/catalog-utils.js';
import '@/features/catalog/catalog.css';

export default function MoviePoster({
  title = '',
  posterUrl = null,
  className = '',
  imgClassName = '',
  loading = 'lazy',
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
    <div className={cn('catalog-poster-frame bg-muted', className)}>
      {useRealImage ? (
        <img
          src={normalizedUrl}
          alt={decorative ? '' : label}
          aria-hidden={decorative ? 'true' : undefined}
          loading={loading}
          onError={() => setFailedUrl(normalizedUrl)}
          data-poster-source="image"
          className={cn(
            'h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]',
            imgClassName,
          )}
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
          className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-muted to-secondary p-4 text-center text-muted-foreground"
        >
          <Film className="size-8 opacity-75" aria-hidden="true" />
          {title ? (
            <span className="line-clamp-3 font-heading text-xs font-bold text-foreground/85">
              {title}
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}
