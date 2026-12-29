/**
 * Trang quản lý đặt chỗ (task 6.5b): `/admin/bookings` (`admin`, `manager`).
 * - Dùng `useDataTable` + `DataTable` đồng bộ bộ lọc/phân trang/sắp xếp với URL.
 * - `admin` lọc được theo `cinemaId`; `manager` ẩn bộ lọc `cinemaId` (BE cũng ép qua `scopeToCinema`).
 * - Ngày lọc `from`/`to` được hiểu theo múi giờ Việt Nam (`+07:00`).
 * - Dialog chi tiết gộp `contact*`, `refundAmount`, `cancelledAt` từ dòng danh sách với
 *   `GET /bookings/:id` (vì `toBookingDto` không trả các trường đó).
 * - Response chi tiết cũ không ghi đè đơn khác (`detailSeqRef` + `AbortController`).
 * - Hủy hộ chặn bấm đúp (`cancellingRef`), cập nhật thẳng từ response `POST /bookings/:id/cancel`.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DataTable, useDataTable } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/use-auth';
import { formatDateTime, formatVnd } from '@/lib/format.js';
import { adminBookingsApi } from './admin-bookings-api.js';

const STATUS_LABELS = Object.freeze({
  pending_payment: 'Chờ thanh toán',
  confirmed: 'Đã xác nhận',
  cancelled: 'Đã hủy',
  expired: 'Đã hết hạn',
});

const TICKET_STATUS_LABELS = Object.freeze({
  valid: 'Chưa soát vé',
  checked_in: 'Đã soát vé',
  cancelled: 'Đã hủy',
});

const STATUS_OPTIONS = Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }));

function getSafeErrorMessage(error, fallback) {
  if (typeof error?.status === 'number' && error.status >= 500) {
    return fallback;
  }
  if (typeof error?.message === 'string' && error.message.trim() !== '') {
    return error.message.trim();
  }
  return fallback;
}

function mergeDetailWithRow(row, detail) {
  if (!row && !detail) return null;
  return {
    ...(row ?? {}),
    ...(detail ?? {}),
    contactName: detail?.contactName ?? row?.contactName ?? '—',
    contactEmail: detail?.contactEmail ?? row?.contactEmail ?? '—',
    contactPhone: detail?.contactPhone ?? row?.contactPhone ?? '—',
    refundAmount: detail?.refundAmount ?? row?.refundAmount ?? 0,
    cancelledAt:
      detail?.cancelledAt !== undefined ? detail.cancelledAt : (row?.cancelledAt ?? null),
  };
}

export function BookingsPage({ api = adminBookingsApi }) {
  const { user, version } = useAuth();
  const isAdmin = user?.role === 'admin';
  const queryClient = useQueryClient();

  const table = useDataTable({
    sortKeys: ['createdAt', 'totalAmount'],
    filterKeys: ['code', 'status', 'cinemaId', 'from', 'to', 'showtimeId'],
    defaultSort: 'createdAt:desc',
  });

  const effectiveFilters = useMemo(() => {
    if (isAdmin) return table.query;
    const { cinemaId: _ignored, ...rest } = table.query;
    return rest;
  }, [isAdmin, table.query]);

  const listQueryKey = useMemo(
    () => ['admin-bookings', 'list', version, isAdmin ? 'admin' : 'manager', effectiveFilters],
    [version, isAdmin, effectiveFilters],
  );

  const listQuery = useQuery({
    queryKey: listQueryKey,
    queryFn: ({ signal }) =>
      api.listBookings(effectiveFilters, { signal, includeCinemaId: isAdmin }),
    retry: false,
  });

  const cinemasQuery = useQuery({
    queryKey: ['admin-bookings', 'cinemas', version],
    enabled: isAdmin,
    queryFn: ({ signal }) => api.listCinemas({ signal }),
    staleTime: 5 * 60_000,
    retry: false,
  });

  const [notice, setNotice] = useState(null);
  const [selectedRow, setSelectedRow] = useState(null);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailLoaded, setDetailLoaded] = useState(false);
  const [detailError, setDetailError] = useState(null);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [cancelError, setCancelError] = useState(null);
  const [isCancelling, setIsCancelling] = useState(false);

  const mountedRef = useRef(true);
  const detailSeqRef = useRef(0);
  const detailControllerRef = useRef(null);
  const cancelControllerRef = useRef(null);
  const cancellingRef = useRef(false);

  const abortDetail = useCallback(() => {
    if (detailControllerRef.current) {
      detailControllerRef.current.abort();
      detailControllerRef.current = null;
    }
  }, []);

  const abortCancel = useCallback(() => {
    if (cancelControllerRef.current) {
      cancelControllerRef.current.abort();
      cancelControllerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortDetail();
      abortCancel();
    };
  }, [abortDetail, abortCancel]);

  const closeDetail = useCallback(() => {
    if (cancellingRef.current) {
      return;
    }
    detailSeqRef.current += 1;
    abortDetail();
    abortCancel();
    cancellingRef.current = false;
    setSelectedRow(null);
    setSelectedDetail(null);
    setDetailLoading(false);
    setDetailLoaded(false);
    setDetailError(null);
    setConfirmCancelOpen(false);
    setCancelError(null);
    setIsCancelling(false);
  }, [abortDetail, abortCancel]);

  const openDetail = useCallback(
    async (row) => {
      detailSeqRef.current += 1;
      const seq = detailSeqRef.current;
      abortDetail();
      abortCancel();
      cancellingRef.current = false;

      const controller = new AbortController();
      detailControllerRef.current = controller;

      setNotice(null);
      setSelectedRow(row);
      setSelectedDetail(row);
      setDetailLoaded(false);
      setDetailError(null);
      setCancelError(null);
      setConfirmCancelOpen(false);
      setIsCancelling(false);
      setDetailLoading(true);

      try {
        const detail = await api.getBooking(row.id, { signal: controller.signal });
        if (!mountedRef.current || controller.signal.aborted || detailSeqRef.current !== seq) {
          return;
        }
        setSelectedDetail(mergeDetailWithRow(row, detail));
        setDetailLoaded(true);
      } catch (error) {
        if (!mountedRef.current || controller.signal.aborted || detailSeqRef.current !== seq) {
          return;
        }
        if (error?.status === 404) {
          setSelectedRow(null);
          setSelectedDetail(null);
          setNotice({
            type: 'error',
            message: 'Không tìm thấy đặt chỗ hoặc đặt chỗ nằm ngoài phạm vi cụm rạp của bạn.',
          });
          void queryClient.invalidateQueries({ queryKey: ['admin-bookings', 'list'] });
          return;
        }
        setDetailError(getSafeErrorMessage(error, 'Không thể tải chi tiết đặt chỗ.'));
      } finally {
        if (detailControllerRef.current === controller) {
          detailControllerRef.current = null;
        }
        if (mountedRef.current && detailSeqRef.current === seq) {
          setDetailLoading(false);
        }
      }
    },
    [abortCancel, abortDetail, api, queryClient],
  );

  const handleConfirmCancel = useCallback(async () => {
    const activeId = selectedDetail?.id ?? selectedRow?.id;
    if (!activeId || cancellingRef.current || !detailLoaded || detailError) {
      return;
    }

    const expectedStatus = selectedDetail?.status;
    const seq = detailSeqRef.current;
    cancellingRef.current = true;
    setIsCancelling(true);
    setCancelError(null);

    const controller = new AbortController();
    cancelControllerRef.current = controller;

    try {
      let latestRaw;
      try {
        latestRaw = await api.getBooking(activeId, { signal: controller.signal });
      } catch (refreshError) {
        if (!mountedRef.current || controller.signal.aborted || detailSeqRef.current !== seq) {
          return;
        }
        setConfirmCancelOpen(false);
        if (refreshError?.status === 404) {
          closeDetail();
          setNotice({
            type: 'error',
            message: 'Không tìm thấy đặt chỗ hoặc đặt chỗ nằm ngoài phạm vi cụm rạp của bạn.',
          });
          void queryClient.invalidateQueries({ queryKey: ['admin-bookings', 'list'] });
          return;
        }
        setDetailLoaded(false);
        setDetailError(
          getSafeErrorMessage(
            refreshError,
            'Không thể tải lại chi tiết đặt chỗ. Chưa thực hiện hủy.',
          ),
        );
        return;
      }

      if (!mountedRef.current || controller.signal.aborted || detailSeqRef.current !== seq) {
        return;
      }

      const latestMergedRaw = mergeDetailWithRow(selectedDetail ?? selectedRow, latestRaw);
      const latestMerged =
        latestMergedRaw.status === 'confirmed'
          ? latestMergedRaw
          : { ...latestMergedRaw, tickets: [] };

      if (latestMerged.status !== expectedStatus) {
        setSelectedDetail(latestMerged);
        setDetailLoaded(true);
        setDetailError(null);
        setSelectedRow((prev) =>
          prev && prev.id === activeId
            ? {
                ...prev,
                status: latestMerged.status,
                refundAmount: latestMerged.refundAmount,
                cancelledAt: latestMerged.cancelledAt,
              }
            : prev,
        );
        setConfirmCancelOpen(false);
        setCancelError(
          latestMerged.status === 'confirmed' || latestMerged.status === 'pending_payment'
            ? `Trạng thái đặt chỗ đã đổi sang "${STATUS_LABELS[latestMerged.status] ?? latestMerged.status}". Vui lòng kiểm tra lại thông tin và xác nhận lại nếu vẫn muốn hủy.`
            : `Trạng thái đặt chỗ đã đổi sang "${STATUS_LABELS[latestMerged.status] ?? latestMerged.status}" nên không thể hủy.`,
        );
        void queryClient.invalidateQueries({ queryKey: ['admin-bookings', 'list'] });
        return;
      }

      const updated = await api.cancelBooking(activeId, {
        signal: controller.signal,
        expectedStatus,
      });
      if (!mountedRef.current || controller.signal.aborted || detailSeqRef.current !== seq) {
        return;
      }

      const rawMerged = mergeDetailWithRow(latestMerged, updated);
      const merged = rawMerged.status === 'confirmed' ? rawMerged : { ...rawMerged, tickets: [] };
      setSelectedDetail(merged);
      setSelectedRow((prev) =>
        prev && prev.id === activeId
          ? {
              ...prev,
              status: merged.status,
              refundAmount: merged.refundAmount,
              cancelledAt: merged.cancelledAt,
            }
          : prev,
      );
      setConfirmCancelOpen(false);
      setNotice({
        type: 'success',
        message:
          merged.status === 'cancelled'
            ? `Đã hủy đặt chỗ ${merged.code}. Hệ thống đang/đã xử lý hoàn tiền.`
            : `Đã hủy giữ chỗ ${merged.code}. Ghế đã được nhả lại.`,
      });

      queryClient.setQueryData(listQueryKey, (old) => {
        if (!old || !Array.isArray(old.data)) return old;
        return {
          ...old,
          data: old.data.map((item) =>
            item.id === activeId
              ? {
                  ...item,
                  status: merged.status,
                  refundAmount: merged.refundAmount,
                  cancelledAt: merged.cancelledAt,
                }
              : item,
          ),
        };
      });
      void queryClient.invalidateQueries({ queryKey: ['admin-bookings', 'list'] });
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted || detailSeqRef.current !== seq) {
        return;
      }
      setConfirmCancelOpen(false);
      if (error?.status === 404) {
        closeDetail();
        setNotice({
          type: 'error',
          message: 'Không tìm thấy đặt chỗ hoặc đặt chỗ nằm ngoài phạm vi cụm rạp của bạn.',
        });
        void queryClient.invalidateQueries({ queryKey: ['admin-bookings', 'list'] });
        return;
      }
      if (error?.status === 409 && error?.code === 'INVALID_STATE') {
        try {
          const refreshedRaw = await api.getBooking(activeId, { signal: controller.signal });
          if (!mountedRef.current || controller.signal.aborted || detailSeqRef.current !== seq) {
            return;
          }
          const refreshedMergedRaw = mergeDetailWithRow(
            selectedDetail ?? selectedRow,
            refreshedRaw,
          );
          const refreshedMerged =
            refreshedMergedRaw.status === 'confirmed'
              ? refreshedMergedRaw
              : { ...refreshedMergedRaw, tickets: [] };
          setSelectedDetail(refreshedMerged);
          setDetailLoaded(true);
          setDetailError(null);
          setSelectedRow((prev) =>
            prev && prev.id === activeId
              ? {
                  ...prev,
                  status: refreshedMerged.status,
                  refundAmount: refreshedMerged.refundAmount,
                  cancelledAt: refreshedMerged.cancelledAt,
                }
              : prev,
          );
          setCancelError(
            refreshedMerged.status === 'confirmed' || refreshedMerged.status === 'pending_payment'
              ? `Trạng thái đặt chỗ đã đổi sang "${STATUS_LABELS[refreshedMerged.status] ?? refreshedMerged.status}". Vui lòng kiểm tra lại thông tin và xác nhận lại nếu vẫn muốn hủy.`
              : `Trạng thái đặt chỗ đã đổi sang "${STATUS_LABELS[refreshedMerged.status] ?? refreshedMerged.status}" nên không thể hủy.`,
          );
          void queryClient.invalidateQueries({ queryKey: ['admin-bookings', 'list'] });
        } catch (reloadError) {
          if (!mountedRef.current || controller.signal.aborted || detailSeqRef.current !== seq) {
            return;
          }
          setDetailLoaded(false);
          setDetailError(
            getSafeErrorMessage(
              reloadError,
              'Trạng thái đặt chỗ đã thay đổi nhưng không tải lại được chi tiết.',
            ),
          );
        }
        return;
      }
      if (error?.status === 409 && error?.code === 'CANCELLATION_NOT_ALLOWED') {
        setCancelError(
          getSafeErrorMessage(error, 'Đặt chỗ không đủ điều kiện hủy theo chính sách.'),
        );
        return;
      }
      setCancelError(getSafeErrorMessage(error, 'Không thể hủy đặt chỗ. Vui lòng thử lại.'));
    } finally {
      if (cancelControllerRef.current === controller) {
        cancelControllerRef.current = null;
      }
      if (detailSeqRef.current === seq) {
        cancellingRef.current = false;
        if (mountedRef.current) {
          setIsCancelling(false);
        }
      }
    }
  }, [
    api,
    closeDetail,
    detailError,
    detailLoaded,
    listQueryKey,
    queryClient,
    selectedDetail,
    selectedRow,
  ]);

  const tableFilters = useMemo(() => {
    const items = [{ key: 'status', label: 'Trạng thái', options: STATUS_OPTIONS }];
    if (isAdmin) {
      const cinemaOptions = (cinemasQuery.data ?? []).map((cinema) => ({
        value: cinema.id,
        label: cinema.name,
      }));
      items.push({ key: 'cinemaId', label: 'Cụm rạp', options: cinemaOptions });
    }
    return items;
  }, [cinemasQuery.data, isAdmin]);

  const columns = useMemo(
    () => [
      {
        key: 'code',
        label: 'Mã đặt chỗ',
        render: (row) => <span className="font-mono font-semibold">{row.code}</span>,
      },
      {
        key: 'contactName',
        label: 'Khách hàng',
        render: (row) => (
          <div>
            <p className="font-medium text-foreground">{row.contactName}</p>
            <p className="text-xs text-muted-foreground">{row.contactEmail}</p>
          </div>
        ),
      },
      {
        key: 'status',
        label: 'Trạng thái',
        render: (row) => (
          <span className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground">
            {STATUS_LABELS[row.status] ?? row.status}
          </span>
        ),
      },
      {
        key: 'totalAmount',
        label: 'Tổng tiền',
        sortable: true,
        render: (row) => <span className="tabular-nums">{formatVnd(Number(row.totalAmount))}</span>,
      },
      {
        key: 'refundAmount',
        label: 'Đã hoàn',
        render: (row) => (
          <span className="tabular-nums">{formatVnd(Number(row.refundAmount ?? 0))}</span>
        ),
      },
      {
        key: 'createdAt',
        label: 'Ngày đặt',
        sortable: true,
        render: (row) => formatDateTime(row.createdAt),
      },
      {
        key: 'actions',
        label: 'Thao tác',
        render: (row) => (
          <Button type="button" variant="outline" size="sm" onClick={() => void openDetail(row)}>
            Chi tiết
          </Button>
        ),
      },
    ],
    [openDetail],
  );

  const canCancelSelected =
    selectedDetail &&
    (selectedDetail.status === 'confirmed' || selectedDetail.status === 'pending_payment');
  const isRefundPending =
    selectedDetail?.status === 'cancelled' &&
    Number(selectedDetail.refundAmount ?? 0) < Number(selectedDetail.totalAmount ?? 0);
  const isRefundCompleted =
    selectedDetail?.status === 'cancelled' &&
    Number(selectedDetail.refundAmount ?? 0) >= Number(selectedDetail.totalAmount ?? 0);

  return (
    <div className="grid min-w-0 gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Đặt chỗ</h1>
        <Button type="button" variant="outline" onClick={() => void listQuery.refetch()}>
          Làm mới
        </Button>
      </div>

      {notice ? (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={
            notice.type === 'error'
              ? 'rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive'
              : 'rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200'
          }
        >
          {notice.message}
        </div>
      ) : null}

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
        <label className="grid gap-1 text-sm">
          <span>Từ ngày (giờ VN)</span>
          <input
            type="date"
            aria-label="Từ ngày (giờ VN)"
            value={table.query.from ?? ''}
            onChange={(event) => table.setFilter('from', event.target.value)}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span>Đến ngày (giờ VN)</span>
          <input
            type="date"
            aria-label="Đến ngày (giờ VN)"
            value={table.query.to ?? ''}
            onChange={(event) => table.setFilter('to', event.target.value)}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          />
        </label>
        {(table.query.from || table.query.to) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              table.setFilter('from', '');
              table.setFilter('to', '');
            }}
          >
            Xóa lọc ngày
          </Button>
        )}
      </div>

      <DataTable
        title="Danh sách đặt chỗ"
        columns={columns}
        data={listQuery.data?.data ?? []}
        meta={listQuery.data?.meta}
        table={table}
        searchKey="code"
        searchPlaceholder="Tìm theo mã đặt chỗ…"
        filters={tableFilters}
        loading={listQuery.isLoading}
        error={listQuery.error}
        onRetry={() => void listQuery.refetch()}
      />

      {selectedDetail ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Chi tiết đặt chỗ ${selectedDetail.code}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-2xl space-y-5 overflow-y-auto rounded-xl border border-border bg-card p-6 text-card-foreground shadow-xl">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
              <div>
                <p className="text-xs text-muted-foreground">Chi tiết đặt chỗ</p>
                <h2 className="font-mono text-2xl font-bold">{selectedDetail.code}</h2>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium">
                  {STATUS_LABELS[selectedDetail.status] ?? selectedDetail.status}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isCancelling}
                  onClick={closeDetail}
                >
                  Đóng
                </Button>
              </div>
            </div>

            {detailLoading ? (
              <p role="status" className="text-sm text-muted-foreground">
                Đang tải chi tiết đặt chỗ…
              </p>
            ) : null}

            {detailError ? (
              <div
                role="alert"
                className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
              >
                <p>{detailError}</p>
                {selectedRow ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={detailLoading || isCancelling}
                    onClick={() => void openDetail(selectedRow)}
                  >
                    Tải lại chi tiết
                  </Button>
                ) : null}
              </div>
            ) : null}

            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Khách hàng</dt>
                <dd className="font-medium">{selectedDetail.contactName}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Email</dt>
                <dd className="font-mono">{selectedDetail.contactEmail}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Số điện thoại</dt>
                <dd className="font-mono">{selectedDetail.contactPhone}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Tổng tiền</dt>
                <dd className="font-semibold">{formatVnd(Number(selectedDetail.totalAmount))}</dd>
              </div>
              {selectedDetail.showtime ? (
                <>
                  <div>
                    <dt className="text-muted-foreground">Phim</dt>
                    <dd className="font-medium">{selectedDetail.showtime.movieTitle}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Suất chiếu</dt>
                    <dd className="font-medium">
                      {formatDateTime(selectedDetail.showtime.startsAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Rạp / Phòng</dt>
                    <dd className="font-medium">
                      {selectedDetail.showtime.cinemaName} — {selectedDetail.showtime.roomName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Định dạng</dt>
                    <dd className="font-medium">{selectedDetail.showtime.format}</dd>
                  </div>
                </>
              ) : null}
              {Array.isArray(selectedDetail.seats) && selectedDetail.seats.length > 0 ? (
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">Ghế</dt>
                  <dd className="font-medium">
                    {selectedDetail.seats.map((seat) => seat.label).join(', ')}
                  </dd>
                </div>
              ) : null}
            </dl>

            {Array.isArray(selectedDetail.combos) && selectedDetail.combos.length > 0 ? (
              <div className="space-y-1 border-t border-border pt-3 text-sm">
                <p className="font-medium">Combo bắp nước</p>
                {selectedDetail.combos.map((combo, idx) => (
                  <p key={`${combo.name}-${idx}`} className="text-muted-foreground">
                    {combo.name} × {combo.quantity} — {formatVnd(combo.unitPrice * combo.quantity)}
                  </p>
                ))}
              </div>
            ) : null}

            {selectedDetail.status === 'confirmed' &&
            Array.isArray(selectedDetail.tickets) &&
            selectedDetail.tickets.length > 0 ? (
              <div className="space-y-2 border-t border-border pt-3">
                <p className="text-sm font-medium">Vé ({selectedDetail.tickets.length})</p>
                <ul className="space-y-1.5 text-sm">
                  {selectedDetail.tickets.map((ticket) => (
                    <li
                      key={ticket.ticketCode}
                      className="flex items-center justify-between rounded-md border border-border px-3 py-2"
                    >
                      <span>
                        Ghế {ticket.seatLabel} —{' '}
                        <span className="font-mono font-semibold">{ticket.ticketCode}</span>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {TICKET_STATUS_LABELS[ticket.status] ?? ticket.status}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {isRefundPending ? (
              <div
                role="status"
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200"
              >
                Đặt chỗ đã hủy — <strong>Đang xử lý hoàn tiền</strong> (
                {formatVnd(Number(selectedDetail.totalAmount))}).
              </div>
            ) : null}

            {isRefundCompleted ? (
              <div
                role="status"
                className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200"
              >
                <strong>Đã hoàn tiền</strong> {formatVnd(Number(selectedDetail.refundAmount))}.
              </div>
            ) : null}

            {cancelError ? (
              <div
                role="alert"
                className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
              >
                {cancelError}
              </div>
            ) : null}

            {canCancelSelected && !confirmCancelOpen ? (
              <div className="flex justify-end border-t border-border pt-4">
                <Button
                  type="button"
                  variant="destructive"
                  disabled={isCancelling || detailLoading || !detailLoaded || Boolean(detailError)}
                  onClick={() => {
                    setCancelError(null);
                    setConfirmCancelOpen(true);
                  }}
                >
                  {selectedDetail.status === 'pending_payment' ? 'Hủy giữ chỗ' : 'Hủy hộ đặt chỗ'}
                </Button>
              </div>
            ) : null}

            {canCancelSelected && confirmCancelOpen ? (
              <div
                role="region"
                aria-label="Xác nhận hủy hộ đặt chỗ"
                className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4"
              >
                <p className="text-sm">
                  {selectedDetail.status === 'confirmed'
                    ? `Xác nhận hủy hộ đặt chỗ ${selectedDetail.code}? Ghế sẽ được nhả lại và hoàn 100% (${formatVnd(Number(selectedDetail.totalAmount))}).`
                    : `Xác nhận hủy giữ chỗ ${selectedDetail.code}? Ghế sẽ được nhả ngay và chuyển sang hết hạn (không phát sinh hoàn tiền).`}
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={
                      isCancelling || detailLoading || !detailLoaded || Boolean(detailError)
                    }
                    onClick={() => void handleConfirmCancel()}
                  >
                    {isCancelling ? 'Đang hủy…' : 'Xác nhận hủy'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isCancelling}
                    onClick={() => setConfirmCancelOpen(false)}
                  >
                    Giữ lại
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export const Component = BookingsPage;
export default BookingsPage;
