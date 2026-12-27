import { useEffect, useId, useMemo, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ADMIN_INPUT_CLASS, AdminDialog, GOLD_CTA_CLASS } from './admin-dialog.jsx';
import {
  applyApiFormError,
  buildCreateCinemaPayload,
  buildUpdateCinemaPayload,
  cinemaCreateFormSchema,
  createCinemaEditFormSchema,
  hasCinemaFieldValue,
} from './cinema-admin-api.js';

const CINEMA_FIELD_NAMES = ['name', 'city', 'address', 'phone'];

function toFormValues(cinema) {
  return {
    name: cinema?.name ?? '',
    city: cinema?.city ?? '',
    address: cinema?.address ?? '',
    phone: cinema?.phone ?? '',
  };
}

function describeField(fieldId, { hasHint = false, hasError = false } = {}) {
  const ids = [];
  if (hasHint) ids.push(`${fieldId}-hint`);
  if (hasError) ids.push(`${fieldId}-error`);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

export function CinemaFormDialog({ open, cinema = null, onSubmit, onClose }) {
  const isEdit = Boolean(cinema);
  const idPrefix = useId();
  const pendingRef = useRef(false);

  const isCityRequired = !isEdit || hasCinemaFieldValue(cinema?.city);
  const isAddressRequired = !isEdit || hasCinemaFieldValue(cinema?.address);
  const hasExistingPhone = isEdit && hasCinemaFieldValue(cinema?.phone);

  const formSchema = useMemo(
    () => (isEdit ? createCinemaEditFormSchema(cinema) : cinemaCreateFormSchema),
    [isEdit, cinema],
  );

  const form = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: toFormValues(cinema),
  });

  useEffect(() => {
    if (open) {
      pendingRef.current = false;
      form.reset(toFormValues(cinema));
    }
  }, [open, cinema, form]);

  const { errors, isDirty, isSubmitting } = form.formState;

  const handleFormSubmit = form.handleSubmit(async (values) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    form.clearErrors('root');

    try {
      const payload = isEdit
        ? buildUpdateCinemaPayload(values, cinema)
        : buildCreateCinemaPayload(values);

      if (isEdit && !payload) {
        form.setError('root.server', {
          type: 'manual',
          message: 'Chưa có thay đổi nào để lưu.',
        });
        return;
      }

      await onSubmit(payload);
    } catch (error) {
      applyApiFormError(error, form, CINEMA_FIELD_NAMES);
    } finally {
      pendingRef.current = false;
    }
  });

  const nameId = `${idPrefix}-name`;
  const cityId = `${idPrefix}-city`;
  const addressId = `${idPrefix}-address`;
  const phoneId = `${idPrefix}-phone`;
  const showMissingCityHint = isEdit && !isCityRequired;
  const showMissingAddressHint = isEdit && !isAddressRequired;

  return (
    <AdminDialog
      open={open}
      title={isEdit ? 'Chỉnh sửa cụm rạp' : 'Thêm cụm rạp'}
      description={
        isEdit
          ? 'Cập nhật thông tin cụm rạp hiển thị trong hệ thống quản trị và lịch chiếu.'
          : 'Tạo cụm rạp mới để cấu hình phòng chiếu, sơ đồ ghế và bảng giá.'
      }
      isDirty={isDirty}
      isBusy={isSubmitting}
      onClose={onClose}
    >
      {({ requestClose }) => (
        <form onSubmit={handleFormSubmit} noValidate className="space-y-4">
          <fieldset disabled={isSubmitting} className="grid min-w-0 gap-4 disabled:opacity-75">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor={nameId} className="block text-sm font-medium text-foreground">
                  Tên cụm rạp <span className="text-destructive">*</span>
                </label>
                <input
                  id={nameId}
                  type="text"
                  placeholder="Ví dụ: Lumia Quận 1"
                  {...form.register('name')}
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={describeField(nameId, { hasError: Boolean(errors.name) })}
                  className={ADMIN_INPUT_CLASS}
                />
                {errors.name ? (
                  <p id={`${nameId}-error`} role="alert" className="text-xs text-destructive">
                    {errors.name.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label htmlFor={cityId} className="block text-sm font-medium text-foreground">
                  Thành phố {isCityRequired ? <span className="text-destructive">*</span> : null}
                </label>
                <input
                  id={cityId}
                  type="text"
                  placeholder="Ví dụ: TP. Hồ Chí Minh"
                  {...form.register('city')}
                  aria-invalid={Boolean(errors.city)}
                  aria-describedby={describeField(cityId, {
                    hasHint: showMissingCityHint,
                    hasError: Boolean(errors.city),
                  })}
                  className={ADMIN_INPUT_CLASS}
                />
                {showMissingCityHint ? (
                  <p id={`${cityId}-hint`} className="text-xs text-muted-foreground">
                    Chưa có thành phố. Có thể để trống nếu chưa cần cập nhật.
                  </p>
                ) : null}
                {errors.city ? (
                  <p id={`${cityId}-error`} role="alert" className="text-xs text-destructive">
                    {errors.city.message}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={addressId} className="block text-sm font-medium text-foreground">
                Địa chỉ {isAddressRequired ? <span className="text-destructive">*</span> : null}
              </label>
              <input
                id={addressId}
                type="text"
                placeholder="Số nhà, tên đường, phường/xã, quận/huyện"
                {...form.register('address')}
                aria-invalid={Boolean(errors.address)}
                aria-describedby={describeField(addressId, {
                  hasHint: showMissingAddressHint,
                  hasError: Boolean(errors.address),
                })}
                className={ADMIN_INPUT_CLASS}
              />
              {showMissingAddressHint ? (
                <p id={`${addressId}-hint`} className="text-xs text-muted-foreground">
                  Chưa có địa chỉ. Có thể để trống nếu chưa cần cập nhật.
                </p>
              ) : null}
              {errors.address ? (
                <p id={`${addressId}-error`} role="alert" className="text-xs text-destructive">
                  {errors.address.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor={phoneId} className="block text-sm font-medium text-foreground">
                Số điện thoại
              </label>
              <input
                id={phoneId}
                type="tel"
                placeholder="Ví dụ: 028 3822 1234"
                {...form.register('phone')}
                aria-invalid={Boolean(errors.phone)}
                aria-describedby={describeField(phoneId, {
                  hasHint: true,
                  hasError: Boolean(errors.phone),
                })}
                className={ADMIN_INPUT_CLASS}
              />
              <p id={`${phoneId}-hint`} className="text-xs text-muted-foreground">
                {hasExistingPhone
                  ? 'Để trống sẽ giữ nguyên số điện thoại hiện tại.'
                  : 'Không bắt buộc.'}
              </p>
              {errors.phone ? (
                <p id={`${phoneId}-error`} role="alert" className="text-xs text-destructive">
                  {errors.phone.message}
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
                'Tạo cụm rạp'
              )}
            </Button>
          </div>
        </form>
      )}
    </AdminDialog>
  );
}
