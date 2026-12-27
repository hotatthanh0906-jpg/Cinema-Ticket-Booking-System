import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, QrCode, RefreshCw, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-error';
import { formatDateTime } from '@/lib/format';
import { checkInApi } from './check-in-api.js';

const ATTENDEE_PAGE_SIZE = 20;

const TICKET_STATUS_META = Object.freeze({
  valid: {
    label: 'Chưa soát vé',
    className: 'border-amber-500/30 bg-amber-500/15 text-amber-400',
  },
  checked_in: {
    label: 'Đã soát vé',
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-400',
  },
  cancelled: {
    label: 'Đã hủy',
    className: 'border-destructive/30 bg-destructive/15 text-destructive',
  },
});

const STATUS_FILTERS = Object.freeze([
  { value: '', label: 'Tất cả' },
  { value: 'valid', label: 'Chưa soát vé' },
  { value: 'checked_in', label: 'Đã soát vé' },
]);

function formatShowtimeOption(showtime) {
  const movieTitle = showtime.movieTitle ?? showtime.movie?.title ?? 'Suất chiếu';
  const roomName = showtime.roomName ?? showtime.room?.name ?? 'Phòng chiếu';
  const cinemaName = showtime.cinemaName ?? showtime.cinema?.name ?? '';
  const startsAtText = showtime.startsAt ? formatDateTime(showtime.startsAt) : '—';
  const place = cinemaName ? `${cinemaName} • ${roomName}` : roomName;
  return `${movieTitle} — ${place} (${startsAtText})`;
}

function resolveCheckInError(error) {
  if (error instanceof ApiError) {
    if (error.code === 'TICKET_ALREADY_USED') {
      return {
        title: 'Vé đã được soát trước đó',
        message: error.message || 'Vé này đã được soát trước đó và không thể sử dụng lại.',
      };
    }
    if (error.code === 'INVALID_STATE') {
      return {
        title: 'Chưa thể soát vé',
        message: error.message || 'Chỉ được soát vé từ 60 phút trước giờ chiếu đến hết suất chiếu.',
      };
    }
    if (error.code === 'NOT_FOUND') {
      return {
        title: 'Không tìm thấy vé',
        message:
          error.message && error.message !== 'Không tìm thấy vé'
            ? error.message
            : 'Mã vé không tồn tại hoặc không thuộc cụm rạp bạn phụ trách.',
      };
    }
    if (error.code === 'RATE_LIMITED') {
      return {
        title: 'Thao tác quá nhanh',
        message: error.message || 'Quá nhiều yêu cầu soát vé, vui lòng thử lại sau giây lát.',
      };
    }
  }

  return {
    title: 'Soát vé thất bại',
    message: error?.message || 'Không thể kiểm tra mã vé. Vui lòng thử lại.',
  };
}

export function CheckInPage({ api = checkInApi }) {
  const queryClient = useQueryClient();
  const inputRef = useRef(null);

  const [ticketCode, setTicketCode] = useState('');
  const [inputError, setInputError] = useState('');
  const [scanResult, setScanResult] = useState(null);
  const [recentScans, setRecentScans] = useState([]);

  const [selectedShowtimeId, setSelectedShowtimeId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [attendeePage, setAttendeePage] = useState(1);

  const showtimesQuery = useQuery({
    queryKey: ['check-in-showtimes'],
    queryFn: ({ signal }) =>
      api.listShowtimes({ page: 1, pageSize: 50, sort: 'starts_at:asc' }, { signal }),
  });

  const showtimes = showtimesQuery.data?.data ?? [];

  useEffect(() => {
    if (!selectedShowtimeId && showtimes.length > 0) {
      setSelectedShowtimeId(showtimes[0].id);
    }
  }, [selectedShowtimeId, showtimes]);

  const attendeesQuery = useQuery({
    queryKey: ['showtime-attendees', selectedShowtimeId, statusFilter, attendeePage],
    enabled: Boolean(selectedShowtimeId),
    queryFn: ({ signal }) =>
      api.listShowtimeAttendees(
        selectedShowtimeId,
        {
          page: attendeePage,
          pageSize: ATTENDEE_PAGE_SIZE,
          status: statusFilter || undefined,
        },
        { signal },
      ),
  });

  const checkInMutation = useMutation({
    mutationFn: (code) => api.checkIn(code),
    onSuccess: (ticket) => {
      setInputError('');
      setTicketCode('');
      setScanResult({
        kind: 'success',
        ticket,
      });
      setRecentScans((prev) => [ticket, ...prev].slice(0, 5));
      if (selectedShowtimeId) {
        void queryClient.invalidateQueries({
          queryKey: ['showtime-attendees', selectedShowtimeId],
        });
      }
      inputRef.current?.focus();
    },
    onError: (error) => {
      const resolved = resolveCheckInError(error);
      setScanResult({
        kind: 'error',
        ...resolved,
      });
      inputRef.current?.focus();
    },
  });

  function handleSubmit(event) {
    event.preventDefault();
    const trimmed = ticketCode.trim();
    if (!trimmed) {
      setInputError('Vui lòng quét hoặc nhập mã vé.');
      inputRef.current?.focus();
      return;
    }
    setInputError('');
    checkInMutation.mutate(trimmed);
  }

  const attendees = attendeesQuery.data?.data ?? [];
  const attendeesMeta = attendeesQuery.data?.meta ?? {
    page: attendeePage,
    pageSize: ATTENDEE_PAGE_SIZE,
    total: 0,
    totalPages: 0,
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
            Soát vé
          </h1>
          <p className="text-sm text-muted-foreground">
            Quét hoặc nhập mã vé của khán giả (mở soát từ 60 phút trước giờ chiếu đến hết suất).
          </p>
        </div>
      </header>

      <section
        aria-label="Quét mã vé"
        className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6"
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1.5">
            <label htmlFor="ticket-code-input" className="text-sm font-medium text-foreground">
              Mã vé
            </label>
            <div className="relative">
              <QrCode
                className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                id="ticket-code-input"
                type="text"
                value={ticketCode}
                onChange={(event) => {
                  setTicketCode(event.target.value);
                  if (inputError) setInputError('');
                }}
                placeholder="Quét QR hoặc nhập mã vé..."
                autoFocus
                autoComplete="off"
                spellCheck={false}
                className="h-12 w-full rounded-xl border border-input bg-background pr-4 pl-11 font-mono text-base text-foreground shadow-xs outline-none transition-colors focus:border-ring focus:ring-2 focus:ring-ring/30"
              />
            </div>
            {inputError && (
              <p role="alert" className="text-xs font-medium text-destructive">
                {inputError}
              </p>
            )}
          </div>

          <Button
            type="submit"
            size="lg"
            disabled={checkInMutation.isPending}
            className="h-12 min-w-40 text-base"
          >
            <Search className="size-4" aria-hidden="true" />
            {checkInMutation.isPending ? 'Đang kiểm tra…' : 'Xác nhận soát vé'}
          </Button>
        </form>

        {scanResult?.kind === 'success' && (
          <div
            role="status"
            className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-emerald-200"
          >
            <div className="flex items-start gap-3">
              <CheckCircle2
                className="mt-0.5 size-5 shrink-0 text-emerald-400"
                aria-hidden="true"
              />
              <div className="space-y-1 text-sm">
                <p className="font-semibold text-emerald-300">
                  Soát vé thành công — Ghế {scanResult.ticket.seatLabel}
                </p>
                <p className="text-foreground">
                  {scanResult.ticket.movieTitle} • {scanResult.ticket.roomName}
                </p>
                <p className="text-xs text-muted-foreground">
                  Mã vé: <span className="font-mono">{scanResult.ticket.ticketCode}</span> • Suất:{' '}
                  {formatDateTime(scanResult.ticket.startsAt)} • Đã soát lúc:{' '}
                  {formatDateTime(scanResult.ticket.checkedInAt)}
                </p>
              </div>
            </div>
          </div>
        )}

        {scanResult?.kind === 'error' && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-destructive"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
              <div className="space-y-1 text-sm">
                <p className="font-semibold">{scanResult.title}</p>
                <p>{scanResult.message}</p>
              </div>
            </div>
          </div>
        )}

        {recentScans.length > 0 && (
          <div className="mt-4 border-t border-border pt-4">
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              Vé vừa soát trong phiên ({recentScans.length})
            </p>
            <div className="flex flex-wrap gap-2">
              {recentScans.map((item) => (
                <span
                  key={`${item.ticketCode}-${item.checkedInAt}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/50 px-2.5 py-1 text-xs text-foreground"
                >
                  <span className="font-semibold">Ghế {item.seatLabel}</span>
                  <span className="font-mono text-muted-foreground">{item.ticketCode}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      <section
        aria-label="Danh sách khán giả theo suất"
        className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex-1 space-y-1.5">
            <label htmlFor="showtime-select" className="text-sm font-medium text-foreground">
              Danh sách khán giả theo suất chiếu
            </label>
            <select
              id="showtime-select"
              value={selectedShowtimeId}
              onChange={(event) => {
                setSelectedShowtimeId(event.target.value);
                setAttendeePage(1);
              }}
              disabled={showtimesQuery.isPending || showtimes.length === 0}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
            >
              {showtimes.length === 0 ? (
                <option value="">
                  {showtimesQuery.isPending ? 'Đang tải suất chiếu…' : 'Chưa có suất chiếu nào'}
                </option>
              ) : (
                showtimes.map((showtime) => (
                  <option key={showtime.id} value={showtime.id}>
                    {formatShowtimeOption(showtime)}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc trạng thái vé">
              {STATUS_FILTERS.map((filter) => {
                const active = statusFilter === filter.value;
                return (
                  <Button
                    key={filter.value || 'all'}
                    type="button"
                    size="sm"
                    variant={active ? 'default' : 'outline'}
                    onClick={() => {
                      setStatusFilter(filter.value);
                      setAttendeePage(1);
                    }}
                  >
                    {filter.label}
                  </Button>
                );
              })}
            </div>

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!selectedShowtimeId || attendeesQuery.isFetching}
              onClick={() => void attendeesQuery.refetch()}
            >
              <RefreshCw className="size-4" aria-hidden="true" />
              Làm mới
            </Button>
          </div>
        </div>

        {showtimesQuery.isError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <span>Không thể tải danh sách suất chiếu.</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void showtimesQuery.refetch()}
            >
              Thử lại
            </Button>
          </div>
        )}

        {selectedShowtimeId && attendeesQuery.isPending ? (
          <p role="status" className="py-8 text-center text-sm text-muted-foreground">
            Đang tải danh sách khán giả…
          </p>
        ) : attendeesQuery.isError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
          >
            <span>{attendeesQuery.error?.message || 'Không thể tải danh sách khán giả.'}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void attendeesQuery.refetch()}
            >
              Thử lại
            </Button>
          </div>
        ) : attendees.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Chưa có khán giả phù hợp cho suất chiếu này.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Ghế</th>
                    <th className="px-4 py-3 font-medium">Mã đặt chỗ</th>
                    <th className="px-4 py-3 font-medium">Mã vé</th>
                    <th className="px-4 py-3 font-medium">Khách hàng</th>
                    <th className="px-4 py-3 font-medium">Trạng thái</th>
                    <th className="px-4 py-3 font-medium">Giờ soát</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {attendees.map((attendee) => {
                    const statusMeta =
                      TICKET_STATUS_META[attendee.status] ?? TICKET_STATUS_META.valid;
                    return (
                      <tr key={attendee.ticketCode} className="hover:bg-muted/30">
                        <td className="px-4 py-3 font-semibold text-foreground">
                          {attendee.seatLabel}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                          {attendee.bookingCode}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-foreground">
                          {attendee.ticketCode}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-foreground">{attendee.contactName}</div>
                          <div className="text-xs text-muted-foreground">
                            {[attendee.contactPhone, attendee.contactEmail]
                              .filter(Boolean)
                              .join(' • ')}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusMeta.className}`}
                          >
                            {statusMeta.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-muted-foreground">
                          {attendee.checkedInAt ? formatDateTime(attendee.checkedInAt) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>Tổng số vé: {attendeesMeta.total}</span>
              {attendeesMeta.totalPages > 1 && (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={attendeePage <= 1}
                    onClick={() => setAttendeePage((prev) => Math.max(1, prev - 1))}
                  >
                    Trang trước
                  </Button>
                  <span>
                    Trang {attendeePage} / {attendeesMeta.totalPages}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={attendeePage >= attendeesMeta.totalPages}
                    onClick={() =>
                      setAttendeePage((prev) => Math.min(attendeesMeta.totalPages, prev + 1))
                    }
                  >
                    Trang sau
                  </Button>
                </div>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

export const Component = CheckInPage;
