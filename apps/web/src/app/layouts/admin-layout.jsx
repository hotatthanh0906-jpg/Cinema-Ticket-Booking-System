import { Link, NavLink, Outlet } from 'react-router';
import { Button } from '@/components/ui/button';
import BrandLogo from '@/components/brand-logo';
import ThemeToggle from '@/components/theme-toggle';

const ADMIN_NAVIGATION = [
  { to: '/admin', label: 'Tổng quan', end: true },
  { to: '/admin/cinemas', label: 'Cụm rạp' },
  { to: '/admin/movies', label: 'Phim' },
  { to: '/admin/pricing', label: 'Giá vé và combo' },
  { to: '/admin/showtimes', label: 'Suất chiếu' },
  { to: '/admin/bookings', label: 'Đặt chỗ' },
  { to: '/admin/users', label: 'Người dùng' },
  { to: '/admin/check-in', label: 'Soát vé' },
];

export default function AdminLayout() {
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

          <div className="flex flex-wrap items-center gap-2">
            <ThemeToggle />
            <Button asChild variant="outline">
              <Link to="/">Về trang khách hàng</Link>
            </Button>
          </div>
        </div>
      </header>

      <div className="grid flex-1 grid-rows-[auto_1fr] md:grid-cols-[14rem_minmax(0,1fr)] md:grid-rows-1">
        <aside className="border-b border-border p-4 md:border-r md:border-b-0">
          <nav aria-label="Điều hướng quản trị" className="flex flex-wrap gap-2 md:flex-col">
            {ADMIN_NAVIGATION.map(({ to, label, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-[current=page]:bg-muted aria-[current=page]:text-foreground"
              >
                {label}
              </NavLink>
            ))}
          </nav>
        </aside>

        <main id="admin-content" tabIndex={-1} className="min-w-0 px-4 py-8 sm:px-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
