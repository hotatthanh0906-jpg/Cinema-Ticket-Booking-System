import { Link } from 'react-router';
import logo from '@/assets/images/logo/lumia_logo.png';

export default function BrandLogo() {
  return (
    <Link
      to="/"
      aria-label="Lumia — Trang chủ"
      className="inline-flex min-h-11 w-40 shrink-0 items-center rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring sm:w-48"
    >
      <img src={logo} alt="Lumia" width={1358} height={333} className="block h-auto w-full" />
    </Link>
  );
}
