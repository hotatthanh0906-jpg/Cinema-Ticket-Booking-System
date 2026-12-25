import { Link } from 'react-router';
import darkLogo from '@/assets/images/logo/lumia_logo_dark.png';
import lightLogo from '@/assets/images/logo/lumia_logo_light.png';
import { useTheme } from '@/lib/use-theme';

export default function BrandLogo() {
  const theme = useTheme();
  return (
    <Link
      to="/"
      aria-label="Lumia — Trang chủ"
      className="inline-flex min-h-11 w-40 shrink-0 items-center rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring sm:w-48"
    >
      <img
        src={theme === 'dark' ? darkLogo : lightLogo}
        alt="Lumia"
        width={1957}
        height={480}
        className="block h-auto w-full"
      />
    </Link>
  );
}
