import { useEffect, useId, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatVnd } from '@/lib/format';
import { ADMIN_INPUT_CLASS, AdminDialog, GOLD_CTA_CLASS } from '../cinemas/admin-dialog.jsx';
import {
  applyApiFormError,
  buildCreateComboPayload,
  buildUpdateComboPayload,
  comboFormSchema,
  normalizeNullableText,
  parseVndPreview,
} from './pricing-admin-api.js';

const COMBO_FIELDS = ['name', 'price', 'description', 'imageUrl'];

function toFormValues(combo) {
  return {
    name: combo?.name ?? '',
    price: Number.isSafeInteger(combo?.price) ? String(combo.price) : '',
    description: combo?.description ?? '',
    imageUrl: combo?.imageUrl ?? '',
  };
}

function describeField(fieldId, { hasHint = false, hasError = false } = {}) {
  const ids = [];
  if (hasHint) ids.push(`${fieldId}-hint`);
  if (hasError) ids.push(`${fieldId}-error`);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

export function ComboFormDialog({ open, combo = null, onSubmit, onClose }) {
  const isEdit = Boolean(combo);
  const idPrefix = useId();
  const pendingRef = useRef(false);

  const hasExistingDescription = Boolean(normalizeNullableText(combo?.description));
  const hasExistingImageUrl = Boolean(normalizeNullableText(combo?.imageUrl));

  const form = useForm({
    resolver: zodResolver(comboFormSchema),
    defaultValues: toFormValues(combo),
  });

  useEffect(() => {
    if (open) {
      pendingRef.current = false;
      form.reset(toFormValues(combo));
    }
  }, [open, combo, form]);

  const { errors, isDirty, isSubmitting } = form.formState;
  const priceInput = form.watch('price');
  const pricePreview = parseVndPreview(priceInput);

  const handleFormSubmit = form.handleSubmit(async (values) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    form.clearErrors('root');

    try {
      const payload = isEdit
        ? buildUpdateComboPayload(values, combo)
        : buildCreateComboPayload(values);

      if (isEdit && !payload) {
        form.setError('root.server', {
          type: 'manual',
          message: 'Chưa có thay đổi nào để lưu.',
        });
        return;
      }

      await onSubmit(payload);
    } catch (error) {
      applyApiFormError(error, form, COMBO_FIELDS);
    } finally {
      pendingRef.current = false;
    }
  });

  const nameId = `${idPrefix}-name`;
  const priceId = `${idPrefix}-price`;
  const descriptionId = `${idPrefix}-description`;
  const imageUrlId = `${idPrefix}-image-url`;

  return (
    <AdminDialog
      open={open}
      title={isEdit ? 'Chỉnh sửa combo' : 'Thêm combo'}
      description={
        isEdit
          ? 'Cập nhật tên, giá bán, mô tả hoặc hình ảnh combo bắp nước.'
          : 'Combo mới sẽ được mở bán ngay sau khi tạo.'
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
                  Tên combo <span className="text-destructive">*</span>
                </label>
                <input
                  id={nameId}
                  type="text"
                  placeholder="Ví dụ: Combo Đôi Lumia"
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
                <label htmlFor={priceId} className="block text-sm font-medium text-foreground">
                  Giá combo (VND) <span className="text-destructive">*</span>
                </label>
                <input
                  id={priceId}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="Ví dụ: 129000"
                  {...form.register('price')}
                  aria-invalid={Boolean(errors.price)}
                  aria-describedby={describeField(priceId, {
                    hasHint: true,
                    hasError: Boolean(errors.price),
                  })}
                  className={`${ADMIN_INPUT_CLASS} tabular-nums`}
                />
                <p id={`${priceId}-hint`} className="text-xs text-muted-foreground">
                  {pricePreview !== null
                    ? `Hiển thị: ${formatVnd(pricePreview)}`
                    : 'Nhập số nguyên không âm (VND).'}
                </p>
                {errors.price ? (
                  <p id={`${priceId}-error`} role="alert" className="text-xs text-destructive">
                    {errors.price.message}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={descriptionId} className="block text-sm font-medium text-foreground">
                Mô tả
              </label>
              <textarea
                id={descriptionId}
                rows={3}
                placeholder="Ví dụ: 1 bắp lớn vị tùy chọn và 2 nước ngọt cỡ lớn"
                {...form.register('description')}
                aria-invalid={Boolean(errors.description)}
                aria-describedby={describeField(descriptionId, {
                  hasHint: true,
                  hasError: Boolean(errors.description),
                })}
                className="min-h-20 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive/30"
              />
              <p id={`${descriptionId}-hint`} className="text-xs text-muted-foreground">
                {isEdit && hasExistingDescription
                  ? 'Không bắt buộc. Xóa hết nội dung để gỡ mô tả hiện tại.'
                  : 'Không bắt buộc.'}
              </p>
              {errors.description ? (
                <p id={`${descriptionId}-error`} role="alert" className="text-xs text-destructive">
                  {errors.description.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor={imageUrlId} className="block text-sm font-medium text-foreground">
                Đường dẫn hình ảnh
              </label>
              <input
                id={imageUrlId}
                type="text"
                placeholder="https://... hoặc /catalog/combo.webp"
                {...form.register('imageUrl')}
                aria-invalid={Boolean(errors.imageUrl)}
                aria-describedby={describeField(imageUrlId, {
                  hasHint: true,
                  hasError: Boolean(errors.imageUrl),
                })}
                className={ADMIN_INPUT_CLASS}
              />
              <p id={`${imageUrlId}-hint`} className="text-xs text-muted-foreground">
                {isEdit && hasExistingImageUrl
                  ? 'URL HTTP(S) hoặc đường dẫn bắt đầu bằng /. Xóa trống để gỡ ảnh.'
                  : 'Không bắt buộc. Chấp nhận URL HTTP(S) hoặc đường dẫn bắt đầu bằng /.'}
              </p>
              {errors.imageUrl ? (
                <p id={`${imageUrlId}-error`} role="alert" className="text-xs text-destructive">
                  {errors.imageUrl.message}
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
                'Tạo combo'
              )}
            </Button>
          </div>
        </form>
      )}
    </AdminDialog>
  );
}
