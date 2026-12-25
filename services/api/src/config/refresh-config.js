import { z } from 'zod';

const originSchema = z.string().transform((value, context) => {
  try {
    const url = new URL(value);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      throw new Error();
    }
    return url.origin;
  } catch {
    context.addIssue({ code: 'custom', message: 'Origin phải là địa chỉ HTTP hoặc HTTPS hợp lệ' });
    return z.NEVER;
  }
});

export const allowedOriginsSchema = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  )
  .pipe(z.array(originSchema).min(1));

const refreshEnvSchema = z.object({
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().pipe(z.literal(7)),
  COOKIE_SECURE: z.enum(['true', 'false']).transform((value) => value === 'true'),
  ALLOWED_ORIGINS: allowedOriginsSchema,
});

export function loadRefreshConfig(environment = process.env) {
  const result = refreshEnvSchema.safeParse(environment);
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map((issue) => issue.path[0]))];
    throw new Error(`Cấu hình refresh không hợp lệ: ${fields.join(', ')}`);
  }
  if (environment.NODE_ENV === 'production' && !result.data.COOKIE_SECURE) {
    throw new Error('Cấu hình refresh không hợp lệ: COOKIE_SECURE');
  }
  return {
    refreshTokenTtlDays: result.data.REFRESH_TOKEN_TTL_DAYS,
    cookieSecure: result.data.COOKIE_SECURE,
    allowedOrigins: [...new Set(result.data.ALLOWED_ORIGINS)],
  };
}
