import { useEffect, useRef } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { ArrowLeft, Calendar, Clock, Play, Share2, Ticket } from 'lucide-react';
import { Button } from '@/components/ui/button';
import MoviePoster from '@/features/catalog/components/movie-poster.jsx';
import { AgeRatingBadge } from '@/features/catalog/components/movie-card.jsx';
import ShowtimeSection from '@/features/catalog/components/showtime-section.jsx';
import { useMovieDetail } from '@/features/catalog/catalog-queries.js';
import { normalizeUuid } from '@/features/catalog/movie-filters.js';
import {
  AGE_RATING_DESCRIPTIONS,
  MOVIE_STATUS_LABELS,
  formatReleaseDate,
  isSafeExternalUrl,
} from '@/features/catalog/catalog-utils.js';
import '@/features/catalog/catalog.css';

export function Component() {
  const { movieId } = useParams();
  const location = useLocation();
  const validMovieId = normalizeUuid(movieId);

  const movieQuery = useMovieDetail(validMovieId);
  const movie = movieQuery.data;
  const scrolledKeyRef = useRef(null);

  useEffect(() => {
    if (!movie?.id || location.hash !== '#showtimes') return;
    const key = `${movie.id}:${location.hash}`;
    if (scrolledKeyRef.current === key) return;
    scrolledKeyRef.current = key;
    document.getElementById('showtimes')?.scrollIntoView?.({ behavior: 'smooth' });
  }, [movie?.id, location.hash]);

  if (!validMovieId) {
    return (
      <section className="mx-auto max-w-xl space-y-4 rounded-2xl border border-border bg-card p-8 text-center">
        <h1 className="text-2xl font-extrabold tracking-tight">Liên kết phim không hợp lệ</h1>
        <p className="text-sm text-muted-foreground">
          Mã định danh phim trong đường dẫn không đúng định dạng. Vui lòng chọn phim từ danh sách.
        </p>
        <Button asChild>
          <Link to="/movies">Về danh sách phim</Link>
        </Button>
      </section>
    );
  }

  if (movieQuery.isPending) {
    return (
      <div className="space-y-8" role="status" aria-label="Đang tải thông tin phim">
        <div className="h-5 w-36 animate-pulse rounded bg-muted" />
        <div className="grid gap-8 md:grid-cols-[260px_minmax(0,1fr)]">
          <div className="aspect-[2/3] w-full max-w-[260px] animate-pulse rounded-2xl bg-muted" />
          <div className="space-y-4">
            <div className="h-9 w-2/3 animate-pulse rounded bg-muted" />
            <div className="h-5 w-1/2 animate-pulse rounded bg-muted" />
            <div className="h-24 w-full animate-pulse rounded bg-muted" />
          </div>
        </div>
      </div>
    );
  }

  if (movieQuery.isError) {
    const isNotFound = movieQuery.error?.status === 404;

    if (isNotFound) {
      return (
        <section className="mx-auto max-w-xl space-y-4 rounded-2xl border border-border bg-card p-8 text-center">
          <p className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">
            Lỗi 404
          </p>
          <h1 className="text-2xl font-extrabold tracking-tight">Không tìm thấy phim</h1>
          <p className="text-sm text-muted-foreground">
            Phim này không tồn tại hoặc đã được gỡ khỏi hệ thống.
          </p>
          <Button asChild>
            <Link to="/movies">Về danh sách phim</Link>
          </Button>
        </section>
      );
    }

    return (
      <section
        role="alert"
        className="mx-auto max-w-xl space-y-4 rounded-2xl border border-destructive/40 bg-card p-8 text-center"
      >
        <h1 className="text-2xl font-extrabold tracking-tight">Không thể tải thông tin phim</h1>
        <p className="text-sm text-muted-foreground">
          {movieQuery.error?.message || 'Đã xảy ra lỗi khi tải dữ liệu. Vui lòng thử lại.'}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Button type="button" onClick={() => movieQuery.refetch()}>
            Thử lại
          </Button>
          <Button asChild variant="outline">
            <Link to="/movies">Về danh sách phim</Link>
          </Button>
        </div>
      </section>
    );
  }

  const releaseDateText = formatReleaseDate(movie.releaseDate);
  const safeTrailerUrl = isSafeExternalUrl(movie.trailerUrl) ? movie.trailerUrl.trim() : null;
  const sharePath = `/share/movies/${encodeURIComponent(movie.id)}`;
  const statusLabel = MOVIE_STATUS_LABELS[movie.status] ?? movie.status;

  return (
    <div className="space-y-10">
      <div>
        <Link
          to="/movies"
          className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>Danh sách phim</span>
        </Link>
      </div>

      <article className="grid gap-8 md:grid-cols-[260px_minmax(0,1fr)] lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="mx-auto w-full max-w-[260px] md:mx-0 md:max-w-none">
          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-lg">
            <MoviePoster title={movie.title} posterUrl={movie.posterUrl} loading="eager" />
          </div>
        </div>

        <div className="min-w-0 space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-full border border-border bg-secondary px-3 py-0.5 text-xs font-semibold text-secondary-foreground">
              {statusLabel}
            </span>
            <AgeRatingBadge rating={movie.ageRating} />
          </div>

          <div className="space-y-1.5">
            <h1 className="font-heading text-3xl leading-tight font-extrabold tracking-tight text-foreground sm:text-4xl">
              {movie.title}
            </h1>
            {movie.originalTitle && movie.originalTitle !== movie.title ? (
              <p className="text-base text-muted-foreground italic">{movie.originalTitle}</p>
            ) : null}
          </div>

          <dl className="flex flex-wrap gap-x-6 gap-y-2 border-y border-border py-3.5 text-sm">
            {movie.durationMinutes ? (
              <div className="flex items-center gap-1.5">
                <Clock className="size-4 text-[var(--catalog-gold)]" aria-hidden="true" />
                <dt className="text-muted-foreground">Thời lượng:</dt>
                <dd className="font-semibold text-foreground">{movie.durationMinutes} phút</dd>
              </div>
            ) : null}

            {releaseDateText ? (
              <div className="flex items-center gap-1.5">
                <Calendar className="size-4 text-[var(--catalog-gold)]" aria-hidden="true" />
                <dt className="text-muted-foreground">Khởi chiếu:</dt>
                <dd className="font-semibold text-foreground">{releaseDateText}</dd>
              </div>
            ) : null}

            {movie.ageRating ? (
              <div className="flex items-center gap-1.5">
                <dt className="text-muted-foreground">Phân loại:</dt>
                <dd className="font-semibold text-foreground">
                  {movie.ageRating}
                  {AGE_RATING_DESCRIPTIONS[movie.ageRating]
                    ? ` (${AGE_RATING_DESCRIPTIONS[movie.ageRating]})`
                    : ''}
                </dd>
              </div>
            ) : null}
          </dl>

          {Array.isArray(movie.genres) && movie.genres.length > 0 ? (
            <ul aria-label="Thể loại phim" className="flex flex-wrap gap-2">
              {movie.genres.map((genre) => (
                <li key={genre.id}>
                  <Link
                    to={`/movies?genreId=${encodeURIComponent(genre.id)}`}
                    className="inline-flex items-center rounded-full border border-border bg-muted/60 px-3 py-1 text-xs font-medium text-foreground transition-colors hover:border-[var(--catalog-gold)] hover:text-[var(--catalog-gold)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {genre.name}
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}

          <section aria-labelledby="movie-synopsis-heading" className="space-y-2">
            <h2
              id="movie-synopsis-heading"
              className="text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase"
            >
              Nội dung phim
            </h2>
            <p className="max-w-3xl text-sm leading-relaxed whitespace-pre-line text-muted-foreground sm:text-[0.95rem]">
              {movie.synopsis || 'Nội dung phim đang được cập nhật.'}
            </p>
          </section>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {movie.status === 'now_showing' ? (
              <a
                href="#showtimes"
                className="catalog-hero-cta inline-flex min-h-10 items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <Ticket className="size-4" aria-hidden="true" />
                <span>Chọn suất chiếu</span>
              </a>
            ) : null}

            {safeTrailerUrl ? (
              <Button asChild variant="outline" size="lg">
                <a href={safeTrailerUrl} target="_blank" rel="noopener noreferrer">
                  <Play className="size-4" aria-hidden="true" />
                  Xem trailer
                </a>
              </Button>
            ) : null}

            <Button asChild variant="outline" size="lg">
              <a href={sharePath} target="_blank" rel="noopener noreferrer">
                <Share2 className="size-4" aria-hidden="true" />
                Chia sẻ
              </a>
            </Button>
          </div>
        </div>
      </article>

      <ShowtimeSection key={movie.id} movie={movie} />
    </div>
  );
}
