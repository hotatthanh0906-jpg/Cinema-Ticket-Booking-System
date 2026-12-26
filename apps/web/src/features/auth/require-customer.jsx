import { Navigate, Outlet, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { useAuth } from './use-auth';

export default function RequireCustomer() {
  const auth = useAuth();
  const location = useLocation();
  if (auth.recoveryError)
    return (
      <section role="status" className="grid gap-4">
        <p>Cần khôi phục phiên để mở trang tài khoản. Vui lòng dùng nút Thử lại phía trên.</p>
      </section>
    );
  if (auth.isPending) return <p role="status">Đang tải tài khoản…</p>;
  if (!auth.isAuthenticated)
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (auth.error)
    return (
      <section className="grid gap-4">
        <p role="alert">Không thể tải hồ sơ. Vui lòng thử lại.</p>
        <Button className="w-fit" onClick={() => auth.refetch()}>
          Thử tải hồ sơ lại
        </Button>
      </section>
    );
  if (auth.user?.role !== 'customer')
    return (
      <section>
        <h1 className="text-2xl font-bold">Không có quyền truy cập</h1>
        <p className="mt-3">Trang này dành cho tài khoản khách hàng.</p>
      </section>
    );
  return <Outlet />;
}
