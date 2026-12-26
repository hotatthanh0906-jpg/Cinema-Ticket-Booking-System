import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { verifyEmailBodySchema } from '@cinema/shared/auth';
import AccountForm from './account-form';
import AuthShell from './auth-shell';
import ResendVerificationForm from './resend-verification-form';
import { authApi } from './auth-api';

export function Component() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  return <Verification key={token} token={token} />;
}

function Verification({ token }) {
  const [done, setDone] = useState(false);
  return (
    <AuthShell title="Xác thực email" description="Xác nhận email để bắt đầu sử dụng tài khoản.">
      {done ? (
        <p role="status">Email đã được xác thực. Bạn có thể đăng nhập.</p>
      ) : token ? (
        <AccountForm
          schema={verifyEmailBodySchema}
          defaultValues={{ token }}
          fields={[]}
          action={() => authApi.verifyEmail(token)}
          onSuccess={() => setDone(true)}
          submitLabel="Xác thực email"
        />
      ) : (
        <p>Hãy mở đường dẫn trong email xác thực, hoặc yêu cầu gửi lại bên dưới.</p>
      )}
      <Link className="text-sm underline underline-offset-4" to="/login">
        Đến trang đăng nhập
      </Link>
      {!done && <ResendVerificationForm />}
    </AuthShell>
  );
}
