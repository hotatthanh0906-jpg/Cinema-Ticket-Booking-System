/**
 * Trang checkout (task 5.5b):
 * - Giữ đồng hồ đếm ngược thời gian giữ ghế (`useHoldCountdown`).
 * - Tải danh sách combo đang bán (`GET /api/v1/combos`, hỗ trợ `DEV + ?mock=1`).
 * - Chọn số lượng combo (0..20) và tạm tính bằng `calculateTotals`.
 * - Form thông tin liên hệ bằng `react-hook-form` + `zod` (tái dùng schema từ `@cinema/shared/auth`).
 * - Gọi `POST /api/v1/bookings` (chặn bấm đúp), xử lý 409 hết hạn, 422, 429; thành công chuyển `/payment/:bookingId`.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { calculateTotals } from '@cinema/shared/totals';
import { Button } from '@/components/ui/button';
import { formatVnd } from '@/lib/format.js';
import { useAuth } from '@/features/auth/use-auth';
import { bookingApi } from './booking-api.js';
import { useBooking } from './booking-provider.jsx';
import { checkoutContactSchema } from './checkout-schema.js';
import { createMockBooking, fetchMockCombos } from './mocks/checkout.mock.js';
import { useHoldCountdown } from './use-hold-countdown.js';

const MAX_COMBO_QTY = 20;
const STALE_COMBO_FIELD_PATTERN = /^combos\.\d+\.comboId$/;
const CONTACT_FIELDS = ['fullName', 'email', 'phone'];

export function CheckoutPage({
  fetchCombos = bookingApi.fetchCombos,
  createBooking = bookingApi.createBooking,
  customerProfile = null,
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { state, setComboQuantity, updateContact } = useBooking();
  const { formatted, isActive, isExpired } = useHoldCountdown();

  const useDevMock = import.meta.env.DEV && searchParams.get('mock') === '1';
  const activeFetchCombos = useDevMock ? fetchMockCombos : fetchCombos;
  const activeCreateBooking = useDevMock ? createMockBooking : createBooking;

  const [combos, setCombos] = useState([]);
  const [combosLoading, setCombosLoading] = useState(false);
  const [combosLoaded, setCombosLoaded] = useState(false);
  const [combosError, setCombosError] = useState(null);
  const [combosReloadKey, setCombosReloadKey] = useState(0);
  const [submitError, setSubmitError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const editedContactFields = useRef(new Set());

  const selectedSeats = useMemo(() => {
    const seatsFromState = location.state?.selectedSeats;
    return Array.isArray(seatsFromState) ? seatsFromState : [];
  }, [location.state]);

  const {
    register,
    handleSubmit,
    setError,
    getValues,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(checkoutContactSchema),
    defaultValues: {
      fullName: state.contact.fullName || '',
      email: state.contact.email || '',
      phone: state.contact.phone || '',
    },
  });

  useEffect(() => {
    if (customerProfile?.role !== 'customer') return;
    for (const field of CONTACT_FIELDS) {
      // Keep saved booking details and every edit, including a deliberate clear.
      // Profile loading/refetching must not replace what the customer entered.
      if (editedContactFields.current.has(field) || getValues(field)) continue;
      const value = customerProfile[field];
      if (typeof value === 'string' && value !== '') {
        setValue(field, value, { shouldDirty: false, shouldTouch: false });
      }
    }
  }, [customerProfile, getValues, setValue]);

  useEffect(() => {
    if (!isActive) {
      return undefined;
    }

    const controller = new AbortController();
    let cancelled = false;
    setCombosLoading(true);
    setCombosError(null);

    Promise.resolve(activeFetchCombos({ signal: controller.signal }))
      .then((list) => {
        if (!cancelled) {
          setCombos(Array.isArray(list) ? list : []);
          setCombosLoaded(true);
        }
      })
      .catch((err) => {
        if (!cancelled && !controller.signal.aborted) {
          setCombosError(err?.message || 'Không thể tải danh sách combo. Bạn vẫn có thể đặt vé.');
          setCombosLoaded(false);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setCombosLoading(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isActive, activeFetchCombos, combosReloadKey]);

  const selectedComboEntries = useMemo(
    () => Object.entries(state.combos).filter(([, quantity]) => quantity > 0),
    [state.combos],
  );

  const comboById = useMemo(() => new Map(combos.map((item) => [item.id, item])), [combos]);

  const selectedComboItems = useMemo(() => {
    return selectedComboEntries
      .map(([comboId, quantity]) => {
        const combo = comboById.get(comboId);
        if (!combo) return null;
        return {
          comboId: combo.id,
          name: combo.name,
          unitPrice: Number(combo.price),
          quantity,
        };
      })
      .filter(Boolean);
  }, [comboById, selectedComboEntries]);

  const staleComboIds = useMemo(() => {
    if (combosLoading || combosError || !combosLoaded) {
      return [];
    }
    return selectedComboEntries
      .filter(([comboId]) => !comboById.has(comboId))
      .map(([comboId]) => comboId);
  }, [combosLoading, combosError, combosLoaded, selectedComboEntries, comboById]);

  const hasSelectedCombos = selectedComboEntries.length > 0;
  const hasUnresolvedCombos =
    hasSelectedCombos &&
    (combosLoading ||
      Boolean(combosError) ||
      selectedComboItems.length !== selectedComboEntries.length);

  const handleReloadCombos = () => {
    setCombosReloadKey((prev) => prev + 1);
  };

  const handleRemoveStaleCombos = () => {
    if (staleComboIds.length === 0) {
      return;
    }
    for (const comboId of staleComboIds) {
      setComboQuantity(comboId, 0);
    }
  };

  const totals = useMemo(() => {
    if (selectedSeats.length > 0) {
      return calculateTotals({
        seats: selectedSeats,
        combos: selectedComboItems,
      });
    }
    const comboAmount = selectedComboItems.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0,
    );
    return {
      seatAmount: 0,
      comboAmount,
      totalAmount: comboAmount,
    };
  }, [selectedSeats, selectedComboItems]);

  const backPath = state.showtimeId
    ? `/showtimes/${state.showtimeId}/seats${useDevMock ? '?mock=1' : ''}`
    : '/';

  const handleComboChange = (comboId, delta) => {
    const current = state.combos[comboId] ?? 0;
    const next = Math.max(0, Math.min(MAX_COMBO_QTY, current + delta));
    setComboQuantity(comboId, next);
  };

  const onSubmit = async (values) => {
    if (submittingRef.current || !isActive || !state.hold.holdId) {
      return;
    }

    if (hasUnresolvedCombos) {
      setSubmitError(
        combosLoading
          ? 'Đang đối soát combo đã chọn. Vui lòng đợi tải xong danh sách combo.'
          : 'Không thể đối soát combo đã chọn. Vui lòng tải lại danh sách combo trước khi đặt chỗ.',
      );
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    updateContact(values);

    const comboPayload = selectedComboItems.map(({ comboId, quantity }) => ({
      comboId,
      quantity,
    }));

    try {
      const booking = await activeCreateBooking({
        holdId: state.hold.holdId,
        contact: values,
        combos: comboPayload,
      });
      const bookingId = booking?.id;
      if (!bookingId) {
        setSubmitError('Phản hồi đặt chỗ không hợp lệ. Vui lòng thử lại.');
        return;
      }
      navigate(`/payment/${bookingId}${useDevMock ? '?mock=1' : ''}`);
    } catch (error) {
      if (error?.status === 409) {
        setSubmitError(
          error.code === 'HOLD_EXPIRED'
            ? 'Lần giữ ghế đã hết hạn. Vui lòng quay lại chọn ghế.'
            : error.message || 'Suất chiếu hoặc lần giữ ghế không còn hợp lệ.',
        );
        return;
      }
      if (error?.status === 422) {
        const details = Array.isArray(error.details) ? error.details : [];
        let hasStaleComboError = false;
        for (const detail of details) {
          if (detail?.field === 'contact.fullName') {
            setError('fullName', { message: detail.message });
          } else if (detail?.field === 'contact.email') {
            setError('email', { message: detail.message });
          } else if (detail?.field === 'contact.phone') {
            setError('phone', { message: detail.message });
          } else if (
            typeof detail?.field === 'string' &&
            STALE_COMBO_FIELD_PATTERN.test(detail.field)
          ) {
            hasStaleComboError = true;
          }
        }
        if (hasStaleComboError) {
          handleReloadCombos();
        }
        setSubmitError(error.message || 'Thông tin đặt chỗ chưa hợp lệ. Vui lòng kiểm tra lại.');
        return;
      }
      if (error?.status === 429) {
        setSubmitError('Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại.');
        return;
      }
      setSubmitError(error?.message || 'Không thể tạo đặt chỗ. Vui lòng thử lại sau.');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  if (!isActive) {
    return (
      <section aria-labelledby="page-title" className="mx-auto max-w-3xl space-y-6 px-4 py-8">
        <h1 id="page-title" className="text-3xl font-bold tracking-tight">
          Bắp nước và thông tin liên hệ
        </h1>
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
      </section>
    );
  }

  return (
    <section aria-labelledby="page-title" className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="page-title" className="text-3xl font-bold tracking-tight">
          Bắp nước và thông tin liên hệ
        </h1>
        <p
          role="timer"
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm text-card-foreground"
        >
          <span>Thời gian giữ ghế còn lại:</span>
          <strong className="font-mono text-base tabular-nums">{formatted}</strong>
        </p>
      </div>

      {submitError ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {submitError}
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-4 rounded-xl border border-border bg-card p-5 text-card-foreground">
          <h2 className="text-lg font-semibold">Chọn combo bắp nước</h2>
          {combosLoading ? (
            <p role="status" className="text-sm text-muted-foreground">
              Đang tải danh sách combo…
            </p>
          ) : null}
          {combosError ? (
            <div role="status" className="space-y-2 text-sm text-destructive">
              <p>{combosError}</p>
              <Button type="button" variant="outline" size="sm" onClick={handleReloadCombos}>
                Tải lại danh sách combo
              </Button>
            </div>
          ) : null}
          {!combosLoading && !combosError && staleComboIds.length > 0 ? (
            <div role="alert" className="space-y-2 text-sm text-destructive">
              <p>
                Có combo đã chọn không còn bán. Bạn có thể bỏ các combo này để tiếp tục đặt vé hoặc
                tải lại danh sách combo.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={handleRemoveStaleCombos}>
                  Bỏ combo không còn bán
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={handleReloadCombos}>
                  Tải lại danh sách combo
                </Button>
              </div>
            </div>
          ) : null}
          {!combosLoading && combos.length === 0 && !combosError ? (
            <p className="text-sm text-muted-foreground">Hiện chưa có combo nào.</p>
          ) : null}

          <ul className="space-y-3">
            {combos.map((combo) => {
              const qty = state.combos[combo.id] ?? 0;
              return (
                <li
                  key={combo.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border p-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{combo.name}</p>
                    {combo.description ? (
                      <p className="text-xs text-muted-foreground">{combo.description}</p>
                    ) : null}
                    <p className="text-sm font-semibold">{formatVnd(Number(combo.price))}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Giảm ${combo.name}`}
                      disabled={qty <= 0 || isSubmitting}
                      onClick={() => handleComboChange(combo.id, -1)}
                    >
                      -
                    </Button>
                    <span
                      className="w-6 text-center font-mono text-sm tabular-nums"
                      aria-label={`Số lượng ${combo.name}`}
                    >
                      {qty}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Tăng ${combo.name}`}
                      disabled={qty >= MAX_COMBO_QTY || isSubmitting}
                      onClick={() => handleComboChange(combo.id, 1)}
                    >
                      +
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <form
          onSubmit={handleSubmit(onSubmit)}
          onChangeCapture={(event) => {
            const field = event.target.name;
            if (CONTACT_FIELDS.includes(field)) editedContactFields.current.add(field);
          }}
          noValidate
          className="space-y-4 rounded-xl border border-border bg-card p-5 text-card-foreground"
        >
          <h2 className="text-lg font-semibold">Thông tin liên hệ</h2>

          <div className="space-y-1">
            <label htmlFor="contact-fullName" className="block text-sm font-medium">
              Họ và tên
            </label>
            <input
              id="contact-fullName"
              type="text"
              autoComplete="name"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              {...register('fullName')}
            />
            {errors.fullName ? (
              <p role="alert" className="text-xs text-destructive">
                {errors.fullName.message}
              </p>
            ) : null}
          </div>

          <div className="space-y-1">
            <label htmlFor="contact-email" className="block text-sm font-medium">
              Email nhận vé
            </label>
            <input
              id="contact-email"
              type="email"
              autoComplete="email"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              {...register('email')}
            />
            {errors.email ? (
              <p role="alert" className="text-xs text-destructive">
                {errors.email.message}
              </p>
            ) : null}
          </div>

          <div className="space-y-1">
            <label htmlFor="contact-phone" className="block text-sm font-medium">
              Số điện thoại
            </label>
            <input
              id="contact-phone"
              type="tel"
              autoComplete="tel"
              placeholder="0901234567"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              {...register('phone')}
            />
            {errors.phone ? (
              <p role="alert" className="text-xs text-destructive">
                {errors.phone.message}
              </p>
            ) : null}
          </div>

          <div className="space-y-1 border-t border-border pt-3 text-sm">
            {selectedSeats.length > 0 ? (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Tiền ghế ({selectedSeats.length})</span>
                <span>{formatVnd(totals.seatAmount)}</span>
              </div>
            ) : null}
            <div className="flex justify-between">
              <span className="text-muted-foreground">Combo bắp nước</span>
              <span>{formatVnd(totals.comboAmount)}</span>
            </div>
            <div className="flex justify-between pt-1 text-base font-bold">
              <span>Tạm tính</span>
              <span>{formatVnd(totals.totalAmount)}</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => navigate(backPath)}
            >
              Quay lại chọn ghế
            </Button>
            <Button type="submit" disabled={isSubmitting || hasUnresolvedCombos} className="flex-1">
              {isSubmitting ? 'Đang đặt chỗ…' : 'Đặt chỗ và thanh toán'}
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}

export function Component() {
  const { user } = useAuth();
  return <CheckoutPage customerProfile={user} />;
}
