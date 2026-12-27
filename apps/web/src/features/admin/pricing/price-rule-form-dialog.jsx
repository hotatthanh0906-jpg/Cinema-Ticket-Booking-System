import { useEffect, useId, useMemo, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, ChevronDown, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatVnd } from '@/lib/format';
import { ADMIN_INPUT_CLASS, AdminDialog, GOLD_CTA_CLASS } from '../cinemas/admin-dialog.jsx';
import {
  DAY_TYPE_OPTIONS,
  FORMAT_OPTIONS,
  SEAT_TYPE_OPTIONS,
  applyApiFormError,
  buildCreatePriceRulePayload,
  buildUpdatePriceRulePayload,
  normalizeCinemaId,
  parseVndPreview,
  priceRuleFormSchema,
} from './pricing-admin-api.js';

const PRICE_RULE_FIELDS = ['cinemaId', 'format', 'seatType', 'dayType', 'price'];

function toFormValues(rule) {
  return {
    cinemaId: normalizeCinemaId(rule?.cinemaId) ?? '',
    format: rule?.format ?? '2D',
    seatType: rule?.seatType ?? 'standard',
    dayType: rule?.dayType ?? 'weekday',
    price: Number.isSafeInteger(rule?.price) ? String(rule.price) : '',
  };
}

function describeField(fieldId, { hasHint = false, hasError = false } = {}) {
  const ids = [];
  if (hasHint) ids.push(`${fieldId}-hint`);
  if (hasError) ids.push(`${fieldId}-error`);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

export function PriceRuleFormDialog({
  open,
  rule = null,
  cinemas = [],
  cinemasLoading = false,
  onSubmit,
  onClose,
}) {
  const isEdit = Boolean(rule);
  const idPrefix = useId();
  const pendingRef = useRef(false);

  const form = useForm({
    resolver: zodResolver(priceRuleFormSchema),
    defaultValues: toFormValues(rule),
  });

  useEffect(() => {
    if (open) {
      pendingRef.current = false;
      form.reset(toFormValues(rule));
    }
  }, [open, rule, form]);

  const { errors, isDirty, isSubmitting } = form.formState;
  const priceInput = form.watch('price');
  const pricePreview = parseVndPreview(priceInput);

  const cinemaOptions = useMemo(() => {
    const normalized = cinemas.map((cinema) => ({
      id: normalizeCinemaId(cinema.id),
      label: cinema.city ? `${cinema.name} — ${cinema.city}` : cinema.name,
    }));

    const existingId = normalizeCinemaId(rule?.cinemaId);
    if (existingId && !normalized.some((item) => item.id === existingId)) {
      normalized.unshift({
        id: existingId,
        label: cinemasLoading
          ? 'Đang tải tên cụm rạp…'
          : `Cụm rạp hiện tại (${existingId.slice(0, 8)})`,
      });
    }

    return normalized;
  }, [cinemas, rule?.cinemaId, cinemasLoading]);

  const handleFormSubmit = form.handleSubmit(async (values) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    form.clearErrors('root');

    try {
      const payload = isEdit
        ? buildUpdatePriceRulePayload(values, rule)
        : buildCreatePriceRulePayload(values);

      if (isEdit && !payload) {
        form.setError('root.server', {
          type: 'manual',
          message: 'Chưa có thay đổi nào để lưu.',
        });
        return;
      }

      await onSubmit(payload);
    } catch (error) {
      applyApiFormError(error, form, PRICE_RULE_FIELDS);
    } finally {
      pendingRef.current = false;
    }
  });

  const cinemaIdField = `${idPrefix}-cinema`;
  const formatId = `${idPrefix}-format`;
  const seatTypeId = `${idPrefix}-seat-type`;
  const dayTypeId = `${idPrefix}-day-type`;
  const priceId = `${idPrefix}-price`;

  return (
    <AdminDialog
      open={open}
      title={isEdit ? 'Chỉnh sửa quy tắc giá' : 'Thêm quy tắc giá'}
      description={
        isEdit
          ? 'Cập nhật phạm vi áp dụng, loại ghế, loại ngày hoặc đơn giá vé (VND).'
          : 'Quy tắc theo cụm rạp cụ thể sẽ được ưu tiên hơn quy tắc mặc định.'
      }
      isDirty={isDirty}
      isBusy={isSubmitting}
      onClose={onClose}
    >
      {({ requestClose }) => (
        <form onSubmit={handleFormSubmit} noValidate className="space-y-4">
          <fieldset disabled={isSubmitting} className="grid min-w-0 gap-4 disabled:opacity-75">
            <div className="space-y-1.5">
              <label htmlFor={cinemaIdField} className="block text-sm font-medium text-foreground">
                Phạm vi cụm rạp
              </label>
              <div className="relative">
                <select
                  id={cinemaIdField}
                  {...form.register('cinemaId')}
                  aria-invalid={Boolean(errors.cinemaId)}
                  aria-describedby={describeField(cinemaIdField, {
                    hasHint: true,
                    hasError: Boolean(errors.cinemaId),
                  })}
                  className={`${ADMIN_INPUT_CLASS} appearance-none pr-9`}
                >
                  <option value="" className="bg-popover text-popover-foreground">
                    Mặc định (tất cả cụm rạp)
                  </option>
                  {cinemaOptions.map((option) => (
                    <option
                      key={option.id}
                      value={option.id}
                      className="bg-popover text-popover-foreground"
                    >
                      {option.label}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
              </div>
              <p id={`${cinemaIdField}-hint`} className="text-xs text-muted-foreground">
                Chọn “Mặc định” để áp dụng chung cho mọi cụm rạp không có giá riêng.
              </p>
              {errors.cinemaId ? (
                <p id={`${cinemaIdField}-error`} role="alert" className="text-xs text-destructive">
                  {errors.cinemaId.message}
                </p>
              ) : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label htmlFor={formatId} className="block text-sm font-medium text-foreground">
                  Định dạng <span className="text-destructive">*</span>
                </label>
                <div className="relative">
                  <select
                    id={formatId}
                    {...form.register('format')}
                    aria-invalid={Boolean(errors.format)}
                    aria-describedby={describeField(formatId, {
                      hasError: Boolean(errors.format),
                    })}
                    className={`${ADMIN_INPUT_CLASS} appearance-none pr-9`}
                  >
                    {FORMAT_OPTIONS.map((option) => (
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
                    className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                </div>
                {errors.format ? (
                  <p id={`${formatId}-error`} role="alert" className="text-xs text-destructive">
                    {errors.format.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label htmlFor={seatTypeId} className="block text-sm font-medium text-foreground">
                  Loại ghế <span className="text-destructive">*</span>
                </label>
                <div className="relative">
                  <select
                    id={seatTypeId}
                    {...form.register('seatType')}
                    aria-invalid={Boolean(errors.seatType)}
                    aria-describedby={describeField(seatTypeId, {
                      hasError: Boolean(errors.seatType),
                    })}
                    className={`${ADMIN_INPUT_CLASS} appearance-none pr-9`}
                  >
                    {SEAT_TYPE_OPTIONS.map((option) => (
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
                    className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                </div>
                {errors.seatType ? (
                  <p id={`${seatTypeId}-error`} role="alert" className="text-xs text-destructive">
                    {errors.seatType.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label htmlFor={dayTypeId} className="block text-sm font-medium text-foreground">
                  Loại ngày <span className="text-destructive">*</span>
                </label>
                <div className="relative">
                  <select
                    id={dayTypeId}
                    {...form.register('dayType')}
                    aria-invalid={Boolean(errors.dayType)}
                    aria-describedby={describeField(dayTypeId, {
                      hasError: Boolean(errors.dayType),
                    })}
                    className={`${ADMIN_INPUT_CLASS} appearance-none pr-9`}
                  >
                    {DAY_TYPE_OPTIONS.map((option) => (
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
                    className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                </div>
                {errors.dayType ? (
                  <p id={`${dayTypeId}-error`} role="alert" className="text-xs text-destructive">
                    {errors.dayType.message}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={priceId} className="block text-sm font-medium text-foreground">
                Giá vé (VND) <span className="text-destructive">*</span>
              </label>
              <input
                id={priceId}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="Ví dụ: 95000"
                {...form.register('price')}
                aria-invalid={Boolean(errors.price)}
                aria-describedby={describeField(priceId, {
                  hasHint: true,
                  hasError: Boolean(errors.price),
                })}
                className={`${ADMIN_INPUT_CLASS} tabular-nums`}
              />
              <p id={`${priceId}-hint`} className="text-xs text-muted-foreground">
                {pricePreview !== null && pricePreview > 0
                  ? `Hiển thị: ${formatVnd(pricePreview)}`
                  : 'Nhập số nguyên dương tính theo VND (ví dụ: 95000).'}
              </p>
              {errors.price ? (
                <p id={`${priceId}-error`} role="alert" className="text-xs text-destructive">
                  {errors.price.message}
                </p>
              ) : null}
            </div>
          </fieldset>

          {errors.root?.server ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-3 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{errors.root.server.message}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={requestClose} disabled={isSubmitting}>
              Hủy
            </Button>
            <Button type="submit" disabled={isSubmitting} className={GOLD_CTA_CLASS}>
              {isSubmitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Đang lưu…
                </>
              ) : isEdit ? (
                'Lưu thay đổi'
              ) : (
                'Tạo quy tắc giá'
              )}
            </Button>
          </div>
        </form>
      )}
    </AdminDialog>
  );
}
