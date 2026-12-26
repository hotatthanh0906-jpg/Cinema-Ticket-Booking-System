import { allowedOriginsSchema } from './refresh-config.js';

export function loadSecurityConfig(environment = process.env) {
  const configured = environment.ALLOWED_ORIGINS;
  const result = allowedOriginsSchema.safeParse(
    configured ??
      (environment.NODE_ENV === 'production'
        ? undefined
        : 'http://localhost:5173,http://localhost:8080'),
  );
  if (!result.success) {
    throw new Error('Cấu hình bảo mật không hợp lệ: ALLOWED_ORIGINS');
  }
  return { allowedOrigins: [...new Set(result.data)] };
}
