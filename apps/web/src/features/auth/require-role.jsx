import { Navigate, Outlet, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { useAuth } from './use-auth';

export default function RequireRole({
  roles,
  children,
  deniedMessage = 'Bạn không có quyền mở trang này.',
}) {
  const auth = useAuth();
  const location = useLocation();
  if (auth.recoveryError)
    return (
      <section role="status">
        <p>Cần khôi phục phiên để mở trang này. Vui lòng dùng nút Thử lại phía trên.</p>
      </section>
    );
  if (auth.isPending) return <p role="status">Đang tải tài khoản…</p>;
  if (!auth.isAuthenticated)
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname + location.search + location.hash }}
      />
    );
  if (auth.error)
    return (
      <section className="grid gap-4">
        <p role="alert">Không thể tải hồ sơ. Vui lòng thử lại.</p>
        <Button className="w-fit" onClick={() => auth.refetch()}>
          Thử tải hồ sơ lại
        </Button>
      </section>
    );
  // The profile comes from GET /users/me, never from client-controlled route state.
  if (!Array.isArray(roles) || !auth.user || !roles.includes(auth.user.role))
    return (
      <section>
        <h1 className="text-2xl font-bold">Không có quyền truy cập</h1>
        <p className="mt-3">{deniedMessage}</p>
      </section>
    );
  return children ?? <Outlet />;
}
