/**
 * Trang checkout tạm thời: hiển thị bộ đếm ngược giữ ghế (`mm:ss`) theo giờ server.
 * Khi hết thời gian giữ ghế, báo rõ và cung cấp nút quay lại trang chọn ghế của đúng suất.
 * Chưa gồm chọn combo và form thông tin liên hệ.
 */

import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useBooking } from './booking-provider.jsx';
import { useHoldCountdown } from './use-hold-countdown.js';

export function CheckoutPage() {
  const navigate = useNavigate();
  const { state } = useBooking();
  const { formatted, isActive, isExpired } = useHoldCountdown();

  const backPath = state.showtimeId ? `/showtimes/${state.showtimeId}/seats` : '/';

  return (
    <section aria-labelledby="page-title" className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <h1 id="page-title" className="text-3xl font-bold tracking-tight">
        Bắp nước và thông tin liên hệ
      </h1>

      {isActive ? (
        <p
          role="timer"
          aria-live="polite"
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm text-card-foreground"
        >
          <span>Thời gian giữ ghế còn lại:</span>
          <strong className="font-mono text-base tabular-nums">{formatted}</strong>
        </p>
      ) : (
        <div
          role="alert"
          className="space-y-3 rounded-xl border border-destructive/40 bg-destructive/10 px-5 py-4 text-destructive"
        >
          <p className="font-medium">
            {isExpired
              ? 'Đã hết thời gian giữ ghế. Vui lòng chọn lại ghế.'
              : 'Bạn chưa giữ ghế nào. Vui lòng chọn ghế trước khi tiếp tục.'}
          </p>
          <Button type="button" variant="outline" onClick={() => navigate(backPath)}>
            Quay lại chọn ghế
          </Button>
        </div>
      )}
    </section>
  );
}

export function Component() {
  return <CheckoutPage />;
}
