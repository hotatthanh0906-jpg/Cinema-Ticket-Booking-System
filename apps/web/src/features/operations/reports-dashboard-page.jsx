import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, RefreshCw, Ticket, TrendingUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/use-auth';
import { formatDateTime, formatVnd } from '@/lib/format';
import { reportsApi } from './reports-api.js';

function getDefaultVietnamDateRange(now = new Date()) {
  const formatYmd = (date) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);

  const to = formatYmd(now);
  const from = formatYmd(new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000));
  return { from, to };
}

function formatPercent(rate) {
  const numeric = Number(rate ?? 0);
  if (!Number.isFinite(numeric)) return '0%';
  return `${(numeric * 100).toFixed(1)}%`;
}

function formatCompactVnd(value) {
  const numeric = Number(value ?? 0);
  if (numeric >= 1_000_000_000) return `${(numeric / 1_000_000_000).toFixed(1)}B`;
  if (numeric >= 1_000_000) return `${(numeric / 1_000_000).toFixed(1)}M`;
  if (numeric >= 1_000) return `${Math.round(numeric / 1_000)}K`;
  return String(numeric);
}

export function ReportsDashboardPage({ api = reportsApi, userOverride }) {
  const { user: authUser } = useAuth();
  const user = userOverride ?? authUser;
  const isAdmin = user?.role === 'admin';

  const defaults = useMemo(() => getDefaultVietnamDateRange(), []);

  const [from, setFrom] = useState(defaults.from);
  const [to, setTo] = useState(defaults.to);
  const [revenueGroupBy, setRevenueGroupBy] = useState('day');
  const [ticketsGroupBy, setTicketsGroupBy] = useState('movie');
  const [occupancyGroupBy, setOccupancyGroupBy] = useState('movie');
  const [cinemaId, setCinemaId] = useState('');
  const [movieId, setMovieId] = useState('');

  const effectiveCinemaId = isAdmin ? cinemaId || undefined : undefined;
  const effectiveMovieId = movieId || undefined;
  const isDateRangeInvalid = Boolean(from && to && from > to);

  const cinemasQuery = useQuery({
    queryKey: ['reports-filter-cinemas'],
    enabled: isAdmin,
    queryFn: ({ signal }) => api.listCinemas({ signal }),
  });

  const moviesQuery = useQuery({
    queryKey: ['reports-filter-movies'],
    queryFn: ({ signal }) => api.listMovies({ signal }),
  });

  const revenueQuery = useQuery({
    queryKey: ['reports-revenue', from, to, revenueGroupBy, effectiveCinemaId, effectiveMovieId],
    enabled: !isDateRangeInvalid,
    queryFn: ({ signal }) =>
      api.getRevenueReport(
        {
          from,
          to,
          groupBy: revenueGroupBy,
          cinemaId: effectiveCinemaId,
          movieId: effectiveMovieId,
        },
        { signal },
      ),
  });

  const ticketsQuery = useQuery({
    queryKey: ['reports-tickets', from, to, ticketsGroupBy, effectiveCinemaId],
    enabled: !isDateRangeInvalid,
    queryFn: ({ signal }) =>
      api.getTicketsReport(
        {
          from,
          to,
          groupBy: ticketsGroupBy,
          cinemaId: effectiveCinemaId,
        },
        { signal },
      ),
  });

  const occupancyQuery = useQuery({
    queryKey: [
      'reports-occupancy',
      from,
      to,
      occupancyGroupBy,
      effectiveCinemaId,
      effectiveMovieId,
    ],
    enabled: !isDateRangeInvalid,
    queryFn: ({ signal }) =>
      api.getOccupancyReport(
        {
          from,
          to,
          groupBy: occupancyGroupBy,
          cinemaId: effectiveCinemaId,
          movieId: effectiveMovieId,
        },
        { signal },
      ),
  });

  const revenueData = revenueQuery.data ?? [];
  const ticketsData = ticketsQuery.data ?? [];
  const occupancyData = occupancyQuery.data ?? [];

  const totals = useMemo(() => {
    const totalRevenue = revenueData.reduce((sum, item) => sum + Number(item.revenue ?? 0), 0);
    const totalTickets = revenueData.reduce((sum, item) => sum + Number(item.tickets ?? 0), 0);
    const totalSoldSeats = occupancyData.reduce(
      (sum, item) => sum + Number(item.soldSeats ?? 0),
      0,
    );
    const totalSeats = occupancyData.reduce((sum, item) => sum + Number(item.totalSeats ?? 0), 0);
    const overallOccupancy = totalSeats > 0 ? totalSoldSeats / totalSeats : 0;

    return {
      totalRevenue,
      totalTickets,
      totalSoldSeats,
      totalSeats,
      overallOccupancy,
    };
  }, [revenueData, occupancyData]);

  const ticketsChartData = useMemo(
    () =>
      ticketsData.slice(0, 10).map((item) => ({
        label: item.movieTitle ?? item.cinemaName ?? '—',
        tickets: Number(item.tickets ?? 0),
      })),
    [ticketsData],
  );

  const isLoading = revenueQuery.isPending || ticketsQuery.isPending || occupancyQuery.isPending;
  const firstError = revenueQuery.error || ticketsQuery.error || occupancyQuery.error;

  function handleRefreshAll() {
    void revenueQuery.refetch();
    void ticketsQuery.refetch();
    void occupancyQuery.refetch();
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
            Tổng quan
          </h1>
          <p className="text-sm text-muted-foreground">
            {isAdmin
              ? 'Theo dõi doanh thu, số vé bán và tỉ lệ lấp đầy toàn hệ thống (giờ Việt Nam).'
              : 'Theo dõi doanh thu, số vé bán và tỉ lệ lấp đầy của cụm rạp bạn quản lý (giờ Việt Nam).'}
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isLoading || isDateRangeInvalid}
          onClick={handleRefreshAll}
        >
          <RefreshCw className="size-4" aria-hidden="true" />
          Làm mới số liệu
        </Button>
      </header>

      <section
        aria-label="Bộ lọc báo cáo"
        className="grid gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-5"
      >
        <div className="space-y-1">
          <label htmlFor="report-from" className="text-xs font-medium text-muted-foreground">
            Từ ngày
          </label>
          <input
            id="report-from"
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="report-to" className="text-xs font-medium text-muted-foreground">
            Đến ngày
          </label>
          <input
            id="report-to"
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="report-group-by" className="text-xs font-medium text-muted-foreground">
            Nhóm doanh thu theo
          </label>
          <select
            id="report-group-by"
            value={revenueGroupBy}
            onChange={(event) => setRevenueGroupBy(event.target.value)}
            className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground"
          >
            <option value="day">Ngày</option>
            <option value="week">Tuần</option>
            <option value="month">Tháng</option>
          </select>
        </div>

        {isAdmin && (
          <div className="space-y-1">
            <label htmlFor="report-cinema" className="text-xs font-medium text-muted-foreground">
              Cụm rạp
            </label>
            <select
              id="report-cinema"
              value={cinemaId}
              onChange={(event) => setCinemaId(event.target.value)}
              className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground"
            >
              <option value="">Tất cả cụm rạp</option>
              {(cinemasQuery.data ?? []).map((cinema) => (
                <option key={cinema.id} value={cinema.id}>
                  {cinema.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="space-y-1">
          <label htmlFor="report-movie" className="text-xs font-medium text-muted-foreground">
            Phim
          </label>
          <select
            id="report-movie"
            value={movieId}
            onChange={(event) => setMovieId(event.target.value)}
            className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground"
          >
            <option value="">Tất cả phim</option>
            {(moviesQuery.data ?? []).map((movie) => (
              <option key={movie.id} value={movie.id}>
                {movie.title}
              </option>
            ))}
          </select>
        </div>
      </section>

      {isDateRangeInvalid && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          Ngày bắt đầu không được lớn hơn ngày kết thúc.
        </div>
      )}

      {firstError && !isDateRangeInvalid && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          <span>{firstError?.message || 'Không thể tải dữ liệu báo cáo.'}</span>
          <Button type="button" size="sm" variant="outline" onClick={handleRefreshAll}>
            Thử lại
          </Button>
        </div>
      )}

      <section aria-label="Chỉ số tổng quan" className="grid gap-4 md:grid-cols-3">
        <article className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">Tổng doanh thu</span>
            <TrendingUp className="size-4 text-primary" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-foreground">
            {formatVnd(totals.totalRevenue)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Đặt chỗ đã xác nhận (đã trừ hoàn tiền)
          </p>
        </article>

        <article className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">Tổng số vé bán</span>
            <Ticket className="size-4 text-primary" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-foreground">
            {totals.totalTickets.toLocaleString('vi-VN')} vé
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Không tính các vé đã hủy</p>
        </article>

        <article className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">Tỉ lệ lấp đầy</span>
            <BarChart3 className="size-4 text-primary" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-foreground">
            {formatPercent(totals.overallOccupancy)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {totals.totalSoldSeats.toLocaleString('vi-VN')} /{' '}
            {totals.totalSeats.toLocaleString('vi-VN')} ghế (suất đã bắt đầu / kết thúc)
          </p>
        </article>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section
          aria-label="Biểu đồ doanh thu theo thời gian"
          className="rounded-2xl border border-border bg-card p-5 shadow-sm"
        >
          <h2 className="mb-4 text-base font-semibold text-foreground">Doanh thu theo thời gian</h2>
          {revenueQuery.isPending ? (
            <p role="status" className="py-12 text-center text-sm text-muted-foreground">
              Đang tải biểu đồ doanh thu…
            </p>
          ) : revenueData.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              Chưa có dữ liệu doanh thu trong khoảng thời gian này.
            </p>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={revenueData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                  <XAxis dataKey="period" tick={{ fontSize: 12 }} />
                  <YAxis tickFormatter={formatCompactVnd} tick={{ fontSize: 12 }} width={56} />
                  <Tooltip
                    formatter={(value, name) =>
                      name === 'revenue' ? [formatVnd(value), 'Doanh thu'] : [value, 'Số vé']
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    stroke="#e11d48"
                    fill="#e11d48"
                    fillOpacity={0.2}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section
          aria-label="Biểu đồ số vé bán"
          className="rounded-2xl border border-border bg-card p-5 shadow-sm"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">Số vé bán</h2>
            <div className="flex gap-1.5" role="group" aria-label="Nhóm số vé theo">
              <Button
                type="button"
                size="sm"
                variant={ticketsGroupBy === 'movie' ? 'default' : 'outline'}
                onClick={() => setTicketsGroupBy('movie')}
              >
                Theo phim
              </Button>
              <Button
                type="button"
                size="sm"
                variant={ticketsGroupBy === 'cinema' ? 'default' : 'outline'}
                onClick={() => setTicketsGroupBy('cinema')}
              >
                Theo cụm rạp
              </Button>
            </div>
          </div>

          {ticketsQuery.isPending ? (
            <p role="status" className="py-12 text-center text-sm text-muted-foreground">
              Đang tải biểu đồ số vé…
            </p>
          ) : ticketsChartData.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              Chưa có dữ liệu vé bán trong khoảng thời gian này.
            </p>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={ticketsChartData}
                  margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                  <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} width={40} />
                  <Tooltip formatter={(value) => [`${value} vé`, 'Số vé bán']} />
                  <Bar dataKey="tickets" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      <section
        aria-label="Chi tiết tỉ lệ lấp đầy"
        className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-foreground">Tỉ lệ lấp đầy</h2>
          <div className="flex gap-1.5" role="group" aria-label="Nhóm tỉ lệ lấp đầy theo">
            <Button
              type="button"
              size="sm"
              variant={occupancyGroupBy === 'movie' ? 'default' : 'outline'}
              onClick={() => setOccupancyGroupBy('movie')}
            >
              Theo phim
            </Button>
            <Button
              type="button"
              size="sm"
              variant={occupancyGroupBy === 'showtime' ? 'default' : 'outline'}
              onClick={() => setOccupancyGroupBy('showtime')}
            >
              Theo suất chiếu
            </Button>
          </div>
        </div>

        {occupancyQuery.isPending ? (
          <p role="status" className="py-8 text-center text-sm text-muted-foreground">
            Đang tải tỉ lệ lấp đầy…
          </p>
        ) : occupancyData.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Chưa có suất chiếu đã bắt đầu hoặc kết thúc trong khoảng thời gian này.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[560px] border-collapse text-left text-sm">
              <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">
                    {occupancyGroupBy === 'movie' ? 'Phim' : 'Suất chiếu'}
                  </th>
                  <th className="px-4 py-3 font-medium">Ghế đã bán</th>
                  <th className="px-4 py-3 font-medium">Tổng ghế</th>
                  <th className="px-4 py-3 font-medium">Tỉ lệ lấp đầy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {occupancyData.map((row) => {
                  const key = row.showtimeId ?? row.movieId ?? row.movieTitle;
                  return (
                    <tr key={key} className="hover:bg-muted/30">
                      <td className="px-4 py-3">
                        <div className="font-medium text-foreground">{row.movieTitle}</div>
                        {occupancyGroupBy === 'showtime' && (
                          <div className="text-xs text-muted-foreground">
                            {[
                              row.cinemaName,
                              row.roomName,
                              row.startsAt ? formatDateTime(row.startsAt) : null,
                            ]
                              .filter(Boolean)
                              .join(' • ')}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-foreground">{row.soldSeats}</td>
                      <td className="px-4 py-3 text-muted-foreground">{row.totalSeats}</td>
                      <td className="px-4 py-3 font-semibold text-foreground">
                        {formatPercent(row.rate)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export const Component = ReportsDashboardPage;
