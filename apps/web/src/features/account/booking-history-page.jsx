import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { formatDateTime, formatVnd } from '@/lib/format';
import { useAuth } from '@/features/auth/use-auth';
import { accountApi } from './account-api';

const STATUS_LABELS = {
  pending_payment: 'Chờ thanh toán',
  confirmed: 'Đã xác nhận',
  expired: 'Đã hết hạn',
  cancelled: 'Đã hủy',
};

export function Component() {
  const [params, setParams] = useSearchParams();
  const { version } = useAuth();
  const rawPage = Number(params.get('page') ?? 1);
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const mock = import.meta.env.DEV && params.get('mock') === '1';
  const history = useQuery({
    queryKey: ['account', 'bookings', version, page, mock],
    queryFn: ({ signal }) => accountApi.getBookings({ page, mock, signal }),
    retry: false,
  });
  function go(nextPage) {
    const next = new URLSearchParams(params);
    next.set('page', String(nextPage));
    setParams(next);
  }
  return (
    <section className="mx-auto grid max-w-4xl gap-6">
      <h1 className="text-3xl font-bold">Lịch sử đặt vé</h1>
      <Link to="/me" className="w-fit underline underline-offset-4">
        Quay lại hồ sơ
      </Link>
      {mock && (
        <p role="status" className="rounded-lg bg-muted p-3 text-sm">
          Đang xem dữ liệu minh họa.
        </p>
      )}
      {history.isPending ? (
        <p role="status">Đang tải lịch sử đặt vé…</p>
      ) : history.isError ? (
        <div className="grid gap-4">
          <p role="alert">Không thể tải lịch sử đặt vé. Vui lòng thử lại.</p>
          <Button className="w-fit" onClick={() => history.refetch()}>
            Thử lại
          </Button>
        </div>
      ) : (
        <>
          {history.data.data.length === 0 ? (
            <p>Bạn chưa có đặt vé ở trang này.</p>
          ) : (
            <ul className="grid gap-4">
              {history.data.data.map((booking) => (
                <li
                  key={booking.id}
                  className="grid gap-3 rounded-xl border border-border bg-card p-5 sm:grid-cols-2"
                >
                  <div>
                    <h2 className="font-semibold">Mã đặt chỗ: {booking.code}</h2>
                    <p className="mt-2 text-sm text-muted-foreground">
                      {formatDateTime(booking.createdAt)}
                    </p>
                  </div>
                  <div className="grid gap-2 sm:text-right">
                    <p>{STATUS_LABELS[booking.status]}</p>
                    <p className="font-semibold">{formatVnd(booking.totalAmount)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <nav
            aria-label="Phân trang lịch sử đặt vé"
            className="flex flex-wrap items-center justify-between gap-4"
          >
            <Button variant="outline" disabled={page <= 1} onClick={() => go(page - 1)}>
              Trang trước
            </Button>
            <p className="text-sm">
              Trang {page} / {Math.max(1, history.data.meta.totalPages)} · {history.data.meta.total}{' '}
              đặt vé
            </p>
            <Button
              variant="outline"
              disabled={page >= history.data.meta.totalPages}
              onClick={() => go(page + 1)}
            >
              Trang sau
            </Button>
          </nav>
        </>
      )}
    </section>
  );
}
