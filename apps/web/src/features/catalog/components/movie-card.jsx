import { Link } from 'react-router';
import { cn } from 'cn';
import MoviePoster from '@/features/catalog/components/movie-poster.jsx';
import { AGE_RATING_DESCRIPTIONS, formatReleaseDate } from '@/features/catalog/catalog-utils.js';

const AGE_RATING_CLASSES = {
  P: 'bg-emerald-600/95 text-white',
  K: 'bg-sky-600/95 text-white',
  T13: 'bg-[#f5c518] text-[#111318]',
  T16: 'bg-orange-500 text-white',
  T18: 'bg-rose-600 text-white',
};

export function AgeRatingBadge({ rating, className = '' }) {
  if (!rating) return null;
  const tone = AGE_RATING_CLASSES[rating] ?? 'bg-secondary text-secondary-foreground';
  return (
    <span
      title={AGE_RATING_DESCRIPTIONS[rating] ?? rating}
      className={cn(
        'inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-bold tracking-wide shadow-sm',
        tone,
        className,
      )}
    >
      {rating}
    </span>
  );
}

export function MovieCard({ movie, showReleaseDate = false }) {
  const genreText = (movie.genres ?? [])
    .slice(0, 2)
    .map((genre) => genre.name)
    .join(', ');
  const releaseText = showReleaseDate ? formatReleaseDate(movie.releaseDate) : null;
  const metaParts = [
    movie.durationMinutes ? `${movie.durationMinutes} phút` : null,
    releaseText ? `KC ${releaseText}` : genreText || null,
  ].filter(Boolean);

  return (
    <article className="group flex flex-col">
      <Link
        to={`/movies/${movie.id}`}
        className="flex flex-1 flex-col rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      >
        <div className="relative overflow-hidden rounded-xl border border-border/70 bg-card shadow-sm transition-all duration-300 group-hover:border-[var(--catalog-gold)]/70 group-hover:shadow-md">
          <MoviePoster title={movie.title} posterUrl={movie.posterUrl} />
          <AgeRatingBadge rating={movie.ageRating} className="absolute top-2 left-2 z-10" />
        </div>

        <h3 className="mt-2.5 line-clamp-2 font-heading text-[0.95rem] leading-snug font-bold text-foreground transition-colors group-hover:text-[var(--catalog-gold)]">
          {movie.title}
        </h3>

        {metaParts.length > 0 ? (
          <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">{metaParts.join(' · ')}</p>
        ) : null}
      </Link>
    </article>
  );
}

export function MovieCardSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col">
      <div className="aspect-[2/3] w-full animate-pulse rounded-xl bg-muted" />
      <div className="mt-2.5 h-4 w-4/5 animate-pulse rounded bg-muted" />
      <div className="mt-1.5 h-3 w-3/5 animate-pulse rounded bg-muted" />
    </div>
  );
}
