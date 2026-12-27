import { useState } from 'react';
import { Link } from 'react-router';
import { ChevronLeft, ChevronRight, Ticket } from 'lucide-react';
import MoviePoster from '@/features/catalog/components/movie-poster.jsx';
import { AgeRatingBadge } from '@/features/catalog/components/movie-card.jsx';
import { isMarsFeaturedMovie, pickHeroMovies } from '@/features/catalog/catalog-utils.js';
import '@/features/catalog/catalog.css';

export default function HeroCarousel({ movies = [] }) {
  const slides = pickHeroMovies(movies, 5);
  const [activeIndex, setActiveIndex] = useState(0);

  if (slides.length === 0) {
    return null;
  }

  const safeIndex = activeIndex >= slides.length ? 0 : activeIndex;
  const activeMovie = slides[safeIndex];
  const isMarsSlide = isMarsFeaturedMovie(activeMovie);
  const genreNames = (activeMovie.genres ?? []).map((genre) => genre.name).join(', ');
  const description =
    activeMovie.synopsis ||
    `Trải nghiệm điện ảnh sắc nét cùng ${activeMovie.title} tại hệ thống rạp Lumia.`;

  function handlePrev() {
    setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length);
  }

  function handleNext() {
    setActiveIndex((prev) => (prev + 1) % slides.length);
  }

  return (
    <section
      aria-label="Phim nổi bật"
      aria-roledescription="carousel"
      className="catalog-hero border border-border/50 shadow-xl"
    >
      {isMarsSlide ? (
        <>
          <div className="catalog-hero-mars-bg" aria-hidden="true" data-hero-backdrop="mars" />
          <div className="catalog-hero-mars-scrim" aria-hidden="true" />
        </>
      ) : (
        <>
          <div className="catalog-hero-slide-bg" aria-hidden="true" data-hero-backdrop="poster" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 hidden w-2/5 items-center justify-end pr-8 sm:flex md:pr-14 lg:pr-20"
          >
            <div className="w-40 overflow-hidden rounded-xl border border-white/15 shadow-2xl md:w-48 lg:w-52">
              <MoviePoster
                title={activeMovie.title}
                posterUrl={activeMovie.posterUrl}
                loading="eager"
                decorative
              />
            </div>
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0b0b0b] via-[#0b0b0b]/85 to-transparent sm:w-4/5"
          />
        </>
      )}

      <div
        className={`relative z-10 flex flex-col justify-between gap-6 px-5 pb-6 sm:min-h-[390px] sm:px-8 sm:pt-8 sm:pb-8 md:min-h-[clamp(395px,34vw,424px)] md:px-10 md:pt-10 md:pb-10 ${
          isMarsSlide ? 'pt-[132px]' : 'pt-5'
        }`}
      >
        <div className="max-w-xl space-y-3.5 sm:pt-2">
          {!isMarsSlide ? (
            <div className="mb-3 flex items-center sm:hidden" aria-hidden="true">
              <div className="w-24 overflow-hidden rounded-xl border border-white/15 shadow-lg">
                <MoviePoster
                  title={activeMovie.title}
                  posterUrl={activeMovie.posterUrl}
                  loading="eager"
                  decorative
                />
              </div>
            </div>
          ) : null}

          <div className="flex items-center gap-2.5 text-xs font-semibold tracking-[0.2em] text-[#f5c518] uppercase">
            <span className="inline-block h-0.5 w-7 rounded-full bg-[#f5c518]" aria-hidden="true" />
            <span>Phim nổi bật</span>
          </div>

          <h2 className="break-words font-heading text-3xl leading-[1.1] font-extrabold tracking-tight text-white sm:text-4xl lg:text-[2.75rem]">
            {activeMovie.title}
          </h2>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-sm text-zinc-200">
            <AgeRatingBadge rating={activeMovie.ageRating} />
            {genreNames ? <span>{genreNames}</span> : null}
            {activeMovie.durationMinutes ? (
              <span className="inline-flex items-center gap-2 whitespace-nowrap">
                <span aria-hidden="true" className="text-zinc-500">
                  •
                </span>
                <span>{activeMovie.durationMinutes} phút</span>
              </span>
            ) : null}
          </div>

          <p className="catalog-hero-desc line-clamp-2 max-w-lg text-sm leading-relaxed sm:text-[0.95rem]">
            {description}
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1.5">
            <Link
              to={`/movies/${activeMovie.id}#showtimes`}
              className="catalog-hero-cta inline-flex min-h-11 items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-bold shadow-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5c518]"
            >
              <Ticket className="size-4 shrink-0" aria-hidden="true" />
              <span>Đặt vé ngay</span>
            </Link>

            <Link
              to={`/movies/${activeMovie.id}`}
              className="inline-flex min-h-11 items-center rounded-lg border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-semibold text-white backdrop-blur-xs transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5c518]"
            >
              Chi tiết
            </Link>
          </div>
        </div>

        {slides.length > 1 ? (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 sm:justify-end">
            <div
              className="inline-flex shrink-0 flex-nowrap items-center gap-1.5"
              role="group"
              aria-label="Chọn phim nổi bật"
            >
              {slides.map((slide, index) => {
                const isActive = index === safeIndex;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => setActiveIndex(index)}
                    aria-label={`Chọn phim nổi bật ${index + 1}: ${slide.title}`}
                    aria-current={isActive ? 'true' : undefined}
                    className={`h-1.5 shrink-0 rounded-full transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5c518] ${
                      isActive ? 'w-6 bg-[#f5c518]' : 'w-2 bg-white/35 hover:bg-white/60'
                    }`}
                  />
                );
              })}
            </div>

            <div className="inline-flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Phim nổi bật trước"
                className="inline-flex size-9 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-xs transition-colors hover:border-[#f5c518] hover:text-[#f5c518] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5c518]"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                aria-label="Phim nổi bật tiếp theo"
                className="inline-flex size-9 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-xs transition-colors hover:border-[#f5c518] hover:text-[#f5c518] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5c518]"
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
