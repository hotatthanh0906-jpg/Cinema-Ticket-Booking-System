import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-error';
import { authApi } from './auth-api';
import { useAuth } from './use-auth';

export default function AccountNavigation() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  if (auth.recoveryError || auth.isPending)
    return (
      <span role="status" className="text-sm text-muted-foreground">
        Đang kiểm tra tài khoản…
      </span>
    );
  if (!auth.isAuthenticated)
    return (
      <Button asChild variant="outline">
        <Link to="/login">Đăng nhập</Link>
      </Button>
    );
  async function logout() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await authApi.logout();
      // apiFetch already clears the token, syncs tabs and triggers App's cache reset.
      navigate('/login', { replace: true });
    } catch (cause) {
      if (cause?.name !== 'AbortError')
        setError(
          cause instanceof ApiError ? cause.message : 'Không thể đăng xuất. Vui lòng thử lại.',
        );
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      {auth.user?.role === 'customer' ? (
        <Link className="text-sm underline underline-offset-4" to="/me">
          {auth.user.fullName}
        </Link>
      ) : (
        <span className="text-sm">{auth.user?.fullName ?? 'Tài khoản'}</span>
      )}
      <Button variant="outline" disabled={pending} onClick={logout}>
        {pending ? 'Đang đăng xuất…' : 'Đăng xuất'}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
