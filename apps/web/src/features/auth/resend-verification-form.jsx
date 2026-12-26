import { resendVerificationBodySchema } from '@cinema/shared/auth';
import AccountForm from './account-form';
import { authApi } from './auth-api';

export default function ResendVerificationForm({ email = '' }) {
  return (
    <section aria-label="Gửi lại email xác thực" className="grid gap-4">
      <h2 className="text-lg font-semibold">Gửi lại email xác thực</h2>
      <AccountForm
        schema={resendVerificationBodySchema}
        action={authApi.resendVerification}
        defaultValues={{ email }}
        fields={[
          { name: 'email', label: 'Email nhận xác thực', type: 'email', autoComplete: 'email' },
        ]}
        submitLabel="Gửi lại email"
        successMessage="Nếu tài khoản đang chờ xác thực, email hướng dẫn sẽ được gửi. Vui lòng kiểm tra hộp thư."
      />
    </section>
  );
}
