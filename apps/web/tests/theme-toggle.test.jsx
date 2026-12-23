import { afterEach, beforeEach, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ThemeToggle from '@/components/theme-toggle';

let originalClass;
let originalColorScheme;

beforeEach(() => {
  originalClass = document.documentElement.className;
  originalColorScheme = document.documentElement.style.colorScheme;
  document.documentElement.className = 'dark test-class';
});

afterEach(() => {
  document.documentElement.className = originalClass;
  document.documentElement.style.colorScheme = originalColorScheme;
});

it('switches dark to light and back while preserving unrelated classes and browser colors', async () => {
  const user = userEvent.setup();
  const scheme = document.createElement('meta');
  scheme.name = 'color-scheme';
  scheme.content = 'dark';
  const theme = document.createElement('meta');
  theme.name = 'theme-color';
  theme.content = '#0b0b0b';
  document.head.append(scheme, theme);
  try {
    render(<ThemeToggle />);
    await user.click(screen.getByRole('button', { name: 'Chuyển sang giao diện sáng' }));
    expect(document.documentElement).not.toHaveClass('dark');
    expect(document.documentElement).toHaveClass('test-class');
    expect(document.documentElement.style.colorScheme).toBe('light');
    expect(scheme.content).toBe('light');
    expect(theme.content).toBe('#ffffff');

    await user.click(screen.getByRole('button', { name: 'Chuyển sang giao diện tối' }));
    expect(document.documentElement).toHaveClass('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(scheme.content).toBe('dark');
    expect(theme.content).toBe('#0b0b0b');
  } finally {
    scheme.remove();
    theme.remove();
  }
});

it('reads the current document theme when a layout mounts again, without requiring metadata', async () => {
  document.documentElement.classList.remove('dark');
  render(<ThemeToggle />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Chuyển sang giao diện tối' }));
  expect(document.documentElement).toHaveClass('dark');
});
