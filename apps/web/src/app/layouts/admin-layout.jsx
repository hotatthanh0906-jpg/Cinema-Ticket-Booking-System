import { Link, NavLink, Outlet } from 'react-router';
import { Button } from '@/components/ui/button';
import BrandLogo from '@/components/brand-logo';
import ThemeToggle from '@/components/theme-toggle';
import AccountNavigation from '@/features/auth/account-navigation';
import RequireRole from '@/features/auth/require-role';
import { useAuth } from '@/features/auth/use-auth';
import { ADMIN_NAV_ITEMS, ADMIN_ROLES } from '@/features/admin/admin-navigation';

export default function AdminLayout() {
  return (
    <RequireRole roles={ADMIN_ROLES}>
      <AdminShell />
    </RequireRole>
  );
}

function AdminShell() {
  const { user } = useAuth();
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <a
        href="#admin-content"
        className="sr-only rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only"
      >
        Đến nội dung quản trị
      </a>

      <header className="border-b border-border">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <BrandLogo />
            <span className="text-sm font-medium text-muted-foreground">Quản trị</span>
          </div>

          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
            <ThemeToggle />
            <Button asChild variant="outline">
              <Link to="/">Về trang khách hàng</Link>
            </Button>
            <AccountNavigation />
          </div>
        </div>
      </header>

      <div className="grid flex-1 grid-rows-[auto_1fr] md:grid-cols-[14rem_minmax(0,1fr)] md:grid-rows-1">
        <aside className="border-b border-border p-4 md:border-r md:border-b-0">
          <nav aria-label="Điều hướng quản trị" className="flex flex-wrap gap-2 md:flex-col">
            {ADMIN_NAV_ITEMS.filter((item) => item.roles.includes(user.role)).map(
              ({ to, label, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-[current=page]:bg-muted aria-[current=page]:text-foreground"
                >
                  {label}
                </NavLink>
              ),
            )}
          </nav>
        </aside>

        <main id="admin-content" tabIndex={-1} className="min-w-0 px-4 py-8 sm:px-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
