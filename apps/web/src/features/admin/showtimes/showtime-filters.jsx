import { useId } from 'react';
import {
  AlertCircle,
  Calendar,
  ChevronDown,
  Clock,
  Lock,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ADMIN_INPUT_CLASS } from '../cinemas/admin-dialog.jsx';
import { getVietnamTodayDate } from './showtime-time.js';
import { SHOWTIME_FORMAT_OPTIONS, SHOWTIME_STATUS_TABS } from './showtime-validation.js';

const FILTER_CONTROL_CLASS = cn(ADMIN_INPUT_CLASS, 'h-9 text-xs sm:text-sm');
const FILTER_SELECT_CLASS = cn(FILTER_CONTROL_CLASS, 'appearance-none pr-8');

export function ShowtimeFilters({
  table,
  access,
  movies = [],
  cinemas = [],
  moviesLoading = false,
  cinemasLoading = false,
  timeRangeError = null,
}) {
  const baseId = useId();
  const query = table.query ?? {};

  const activeStatus = query.status ?? '';
  const movieValue = query.movieId ?? '';
  const cinemaValue = access.isManager ? (access.lockedCinemaId ?? '') : (query.cinemaId ?? '');
  const dateValue = query.date ?? '';
  const formatValue = query.format ?? '';
  const timeFromValue = query.timeFrom ?? '';
  const timeToValue = query.timeTo ?? '';

  const vnToday = getVietnamTodayDate();

  const lockedCinemaName =
    access.isManager && access.lockedCinemaId
      ? (cinemas.find((item) => item.id?.toLowerCase() === access.lockedCinemaId)?.name ??
        (cinemasLoading ? 'Đang tải cụm rạp…' : 'Cụm rạp của bạn'))
      : '';

  const activeFilterCount = [
    activeStatus,
    movieValue,
    access.isManager ? '' : cinemaValue,
    dateValue,
    formatValue,
    timeFromValue,
    timeToValue,
  ].filter(Boolean).length;

  const movieSelectId = `${baseId}-movie`;
  const cinemaSelectId = `${baseId}-cinema`;
  const dateInputId = `${baseId}-date`;
  const formatSelectId = `${baseId}-format`;
  const timeFromId = `${baseId}-time-from`;
  const timeToId = `${baseId}-time-to`;

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Lọc theo trạng thái suất chiếu"
          className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/40 p-1"
        >
          {SHOWTIME_STATUS_TABS.map((tab) => {
            const isActive = activeStatus === tab.value;
            return (
              <button
                key={tab.value || 'all'}
                type="button"
                aria-pressed={isActive}
                onClick={() => table.setFilter('status', tab.value)}
                className={cn(
                  'rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  isActive
                    ? 'border-[#f5c518] bg-[#f5c518] font-semibold text-[#111318] shadow-xs'
                    : 'border-transparent text-muted-foreground hover:bg-background/80 hover:text-foreground',
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => table.setFilter('date', dateValue === vnToday ? '' : vnToday)}
            aria-pressed={dateValue === vnToday}
            className={cn(
              dateValue === vnToday &&
                'border-[#b8860b]/60 bg-[#f5c518]/15 text-foreground dark:border-[#f5c518]/60 dark:text-[#f5c518]',
            )}
          >
            <Calendar className="size-3.5" aria-hidden="true" />
            Hôm nay
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => table.reset()}
            aria-label="Đặt lại bộ lọc"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            Đặt lại{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 border-t border-border/70 pt-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="min-w-0 space-y-1">
          <label
            htmlFor={movieSelectId}
            className="flex items-center gap-1 text-xs font-medium text-muted-foreground"
          >
            <SlidersHorizontal className="size-3" aria-hidden="true" />
            Phim
          </label>
          <div className="relative">
            <select
              id={movieSelectId}
              aria-label="Lọc theo phim"
              value={movieValue}
              onChange={(event) => table.setFilter('movieId', event.target.value)}
              className={FILTER_SELECT_CLASS}
            >
              <option value="" className="bg-popover text-popover-foreground">
                {moviesLoading ? 'Đang tải phim…' : 'Tất cả phim'}
              </option>
              {movies.map((movie) => (
                <option
                  key={movie.id}
                  value={movie.id}
                  className="bg-popover text-popover-foreground"
                >
                  {movie.title}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
          </div>
        </div>

        <div className="min-w-0 space-y-1">
          <label
            htmlFor={cinemaSelectId}
            className="flex items-center gap-1 text-xs font-medium text-muted-foreground"
          >
            {access.isManager ? <Lock className="size-3" aria-hidden="true" /> : null}
            Cụm rạp
          </label>
          <div className="relative">
            {access.isManager ? (
              <select
                id={cinemaSelectId}
                aria-label="Cụm rạp (đã khóa theo quyền quản lý)"
                value={cinemaValue}
                disabled
                className={FILTER_SELECT_CLASS}
              >
                <option value={cinemaValue}>{lockedCinemaName}</option>
              </select>
            ) : (
              <select
                id={cinemaSelectId}
                aria-label="Lọc theo cụm rạp"
                value={cinemaValue}
                onChange={(event) => table.setFilter('cinemaId', event.target.value)}
                className={FILTER_SELECT_CLASS}
              >
                <option value="" className="bg-popover text-popover-foreground">
                  {cinemasLoading ? 'Đang tải cụm rạp…' : 'Tất cả cụm rạp'}
                </option>
                {cinemas.map((cinema) => (
                  <option
                    key={cinema.id}
                    value={cinema.id}
                    className="bg-popover text-popover-foreground"
                  >
                    {cinema.name}
                  </option>
                ))}
              </select>
            )}
            <ChevronDown
              className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
          </div>
        </div>

        <div className="min-w-0 space-y-1">
          <label htmlFor={dateInputId} className="block text-xs font-medium text-muted-foreground">
            Ngày chiếu (VN)
          </label>
          <input
            id={dateInputId}
            type="date"
            aria-label="Lọc theo ngày chiếu"
            value={dateValue}
            onChange={(event) => table.setFilter('date', event.target.value)}
            className={FILTER_CONTROL_CLASS}
          />
        </div>

        <div className="min-w-0 space-y-1">
          <label
            htmlFor={formatSelectId}
            className="block text-xs font-medium text-muted-foreground"
          >
            Định dạng
          </label>
          <div className="relative">
            <select
              id={formatSelectId}
              aria-label="Lọc theo định dạng"
              value={formatValue}
              onChange={(event) => table.setFilter('format', event.target.value)}
              className={FILTER_SELECT_CLASS}
            >
              <option value="" className="bg-popover text-popover-foreground">
                Tất cả định dạng
              </option>
              {SHOWTIME_FORMAT_OPTIONS.map((option) => (
                <option
                  key={option.value}
                  value={option.value}
                  className="bg-popover text-popover-foreground"
                >
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
          </div>
        </div>

        <div className="min-w-0 space-y-1">
          <label
            htmlFor={timeFromId}
            className="flex items-center gap-1 text-xs font-medium text-muted-foreground"
          >
            <Clock className="size-3" aria-hidden="true" />
            Từ giờ
          </label>
          <input
            id={timeFromId}
            type="time"
            aria-label="Giờ bắt đầu từ"
            aria-invalid={Boolean(timeRangeError)}
            value={timeFromValue}
            onChange={(event) => table.setFilter('timeFrom', event.target.value)}
            className={FILTER_CONTROL_CLASS}
          />
        </div>

        <div className="min-w-0 space-y-1">
          <label
            htmlFor={timeToId}
            className="flex items-center gap-1 text-xs font-medium text-muted-foreground"
          >
            <Clock className="size-3" aria-hidden="true" />
            Đến giờ
          </label>
          <input
            id={timeToId}
            type="time"
            aria-label="Giờ bắt đầu đến"
            aria-invalid={Boolean(timeRangeError)}
            value={timeToValue}
            onChange={(event) => table.setFilter('timeTo', event.target.value)}
            className={FILTER_CONTROL_CLASS}
          />
        </div>
      </div>

      {timeRangeError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
        >
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{timeRangeError}</span>
        </div>
      ) : null}
    </div>
  );
}
