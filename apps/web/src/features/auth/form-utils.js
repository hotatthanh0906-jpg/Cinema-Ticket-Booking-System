import { ApiError } from '@/lib/api-error';

export function applyFormError(error, form, fieldNames) {
  if (error?.name === 'AbortError') return;
  if (error instanceof ApiError && error.status === 422) {
    for (const detail of error.details) {
      const name = detail.field?.replace(/^body\./, '');
      if (fieldNames.includes(name)) {
        form.setError(name, { type: 'server', message: detail.message });
      }
    }
  }
  form.setError('root.server', {
    type: 'server',
    message:
      error instanceof ApiError ? error.message : 'Không thể thực hiện yêu cầu. Vui lòng thử lại.',
  });
}

export function safeReturnPath(value, fallback = '/me') {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('\\')
  )
    return fallback;
  const base = 'https://cinema.example.test';
  try {
    const url = new URL(value, base);
    if (
      url.origin !== base ||
      url.pathname.startsWith('//') ||
      ['/login', '/register'].includes(url.pathname)
    )
      return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
