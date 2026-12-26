import { afterEach, beforeEach, expect, it } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import userEvent from '@testing-library/user-event';
import ThemeToggle from '@/components/theme-toggle';
import BrandLogo from '@/components/brand-logo';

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

it('icon-only dropdown switches dark/light, updates logo and preserves browser colors', async () => {
  const user = userEvent.setup();
  const scheme = document.createElement('meta');
  scheme.name = 'color-scheme';
  scheme.content = 'dark';
  const theme = document.createElement('meta');
  theme.name = 'theme-color';
  theme.content = '#0b0b0b';
  document.head.append(scheme, theme);
  try {
    render(
      <MemoryRouter>
        <BrandLogo />
        <ThemeToggle />
      </MemoryRouter>,
    );
    const trigger = screen.getByRole('button', { name: 'Chọn giao diện' });
    expect(trigger.textContent).toBe('');
    expect(screen.getByRole('img', { name: 'Lumia' }).getAttribute('src')).toContain(
      'lumia_logo_dark.png',
    );
    await user.click(trigger);
    expect(screen.getByRole('menuitemradio', { name: 'Tối' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await user.click(screen.getByRole('menuitemradio', { name: 'Sáng' }));
    expect(document.documentElement).not.toHaveClass('dark');
    expect(document.documentElement).toHaveClass('test-class');
    expect(document.documentElement.style.colorScheme).toBe('light');
    expect(scheme.content).toBe('light');
    expect(theme.content).toBe('#ffffff');
    expect(screen.getByRole('img', { name: 'Lumia' }).getAttribute('src')).toContain(
      'lumia_logo_light.png',
    );
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());

    await user.click(trigger);
    expect(screen.getByRole('menuitemradio', { name: 'Sáng' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await user.click(screen.getByRole('menuitemradio', { name: 'Tối' }));
    expect(document.documentElement).toHaveClass('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(scheme.content).toBe('dark');
    expect(theme.content).toBe('#0b0b0b');
    expect(screen.getByRole('img', { name: 'Lumia' }).getAttribute('src')).toContain(
      'lumia_logo_dark.png',
    );
  } finally {
    scheme.remove();
    theme.remove();
  }
});

it('reads the current document theme when a layout mounts again, without requiring metadata', async () => {
  document.documentElement.classList.remove('dark');
  render(<ThemeToggle />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Chọn giao diện' }));
  expect(screen.getByRole('menuitemradio', { name: 'Sáng' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await user.click(screen.getByRole('menuitemradio', { name: 'Tối' }));
  expect(document.documentElement).toHaveClass('dark');
});

it('menu supports keyboard selection and Escape returns focus to the icon button', async () => {
  const user = userEvent.setup();
  render(<ThemeToggle />);
  const trigger = screen.getByRole('button', { name: 'Chọn giao diện' });
  trigger.focus();
  await user.keyboard('{ArrowDown}');
  const light = screen.getByRole('menuitemradio', { name: 'Sáng' });
  await waitFor(() => expect(light).toHaveFocus());
  await user.keyboard('{Enter}');
  expect(document.documentElement).not.toHaveClass('dark');
  await user.keyboard('{ArrowDown}{Escape}');
  await waitFor(() => expect(trigger).toHaveFocus());
});

it('logo observes an external theme change without layout remount', async () => {
  render(
    <MemoryRouter>
      <BrandLogo />
    </MemoryRouter>,
  );
  await act(async () => document.documentElement.classList.remove('dark'));
  expect(screen.getByRole('img', { name: 'Lumia' }).getAttribute('src')).toContain(
    'lumia_logo_light.png',
  );
});
