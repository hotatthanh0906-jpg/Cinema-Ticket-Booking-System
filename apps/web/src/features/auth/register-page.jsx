import { useState } from 'react';
import { Link } from 'react-router';
import { registerBodySchema } from '@cinema/shared/auth';
import AccountForm from './account-form';
import AuthShell from './auth-shell';
import ResendVerificationForm from './resend-verification-form';
import { authApi } from './auth-api';

export function Component() {
  const [registered, setRegistered] = useState(null);
  return (
    <AuthShell
      title="Đăng ký"
      description="Tạo tài khoản miễn phí và xác thực email trước khi đăng nhập."
    >
      {registered ? (
        <>
          <p role="status">
            Đăng ký thành công. Vui lòng kiểm tra hộp thư {registered.email} để xác thực tài khoản.
          </p>
          <ResendVerificationForm email={registered.email} />
        </>
      ) : (
        <AccountForm
          schema={registerBodySchema}
          action={authApi.register}
          onSuccess={(payload) => setRegistered(payload.data)}
          submitLabel="Đăng ký"
          fields={[
            { name: 'fullName', label: 'Họ và tên', autoComplete: 'name' },
            { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' },
            {
              name: 'phone',
              label: 'Số điện thoại (không bắt buộc)',
              type: 'tel',
              autoComplete: 'tel',
            },
            {
              name: 'password',
              label: 'Mật khẩu',
              type: 'password',
              autoComplete: 'new-password',
              hint: 'Ít nhất 8 ký tự, có chữ và số; tối đa 72 byte UTF-8.',
            },
          ]}
        />
      )}
      <Link className="text-sm underline underline-offset-4" to="/login">
        Đã có tài khoản? Đăng nhập
      </Link>
    </AuthShell>
  );
}
