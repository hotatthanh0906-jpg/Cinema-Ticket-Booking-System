import { Link } from 'react-router';
import { forgotPasswordBodySchema } from '@cinema/shared/auth';
import AccountForm from './account-form';
import AuthShell from './auth-shell';
import { authApi } from './auth-api';

export function Component() {
  return (
    <AuthShell title="Quên mật khẩu" description="Nhập email để nhận đường dẫn đặt lại mật khẩu.">
      <AccountForm
        schema={forgotPasswordBodySchema}
        action={authApi.forgotPassword}
        submitLabel="Gửi hướng dẫn"
        fields={[{ name: 'email', label: 'Email', type: 'email', autoComplete: 'email' }]}
        successMessage="Nếu email phù hợp với tài khoản, bạn sẽ nhận được hướng dẫn đặt lại mật khẩu."
      />
      <Link className="text-sm underline underline-offset-4" to="/login">
        Quay lại đăng nhập
      </Link>
    </AuthShell>
  );
}
