import { useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function ThemeToggle() {
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains('dark'));

  function toggleTheme() {
    const nextIsDark = !document.documentElement.classList.contains('dark');
    const scheme = nextIsDark ? 'dark' : 'light';
    document.documentElement.classList.toggle('dark', nextIsDark);
    document.documentElement.style.colorScheme = scheme;
    document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', scheme);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', nextIsDark ? '#0b0b0b' : '#ffffff');
    setIsDark(nextIsDark);
  }

  return (
    <Button type="button" variant="outline" onClick={toggleTheme}>
      {isDark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
      {isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
    </Button>
  );
}
