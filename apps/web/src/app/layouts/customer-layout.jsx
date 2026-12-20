import { Link, NavLink, Outlet } from 'react-router';
import { Button } from '@/components/ui/button';

const NAVIGATION = [
  { to: '/movies', label: 'Phim' },
  { to: '/lookup', label: 'Tra cứu vé' },
];

export default function CustomerLayout() {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only"
      >
        Đến nội dung chính
      </a>

      <header className="border-b border-border">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-4 sm:px-6 md:flex-row md:items-center md:justify-between">
          <Link
            to="/"
            aria-label="Cinema — Trang chủ"
            className="w-fit text-2xl font-bold tracking-tight"
          >
            Cinema
          </Link>

          <nav
            aria-label="Điều hướng chính"
            className="flex flex-wrap items-center gap-2"
          >
            {NAVIGATION.map(({ to, label }) => (
              <NavLink
                key={to}
                to={to}
                className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-[current=page]:bg-muted aria-[current=page]:text-foreground"
              >
                {label}
              </NavLink>
            ))}

            <Button asChild variant="outline">
              <Link to="/login">Đăng nhập</Link>
            </Button>
          </nav>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6"
      >
        <Outlet />
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto max-w-7xl px-4 py-5 text-sm text-muted-foreground sm:px-6">
          Cinema — Hệ thống đặt vé xem phim.
        </div>
      </footer>
    </div>
  );
}