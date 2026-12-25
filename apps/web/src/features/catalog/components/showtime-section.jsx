import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { AlertTriangle, Calendar, Clock, MapPin, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatTime } from '@/lib/format.js';
import { useCinemas, useShowtimes } from '@/features/catalog/catalog-queries.js';
import { SHOWTIME_FORMATS, validateShowtimeFilters } from '@/features/catalog/showtime-filters.js';
import {
  LANGUAGE_MODE_LABELS,
  filterBookableShowtimes,
  getVietnamDateRange,
  getVietnamTodayDate,
  parseDetailShowtimeSearchParams,
  partitionShowtimesByCinema,
  updateDetailShowtimeSearchParams,
} from '@/features/catalog/catalog-utils.js';
import { useCatalogClockSync } from '@/features/catalog/use-catalog-clock.js';
import '@/features/catalog/catalog.css';

export default function ShowtimeSection({ movie }) {
  const location = useLocation();
  const navigate = useNavigate();
  const isBookableStatus = movie.status === 'now_showing';

  const [nowMs, setNowMs] = useState(() => Date.now());
  const todayIso = getVietnamTodayDate(nowMs);
  const dateOptions = useMemo(
    () => getVietnamDateRange(7, `${todayIso}T12:00:00+07:00`),
    [todayIso],
  );
  const validDates = useMemo(() => dateOptions.map((item) => item.date), [dateOptions]);

  const urlFilters = useMemo(
    () => parseDetailShowtimeSearchParams(location.search, validDates),
    [location.search, validDates],
  );

  const [timeFromInput, setTimeFromInput] = useState(urlFilters.timeFrom);
  const [timeToInput, setTimeToInput] = useState(urlFilters.timeTo);
  const lastUrlTimeRef = useRef({
    timeFrom: urlFilters.timeFrom,
    timeTo: urlFilters.timeTo,
  });

  // Sync local time draft inputs whenever URL time params change externally (e.g. Back/Reset).
  useEffect(() => {
    if (
      urlFilters.timeFrom !== lastUrlTimeRef.current.timeFrom ||
      urlFilters.timeTo !== lastUrlTimeRef.current.timeTo
    ) {
      lastUrlTimeRef.current = {
        timeFrom: urlFilters.timeFrom,
        timeTo: urlFilters.timeTo,
      };
      setTimeFromInput(urlFilters.timeFrom);
      setTimeToInput(urlFilters.timeTo);
    }
  }, [urlFilters.timeFrom, urlFilters.timeTo]);

  const replaceUrlParams = useCallback(
    (patch) => {
      const currentParams = new URLSearchParams(location.search);
      const nextParams = updateDetailShowtimeSearchParams(currentParams, patch, validDates);
      if (nextParams.toString() === currentParams.toString()) return;
      const nextSearch = nextParams.toString();
      navigate(
        {
          pathname: location.pathname,
          search: nextSearch ? `?${nextSearch}` : '',
          hash: location.hash,
        },
        { replace: true, preventScrollReset: true },
      );
    },
    [location.pathname, location.search, location.hash, navigate, validDates],
  );

  // If VN midnight rolls over and URL holds an expired date outside today..+7, revert URL date.
  useEffect(() => {
    if (!isBookableStatus) return;
    const rawDate = new URLSearchParams(location.search).get('date');
    if (rawDate && !validDates.includes(rawDate)) {
      replaceUrlParams({ date: '' });
    }
  }, [isBookableStatus, location.search, validDates, replaceUrlParams]);

  const selectedDate = urlFilters.date;
  const cinemaId = urlFilters.cinemaId;
  const format = urlFilters.format;

  const cinemasQuery = useCinemas({ enabled: isBookableStatus });

  const validation = useMemo(
    () =>
      validateShowtimeFilters({
        movieId: movie.id,
        cinemaId: cinemaId || null,
        date: selectedDate,
        format: format || null,
        timeFrom: timeFromInput || null,
        timeTo: timeToInput || null,
      }),
    [movie.id, cinemaId, selectedDate, format, timeFromInput, timeToInput],
  );

  const queryFilters = useMemo(
    () => ({
      movieId: movie.id,
      date: selectedDate,
      ...(cinemaId ? { cinemaId } : {}),
      ...(format ? { format } : {}),
      ...(timeFromInput.trim() ? { timeFrom: timeFromInput.trim() } : {}),
      ...(timeToInput.trim() ? { timeTo: timeToInput.trim() } : {}),
      sort: 'startsAt:asc',
    }),
    [movie.id, selectedDate, cinemaId, format, timeFromInput, timeToInput],
  );

  const showtimesEnabled = isBookableStatus && validation.valid;
  const showtimesQuery = useShowtimes(queryFilters, {
    enabled: showtimesEnabled,
  });

  const bookableShowtimes = useMemo(
    () => filterBookableShowtimes(showtimesQuery.data?.data ?? [], nowMs),
    [showtimesQuery.data, nowMs],
  );

  const upcomingTimestamps = useMemo(
    () => bookableShowtimes.map((show) => Date.parse(show.startsAt)),
    [bookableShowtimes],
  );

  const handleClockResume = useCallback(() => {
    if (showtimesEnabled) {
      showtimesQuery.refetch();
    }
  }, [showtimesEnabled, showtimesQuery]);

  useCatalogClockSync({
    nowMs,
    onTick: setNowMs,
    upcomingTimestamps,
    onResume: handleClockResume,
  });

  const { groups: groupedCinemas, unidentifiedCount } = useMemo(
    () => partitionShowtimesByCinema(bookableShowtimes, cinemasQuery.data ?? []),
    [bookableShowtimes, cinemasQuery.data],
  );

  const hasExtraFilters = Boolean(cinemaId || format || timeFromInput.trim() || timeToInput.trim());
  const timeFromError = validation.errors.find((err) => err.field === 'timeFrom');
  const timeToError = validation.errors.find((err) => err.field === 'timeTo');

  function handleTimeChange(nextFrom, nextTo) {
    setTimeFromInput(nextFrom);
    setTimeToInput(nextTo);

    const nextValidation = validateShowtimeFilters({
      timeFrom: nextFrom || null,
      timeTo: nextTo || null,
    });
    if (nextValidation.valid) {
      const normalizedFrom = nextValidation.filters.timeFrom ?? '';
      const normalizedTo = nextValidation.filters.timeTo ?? '';
      lastUrlTimeRef.current = { timeFrom: normalizedFrom, timeTo: normalizedTo };
      replaceUrlParams({ timeFrom: normalizedFrom, timeTo: normalizedTo });
    }
  }

  function clearFilters() {
    lastUrlTimeRef.current = { timeFrom: '', timeTo: '' };
    setTimeFromInput('');
    setTimeToInput('');
    replaceUrlParams({
      cinemaId: '',
      format: '',
      timeFrom: '',
      timeTo: '',
    });
  }

  function handleRetryAll() {
    if (cinemasQuery.isError || unidentifiedCount > 0) {
      cinemasQuery.refetch();
    }
    if (showtimesEnabled) {
      showtimesQuery.refetch();
    }
  }

  return (
    <section
      id="showtimes"
      aria-labelledby="showtimes-heading"
      className="scroll-mt-8 space-y-6 border-t border-border pt-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="catalog-section-bar" aria-hidden="true" />
          <h2 id="showtimes-heading" className="text-2xl font-bold tracking-tight">
            Lịch chiếu
          </h2>
        </div>

        {isBookableStatus && hasExtraFilters ? (
          <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
            <RotateCcw className="size-3.5" aria-hidden="true" />
            Xóa bộ lọc
          </Button>
        ) : null}
      </div>

      {movie.status === 'coming_soon' ? (
        <div className="rounded-xl border border-border bg-card p-6 text-center">
          <Calendar className="mx-auto size-7 text-[var(--catalog-gold)]" aria-hidden="true" />
          <h3 className="mt-3 text-base font-bold">Phim sắp khởi chiếu</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Suất chiếu sẽ sớm được mở bán. Vui lòng quay lại gần ngày khởi chiếu.
          </p>
        </div>
      ) : movie.status === 'ended' ? (
        <div className="rounded-xl border border-border bg-card p-6 text-center">
          <Calendar className="mx-auto size-7 text-muted-foreground" aria-hidden="true" />
          <h3 className="mt-3 text-base font-bold">Phim đã ngừng chiếu</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Hiện không còn suất chiếu mở bán cho phim này.
          </p>
        </div>
      ) : (
        <>
          <div
            role="group"
            aria-label="Chọn ngày chiếu"
            className="catalog-date-strip flex gap-2 overflow-x-auto pb-1"
          >
            {dateOptions.map((item) => {
              const isSelected = item.date === selectedDate;
              return (
                <button
                  key={item.date}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => replaceUrlParams({ date: item.date })}
                  className={`flex min-w-[5.25rem] shrink-0 flex-col items-center rounded-xl border px-3 py-2.5 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                    isSelected
                      ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                      : 'border-border bg-card text-foreground hover:border-[var(--catalog-gold)]/60 hover:bg-muted/70'
                  }`}
                >
                  <span
                    className={`text-xs font-medium ${
                      isSelected ? 'text-primary-foreground/90' : 'text-muted-foreground'
                    }`}
                  >
                    {item.label}
                  </span>
                  <span className="mt-0.5 text-sm font-bold">{item.shortDate}</span>
                </button>
              );
            })}
          </div>

          <div className="grid gap-4 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="showtime-cinema-filter"
                className="mb-1.5 block text-xs font-medium text-muted-foreground"
              >
                Cụm rạp
              </label>
              <select
                id="showtime-cinema-filter"
                value={cinemaId}
                disabled={cinemasQuery.isPending || cinemasQuery.isError}
                onChange={(event) => replaceUrlParams({ cinemaId: event.target.value })}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-60"
              >
                <option value="">Tất cả cụm rạp</option>
                {(cinemasQuery.data ?? []).map((cinema) => (
                  <option key={cinema.id} value={cinema.id}>
                    {cinema.name}
                    {cinema.city ? ` (${cinema.city})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Định dạng
              </span>
              <div
                role="group"
                aria-label="Lọc định dạng chiếu"
                className="flex flex-wrap items-center gap-1.5"
              >
                {['', ...SHOWTIME_FORMATS].map((item) => {
                  const isActive = format === item;
                  return (
                    <button
                      key={item || 'all'}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => replaceUrlParams({ format: item })}
                      className={`h-10 rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                        isActive
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-input bg-background text-foreground hover:bg-muted'
                      }`}
                    >
                      {item || 'Tất cả'}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="showtime-time-from"
                className="mb-1.5 block text-xs font-medium text-muted-foreground"
              >
                Từ giờ (HH:mm)
              </label>
              <input
                id="showtime-time-from"
                type="text"
                inputMode="numeric"
                maxLength={5}
                placeholder="09:00"
                value={timeFromInput}
                aria-invalid={Boolean(timeFromError)}
                onChange={(event) => handleTimeChange(event.target.value, timeToInput)}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 aria-invalid:border-destructive"
              />
            </div>

            <div>
              <label
                htmlFor="showtime-time-to"
                className="mb-1.5 block text-xs font-medium text-muted-foreground"
              >
                Đến giờ (HH:mm)
              </label>
              <input
                id="showtime-time-to"
                type="text"
                inputMode="numeric"
                maxLength={5}
                placeholder="23:00"
                value={timeToInput}
                aria-invalid={Boolean(timeToError)}
                onChange={(event) => handleTimeChange(timeFromInput, event.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 aria-invalid:border-destructive"
              />
            </div>
          </div>

          {!validation.valid ? (
            <div
              role="alert"
              className="rounded-xl border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {validation.errors[0]?.message ?? 'Khung giờ lọc không hợp lệ (định dạng HH:mm).'}
            </div>
          ) : showtimesQuery.isPending || cinemasQuery.isPending ? (
            <div className="space-y-4" role="status" aria-label="Đang tải lịch chiếu">
              <div className="h-28 animate-pulse rounded-xl bg-muted" />
              <div className="h-28 animate-pulse rounded-xl bg-muted" />
            </div>
          ) : showtimesQuery.isError ? (
            <div
              role="alert"
              className="flex flex-col items-start justify-between gap-3 rounded-xl border border-destructive/40 bg-card p-5 sm:flex-row sm:items-center"
            >
              <p className="text-sm text-muted-foreground">
                {showtimesQuery.error?.message || 'Không thể tải lịch chiếu. Vui lòng thử lại.'}
              </p>
              <Button type="button" variant="outline" onClick={handleRetryAll}>
                Thử lại
              </Button>
            </div>
          ) : cinemasQuery.isError && groupedCinemas.length === 0 ? (
            <div
              role="alert"
              className="flex flex-col items-start justify-between gap-3 rounded-xl border border-destructive/40 bg-card p-5 sm:flex-row sm:items-center"
            >
              <p className="text-sm text-muted-foreground">
                {cinemasQuery.error?.message ||
                  'Không thể tải danh sách cụm rạp để hiển thị lịch chiếu. Vui lòng thử lại.'}
              </p>
              <Button type="button" variant="outline" onClick={handleRetryAll}>
                Thử lại
              </Button>
            </div>
          ) : groupedCinemas.length === 0 && unidentifiedCount > 0 ? (
            <div
              role="alert"
              className="flex flex-col items-start justify-between gap-3 rounded-xl border border-destructive/40 bg-card p-5 sm:flex-row sm:items-center"
            >
              <p className="text-sm text-muted-foreground">
                Không thể xác định thông tin cụm rạp cho các suất chiếu hiện tại. Vui lòng thử lại.
              </p>
              <Button type="button" variant="outline" onClick={handleRetryAll}>
                Thử lại
              </Button>
            </div>
          ) : groupedCinemas.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-6 text-center">
              <Clock className="mx-auto size-7 text-muted-foreground" aria-hidden="true" />
              <h3 className="mt-3 text-base font-bold">Chưa có suất chiếu phù hợp</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {hasExtraFilters
                  ? 'Thử điều chỉnh cụm rạp, định dạng hoặc khung giờ lọc.'
                  : 'Chưa có suất chiếu mở bán trong ngày này. Bạn có thể chọn ngày khác.'}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {hasExtraFilters ? (
                  <Button type="button" variant="outline" onClick={clearFilters}>
                    Xóa bộ lọc
                  </Button>
                ) : selectedDate === dateOptions[0].date && dateOptions[1] ? (
                  <Button
                    type="button"
                    onClick={() => replaceUrlParams({ date: dateOptions[1].date })}
                  >
                    Xem ngày mai ({dateOptions[1].shortDate})
                  </Button>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {cinemasQuery.isError || unidentifiedCount > 0 ? (
                <div
                  role="alert"
                  className="flex flex-col items-start justify-between gap-3 rounded-xl border border-amber-500/40 bg-card p-4 sm:flex-row sm:items-center"
                >
                  <div className="flex items-start gap-2.5 text-sm text-muted-foreground">
                    <AlertTriangle
                      className="mt-0.5 size-4 shrink-0 text-[var(--catalog-gold)]"
                      aria-hidden="true"
                    />
                    <p>
                      {cinemasQuery.isError
                        ? 'Không thể tải đầy đủ danh sách cụm rạp. Một số suất chiếu có thể chưa hiển thị.'
                        : 'Một số suất chiếu đang tạm ẩn do thiếu thông tin cụm rạp.'}
                    </p>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={handleRetryAll}>
                    Thử lại
                  </Button>
                </div>
              ) : null}

              {groupedCinemas.map((group) => (
                <article
                  key={group.cinemaId}
                  className="rounded-xl border border-border bg-card p-5"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border/70 pb-3">
                    <div className="flex items-center gap-2">
                      <MapPin
                        className="size-4 shrink-0 text-[var(--catalog-gold)]"
                        aria-hidden="true"
                      />
                      <h3 className="font-heading text-base font-bold text-foreground">
                        {group.cinemaName}
                      </h3>
                    </div>
                    {group.city || group.address ? (
                      <p className="text-xs text-muted-foreground">
                        {[group.address, group.city].filter(Boolean).join(' · ')}
                      </p>
                    ) : null}
                  </div>

                  <ul className="mt-4 flex flex-wrap gap-2.5">
                    {group.showtimes.map((show) => {
                      const startLabel = formatTime(show.startsAt);
                      const endLabel = formatTime(show.endsAt);
                      const languageLabel =
                        LANGUAGE_MODE_LABELS[show.languageMode] ?? show.languageMode;
                      return (
                        <li key={show.id}>
                          <Link
                            to={`/showtimes/${show.id}/seats`}
                            className="group/slot flex min-w-[7.25rem] flex-col rounded-xl border border-border bg-background px-3.5 py-2.5 transition-all hover:border-[var(--catalog-gold)] hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                          >
                            <div className="flex items-baseline gap-1.5">
                              <span className="text-base font-bold text-foreground group-hover/slot:text-[var(--catalog-gold)]">
                                {startLabel}
                              </span>
                              {endLabel !== '—' ? (
                                <span className="text-xs text-muted-foreground">~ {endLabel}</span>
                              ) : null}
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                              <span className="rounded bg-secondary px-1.5 py-0.5 font-semibold text-secondary-foreground">
                                {show.format}
                              </span>
                              <span>{languageLabel}</span>
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
