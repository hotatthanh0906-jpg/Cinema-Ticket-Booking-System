import { useEffect, useId, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, ChevronDown, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ADMIN_INPUT_CLASS, AdminDialog, GOLD_CTA_CLASS } from './admin-dialog.jsx';
import {
  ROOM_STATUS_OPTIONS,
  applyApiFormError,
  buildCreateRoomPayload,
  buildUpdateRoomPayload,
  createRoomSchema,
  roomEditFormSchema,
} from './cinema-admin-api.js';

const CREATE_FIELDS = ['name'];
const EDIT_FIELDS = ['name', 'status'];

function toFormValues(room) {
  if (!room) {
    return { name: '' };
  }
  return {
    name: room.name ?? '',
    status: room.status ?? 'active',
  };
}

export function RoomFormDialog({ open, room = null, cinemaName, onSubmit, onClose }) {
  const isEdit = Boolean(room);
  const idPrefix = useId();
  const pendingRef = useRef(false);

  const form = useForm({
    resolver: zodResolver(isEdit ? roomEditFormSchema : createRoomSchema),
    defaultValues: toFormValues(room),
  });

  useEffect(() => {
    if (open) {
      pendingRef.current = false;
      form.reset(toFormValues(room));
    }
  }, [open, room, form]);

  const { errors, isDirty, isSubmitting } = form.formState;

  const handleFormSubmit = form.handleSubmit(async (values) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    form.clearErrors('root');

    try {
      const payload = isEdit
        ? buildUpdateRoomPayload(values, room)
        : buildCreateRoomPayload(values);
      await onSubmit(payload);
    } catch (error) {
      applyApiFormError(error, form, isEdit ? EDIT_FIELDS : CREATE_FIELDS);
    } finally {
      pendingRef.current = false;
    }
  });

  const nameId = `${idPrefix}-name`;
  const statusId = `${idPrefix}-status`;

  return (
    <AdminDialog
      open={open}
      title={isEdit ? 'Chỉnh sửa phòng chiếu' : 'Thêm phòng chiếu'}
      description={
        isEdit
          ? 'Cập nhật tên hoặc trạng thái vận hành của phòng chiếu.'
          : cinemaName
            ? `Phòng mới sẽ thuộc cụm rạp ${cinemaName} và mặc định đang hoạt động.`
            : 'Phòng mới mặc định ở trạng thái đang hoạt động.'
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
                Tên phòng <span className="text-destructive">*</span>
              </label>
              <input
                id={nameId}
                type="text"
                placeholder="Ví dụ: Phòng 1 - IMAX"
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

            {isEdit ? (
              <div className="space-y-1.5">
                <label htmlFor={statusId} className="block text-sm font-medium text-foreground">
                  Trạng thái <span className="text-destructive">*</span>
                </label>
                <div className="relative">
                  <select
                    id={statusId}
                    {...form.register('status')}
                    aria-invalid={Boolean(errors.status)}
                    aria-describedby={errors.status ? `${statusId}-error` : undefined}
                    className={`${ADMIN_INPUT_CLASS} appearance-none pr-9`}
                  >
                    {ROOM_STATUS_OPTIONS.map((option) => (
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
                {errors.status ? (
                  <p id={`${statusId}-error`} role="alert" className="text-xs text-destructive">
                    {errors.status.message}
                  </p>
                ) : null}
              </div>
            ) : null}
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
                'Tạo phòng'
              )}
            </Button>
          </div>
        </form>
      )}
    </AdminDialog>
  );
}
