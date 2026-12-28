import { Link, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/use-auth';
import { authApi } from '@/features/auth/auth-api';
import AccountForm from '@/features/auth/account-form';
import { changePasswordFormSchema } from '@/features/auth/password-schema';
import { accountApi } from './account-api';
import { updateProfileSchema } from './account-schema';

export function Component() {
  const auth = useAuth();
  const client = useQueryClient();
  const navigate = useNavigate();
  const user = auth.user;
  if (!user) return null;
  return (
    <section className="mx-auto grid max-w-3xl gap-8">
      <div>
        <h1 className="text-3xl font-bold">Hồ sơ cá nhân</h1>
        <p className="mt-2 text-muted-foreground">
          Quản lý thông tin liên hệ và bảo vệ tài khoản của bạn.
        </p>
      </div>
      <Link to="/me/bookings" className="w-fit underline underline-offset-4">
        Xem lịch sử đặt vé
      </Link>
      <section
        className="rounded-2xl border border-border bg-card p-5 sm:p-7"
        aria-label="Thông tin cá nhân"
      >
        <h2 className="mb-4 text-xl font-semibold">Thông tin cá nhân</h2>
        <p className="mb-6 break-all text-sm text-muted-foreground">Email: {user.email}</p>
        <AccountForm
          key={user.id}
          schema={updateProfileSchema}
          defaultValues={{ fullName: user.fullName, phone: user.phone ?? '' }}
          submitLabel="Lưu thông tin"
          action={accountApi.updateMe}
          onSuccess={(profile) => {
            client.setQueryData(['account', 'me', auth.version], profile);
          }}
          successMessage="Đã cập nhật hồ sơ."
          fields={[
            { name: 'fullName', label: 'Họ và tên', autoComplete: 'name' },
            {
              name: 'phone',
              label: 'Số điện thoại',
              type: 'tel',
              autoComplete: 'tel',
              hint: 'Để trống và lưu để xóa số điện thoại.',
            },
          ]}
        />
      </section>
      <section
        className="rounded-2xl border border-border bg-card p-5 sm:p-7"
        aria-label="Đổi mật khẩu"
      >
        <h2 className="mb-4 text-xl font-semibold">Đổi mật khẩu</h2>
        <p className="mb-6 text-sm text-muted-foreground">
          Sau khi đổi mật khẩu, bạn cần đăng nhập lại.
        </p>
        <AccountForm
          schema={changePasswordFormSchema}
          action={authApi.changePassword}
          onSuccess={() => navigate('/login', { replace: true })}
          submitLabel="Đổi mật khẩu"
          fields={[
            {
              name: 'currentPassword',
              label: 'Mật khẩu hiện tại',
              type: 'password',
              autoComplete: 'current-password',
            },
            {
              name: 'newPassword',
              label: 'Mật khẩu mới',
              type: 'password',
              autoComplete: 'new-password',
            },
            {
              name: 'confirmPassword',
              label: 'Nhập lại mật khẩu mới',
              type: 'password',
              autoComplete: 'new-password',
            },
          ]}
        />
      </section>
    </section>
  );
}
