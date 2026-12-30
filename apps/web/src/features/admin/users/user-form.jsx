import { useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Dialog } from 'radix-ui';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import {
  createUserBodySchema,
  updateUserBodySchema,
  userRoleSchema,
  userStatusSchema,
} from '@cinema/shared/users';
import { Button } from '@/components/ui/button';
import { applyFormError } from '@/features/auth/form-utils';
import { usersApi } from './users-api';

export const ROLE_LABELS = {
  customer: 'Khách hàng',
  staff: 'Nhân viên',
  manager: 'Quản lý rạp',
  admin: 'Quản trị viên',
};
export const STATUS_LABELS = {
  pending_verification: 'Chưa xác thực',
  active: 'Hoạt động',
  locked: 'Đã khóa',
};
const needsCinema = (role) => ['staff', 'manager'].includes(role);
const editSchema = z
  .object({
    role: userRoleSchema,
    status: userStatusSchema,
    cinemaId: z.union([z.uuid(), z.literal('')]).transform((value) => value || null),
  })
  .superRefine((value, context) => {
    if (needsCinema(value.role) && !value.cinemaId)
      context.addIssue({ code: 'custom', path: ['cinemaId'], message: 'Vui lòng chọn cụm rạp' });
  });
const inputClass = 'min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2';

export default function UserForm({ user, onSave, onDelete, onClose }) {
  const returnFocus = useRef(document.activeElement);
  const editing = Boolean(user);
  const form = useForm({
    resolver: zodResolver(editing ? editSchema : createUserBodySchema),
    defaultValues: editing
      ? { role: user.role, status: user.status, cinemaId: user.cinemaId ?? '' }
      : { email: '', fullName: '', password: '', role: 'staff', cinemaId: '' },
  });
  const role = useWatch({ control: form.control, name: 'role' });
  const cinemas = useQuery({
    queryKey: ['admin-users', 'cinemas'],
    queryFn: ({ signal }) => usersApi.cinemas({ signal }),
    staleTime: 60_000,
  });
  const pending = useRef(false);
  const [isDeleting, setDeleting] = useState(false);
  const { errors, isSubmitting } = form.formState;
  const busy = isSubmitting || isDeleting;
  function isStatusAllowed(status) {
    if (status === user?.status || status === 'locked') return true;
    if (status === 'active') return user?.emailVerifiedAt != null;
    return (
      user?.emailVerifiedAt === null && ['locked', 'pending_verification'].includes(user.status)
    );
  }
  const submit = form.handleSubmit(async (values) => {
    if (pending.current) return;
    pending.current = true;
    form.clearErrors('root');
    try {
      let input = values;
      if (editing) {
        if (!isStatusAllowed(values.status)) {
          form.setError('status', { message: 'Trạng thái không phù hợp với xác thực email.' });
          return;
        }
        input = {};
        if (values.role !== user.role) input.role = values.role;
        if ((values.cinemaId ?? null) !== (user.cinemaId ?? null)) input.cinemaId = values.cinemaId;
        if (values.status !== user.status) input.status = values.status;
        if (!Object.keys(input).length) {
          form.setError('root.server', { message: 'Chưa có thay đổi để lưu.' });
          return;
        }
        input = updateUserBodySchema.parse(input);
        if (!window.confirm(`Lưu thay đổi quyền hoặc trạng thái của ${user.email}?`)) return;
      }
      await onSave(input);
    } catch (error) {
      applyFormError(error, form, ['email', 'fullName', 'password', 'role', 'cinemaId', 'status']);
      if (error.code === 'EMAIL_TAKEN') form.setError('email', { message: error.message });
    } finally {
      pending.current = false;
    }
  });
  async function deleteAccount() {
    if (pending.current || !editing || !onDelete) return;
    form.clearErrors('root');
    if (!window.confirm(`Xóa tài khoản ${user.email}? Thao tác này không thể khôi phục.`)) return;
    pending.current = true;
    setDeleting(true);
    try {
      await onDelete();
    } catch (error) {
      applyFormError(error, form, []);
    } finally {
      pending.current = false;
      setDeleting(false);
    }
  }
  function fieldError(name) {
    return errors[name] ? (
      <p id={`${name}-error`} role="alert" className="text-sm text-destructive">
        {errors[name].message}
      </p>
    ) : null;
  }
  const roleInput = form.register('role');
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !pending.current) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <Dialog.Content
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocus.current?.focus?.();
          }}
          className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-border bg-background p-5 shadow-xl"
        >
          <Dialog.Title className="text-xl font-bold">
            {editing ? 'Chỉnh sửa người dùng' : 'Tạo nhân sự'}
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-sm break-words text-muted-foreground">
            {editing ? user.email : 'Tạo tài khoản nhân viên hoặc quản lý và gắn cụm rạp.'}
          </Dialog.Description>
          <form onSubmit={submit} noValidate className="mt-5 grid gap-4">
            <fieldset disabled={busy} className="grid min-w-0 gap-4">
              {!editing &&
                [
                  ['fullName', 'Họ tên', 'text'],
                  ['email', 'Email', 'email'],
                  ['password', 'Mật khẩu', 'password'],
                ].map(([name, label, type]) => (
                  <div key={name} className="grid gap-2">
                    <label htmlFor={name}>{label}</label>
                    <input
                      id={name}
                      type={type}
                      autoComplete={
                        name === 'password'
                          ? 'new-password'
                          : name === 'fullName'
                            ? 'name'
                            : 'email'
                      }
                      className={inputClass}
                      {...form.register(name)}
                      aria-invalid={Boolean(errors[name])}
                      aria-describedby={errors[name] ? `${name}-error` : undefined}
                    />
                    {fieldError(name)}
                  </div>
                ))}
              <div className="grid gap-2">
                <label htmlFor="role">Vai trò</label>
                <select
                  id="role"
                  className={inputClass}
                  {...roleInput}
                  onChange={(event) => {
                    roleInput.onChange(event);
                    if (!needsCinema(event.target.value))
                      form.setValue('cinemaId', '', { shouldDirty: true });
                  }}
                >
                  {Object.entries(ROLE_LABELS)
                    .filter(([value]) => editing || needsCinema(value))
                    .map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                </select>
                {fieldError('role')}
              </div>
              {needsCinema(role) && (
                <div className="grid gap-2">
                  <label htmlFor="cinemaId">Cụm rạp</label>
                  <select
                    id="cinemaId"
                    className={inputClass}
                    {...form.register('cinemaId')}
                    disabled={cinemas.isPending || cinemas.isError}
                    aria-invalid={Boolean(errors.cinemaId)}
                    aria-describedby={errors.cinemaId ? 'cinemaId-error' : undefined}
                  >
                    <option value="">Chọn cụm rạp</option>
                    {user?.cinemaId &&
                      !cinemas.data?.some((cinema) => cinema.id === user.cinemaId) && (
                        <option value={user.cinemaId}>Cụm rạp hiện tại</option>
                      )}
                    {cinemas.data?.map((cinema) => (
                      <option key={cinema.id} value={cinema.id}>
                        {cinema.name}
                      </option>
                    ))}
                  </select>
                  {fieldError('cinemaId')}
                  {cinemas.isPending && <p role="status">Đang tải cụm rạp…</p>}
                  {cinemas.isError && (
                    <p role="alert">
                      Không thể tải cụm rạp.{' '}
                      <button type="button" className="underline" onClick={() => cinemas.refetch()}>
                        Thử lại
                      </button>
                    </p>
                  )}
                </div>
              )}
              {editing && (
                <div className="grid gap-2">
                  <label htmlFor="status">Trạng thái</label>
                  <select id="status" className={inputClass} {...form.register('status')}>
                    {Object.entries(STATUS_LABELS).map(([value, label]) => (
                      <option key={value} value={value} disabled={!isStatusAllowed(value)}>
                        {label}
                      </option>
                    ))}
                  </select>
                  {fieldError('status')}
                  {user.emailVerifiedAt === null && (
                    <p className="text-sm text-muted-foreground">
                      Tài khoản chưa xác thực email. Khi mở khóa, chọn Chưa xác thực.
                    </p>
                  )}
                </div>
              )}
              {import.meta.env.DEV && import.meta.env.VITE_ADMIN_CINEMAS_MOCK === '1' && (
                <p role="status" className="text-sm">
                  Đang dùng danh sách rạp mẫu ở development.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={busy}>
                  {isSubmitting ? 'Đang lưu…' : editing ? 'Lưu thay đổi' : 'Tạo nhân sự'}
                </Button>
                <Button type="button" variant="outline" onClick={onClose}>
                  Hủy
                </Button>
                {editing && onDelete && (
                  <Button type="button" variant="destructive" onClick={deleteAccount}>
                    {isDeleting ? 'Đang xóa…' : 'Xóa tài khoản'}
                  </Button>
                )}
              </div>
            </fieldset>
            {errors.root?.server && (
              <p role="alert" className="text-sm text-destructive">
                {errors.root.server.message}
              </p>
            )}
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
