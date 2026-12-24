import { Link, useLocation, useNavigate } from 'react-router';
import { loginBodySchema } from '@cinema/shared/auth';
import AccountForm from './account-form';
import AuthShell from './auth-shell';
import { authApi } from './auth-api';
import { safeReturnPath } from './form-utils';

export function Component() {
  const navigate = useNavigate();
  const { state } = useLocation();
  return (
    <AuthShell
      title="Đăng nhập"
      description="Đăng nhập để quản lý hồ sơ và xem lịch sử đặt vé của bạn."
    >
      {typeof state?.notice === 'string' && <p role="status">{state.notice}</p>}
      <AccountForm
        schema={loginBodySchema}
        submitLabel="Đăng nhập"
        action={authApi.login}
        fields={[
          { name: 'email', label: 'Email', type: 'email', autoComplete: 'username' },
          {
            name: 'password',
            label: 'Mật khẩu',
            type: 'password',
            autoComplete: 'current-password',
          },
        ]}
        onSuccess={(payload) => {
          const role = payload.data.user.role;
          const fallback =
            role === 'customer' ? '/me' : role === 'staff' ? '/admin/check-in' : '/admin';
          navigate(safeReturnPath(state?.from, fallback), { replace: true });
        }}
      />
      <div className="flex flex-wrap justify-between gap-3 text-sm">
        <Link className="underline underline-offset-4" to="/forgot-password">
          Quên mật khẩu?
        </Link>
        <Link className="underline underline-offset-4" to="/register">
          Tạo tài khoản
        </Link>
      </div>
      <Link className="text-sm underline underline-offset-4" to="/verify-email">
        Gửi lại email xác thực
      </Link>
    </AuthShell>
  );
}
