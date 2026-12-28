import { useEffect, useId, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ADMIN_INPUT_CLASS, AdminDialog, GOLD_CTA_CLASS } from '../cinemas/admin-dialog.jsx';
import {
  applyCatalogFormError,
  buildCreateGenrePayload,
  buildUpdateGenrePayload,
  genreFormSchema,
} from './movie-admin-api.js';

const GENRE_FIELD_NAMES = ['name'];

function toFormValues(genre) {
  return {
    name: genre?.name ?? '',
  };
}

export function GenreFormDialog({ open, genre = null, onSubmit, onClose }) {
  const isEdit = Boolean(genre);
  const idPrefix = useId();
  const pendingRef = useRef(false);

  const form = useForm({
    resolver: zodResolver(genreFormSchema),
    defaultValues: toFormValues(genre),
  });

  useEffect(() => {
    if (open) {
      pendingRef.current = false;
      form.reset(toFormValues(genre));
    }
  }, [open, genre, form]);

  const { errors, isDirty, isSubmitting } = form.formState;

  const handleFormSubmit = form.handleSubmit(async (values) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    form.clearErrors('root');

    try {
      const payload = isEdit
        ? buildUpdateGenrePayload(values, genre)
        : buildCreateGenrePayload(values);

      if (isEdit && !payload) {
        form.setError('root.server', {
          type: 'manual',
          message: 'Chưa có thay đổi nào để lưu.',
        });
        return;
      }

      await onSubmit(payload);
    } catch (error) {
      applyCatalogFormError(error, form, GENRE_FIELD_NAMES);
    } finally {
      pendingRef.current = false;
    }
  });

  const nameId = `${idPrefix}-name`;

  return (
    <AdminDialog
      open={open}
      title={isEdit ? 'Chỉnh sửa thể loại' : 'Thêm thể loại'}
      description={
        isEdit
          ? 'Đổi tên thể loại sẽ áp dụng cho tất cả phim đang gắn thể loại này.'
          : 'Tạo thể loại mới để phân loại và lọc danh mục phim.'
      }
      isDirty={isDirty}
      isBusy={isSubmitting}
      onClose={onClose}
      maxWidthClass="max-w-md"
    >
      {({ requestClose }) => (
        <form onSubmit={handleFormSubmit} noValidate className="space-y-4">
          <fieldset disabled={isSubmitting} className="grid min-w-0 gap-4 disabled:opacity-75">
            <div className="space-y-1.5">
              <label htmlFor={nameId} className="block text-sm font-medium text-foreground">
                Tên thể loại <span className="text-destructive">*</span>
              </label>
              <input
                id={nameId}
                type="text"
                placeholder="Ví dụ: Khoa học viễn tưởng"
                {...form.register('name')}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? `${nameId}-error` : undefined}
                className={ADMIN_INPUT_CLASS}
              />
              {errors.name ? (
                <p id={`${nameId}-error`} role="alert" className="text-xs text-destructive">
                  {errors.name.message}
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
                'Tạo thể loại'
              )}
            </Button>
          </div>
        </form>
      )}
    </AdminDialog>
  );
}
