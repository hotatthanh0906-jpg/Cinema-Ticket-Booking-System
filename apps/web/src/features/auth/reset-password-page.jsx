import { Link, useNavigate, useSearchParams } from 'react-router';
import AccountForm from './account-form';
import AuthShell from './auth-shell';
import { authApi } from './auth-api';
import { resetPasswordFormSchema } from './password-schema';

export function Component() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  return <Reset key={token} token={token} />;
}

function Reset({ token }) {
  const navigate = useNavigate();
  return (
    <AuthShell title="Đặt lại mật khẩu" description="Chọn mật khẩu mới cho tài khoản của bạn.">
      {token ? (
        <AccountForm
          schema={resetPasswordFormSchema}
          action={authApi.resetPassword}
          onSuccess={() =>
            navigate('/login', {
              replace: true,
              state: {
                notice: 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.',
              },
            })
          }
          defaultValues={{ token }}
          submitLabel="Lưu mật khẩu mới"
          fields={[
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
      ) : (
        <p role="alert">Đường dẫn thiếu mã đặt lại mật khẩu. Vui lòng yêu cầu đường dẫn mới.</p>
      )}
      <Link className="text-sm underline underline-offset-4" to="/login">
        Đăng nhập
      </Link>
      <Link className="text-sm underline underline-offset-4" to="/forgot-password">
        Yêu cầu đường dẫn mới
      </Link>
    </AuthShell>
  );
}
