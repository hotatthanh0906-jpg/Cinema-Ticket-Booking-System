import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import HeroCarousel from '@/features/catalog/components/hero-carousel.jsx';
import { MovieCard, MovieCardSkeleton } from '@/features/catalog/components/movie-card.jsx';
import { useMovies } from '@/features/catalog/catalog-queries.js';
import '@/features/catalog/catalog.css';

const NOW_SHOWING_QUERY = Object.freeze({
  status: 'now_showing',
  page: 1,
  pageSize: 12,
  sort: 'releaseDate:desc',
});

const COMING_SOON_QUERY = Object.freeze({
  status: 'coming_soon',
  page: 1,
  pageSize: 12,
  sort: 'releaseDate:asc',
});

function MovieShelfSection({ id, title, viewAllTo, query, emptyMessage, showReleaseDate = false }) {
  const movies = query.data?.data ?? [];

  return (
    <section aria-labelledby={id} className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="catalog-section-bar" aria-hidden="true" />
          <h2 id={id} className="text-2xl font-extrabold tracking-tight sm:text-[1.7rem]">
            {title}
          </h2>
        </div>

        <Link
          to={viewAllTo}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-semibold text-muted-foreground transition-colors hover:text-[var(--catalog-gold)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span>Xem tất cả</span>
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>

      {query.isPending ? (
        <div
          className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 md:grid-cols-4 lg:grid-cols-6"
          aria-busy="true"
          aria-label={`Đang tải danh sách ${title.toLowerCase()}`}
        >
          {Array.from({ length: 6 }, (_, index) => (
            <MovieCardSkeleton key={index} />
          ))}
        </div>
      ) : query.isError ? (
        <div
          role="alert"
          className="flex flex-col items-start justify-between gap-3 rounded-xl border border-border bg-card p-5 sm:flex-row sm:items-center"
        >
          <p className="text-sm text-muted-foreground">
            {query.error?.message || `Không thể tải danh sách ${title.toLowerCase()}.`}
          </p>
          <Button type="button" variant="outline" onClick={() => query.refetch()}>
            Thử lại
          </Button>
        </div>
      ) : movies.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-6 text-center">
          <p className="text-sm text-muted-foreground">{emptyMessage}</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 md:grid-cols-4 lg:grid-cols-6">
          {movies.map((movie) => (
            <MovieCard key={movie.id} movie={movie} showReleaseDate={showReleaseDate} />
          ))}
        </div>
      )}
    </section>
  );
}

export function Component() {
  const nowShowingQuery = useMovies(NOW_SHOWING_QUERY);
  const comingSoonQuery = useMovies(COMING_SOON_QUERY);
  const nowShowingMovies = nowShowingQuery.data?.data ?? [];

  return (
    <div className="space-y-12">
      <h1 className="sr-only">Phim đang chiếu</h1>

      {nowShowingQuery.isPending ? (
        <div
          role="status"
          aria-label="Đang tải phim nổi bật"
          className="h-[395px] w-full animate-pulse rounded-2xl bg-muted"
        >
          <p className="sr-only text-muted-foreground">Đang tải danh sách phim…</p>
        </div>
      ) : nowShowingMovies.length > 0 ? (
        <HeroCarousel movies={nowShowingMovies} />
      ) : null}

      <MovieShelfSection
        id="now-showing-heading"
        title="Đang chiếu"
        viewAllTo="/movies?status=now_showing"
        query={nowShowingQuery}
        emptyMessage="Hiện chưa có phim đang chiếu."
      />

      <MovieShelfSection
        id="coming-soon-heading"
        title="Sắp chiếu"
        viewAllTo="/movies?status=coming_soon"
        query={comingSoonQuery}
        emptyMessage="Hiện chưa có phim sắp chiếu."
        showReleaseDate
      />
    </div>
  );
}
