import { Buffer } from 'node:buffer';
import { z } from 'zod';

const DEV_DEFAULT_JWT_SECRETS = new Set([
  'dev-only-jwt-secret-must-be-at-least-32-bytes',
  '<sinh-bang-openssl-rand-base64-48>',
]);

const jwtEnvSchema = z
  .object({
    NODE_ENV: z.string().optional(),
    JWT_SECRET: z
      .string()
      .refine((value) => value.trim().length > 0 && Buffer.byteLength(value, 'utf8') >= 32),
    JWT_ISSUER: z.literal('cinema-core'),
    JWT_AUDIENCE: z.literal('cinema-web'),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().pipe(z.literal(900)),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production' && DEV_DEFAULT_JWT_SECRETS.has(data.JWT_SECRET.trim())) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: 'Không được dùng JWT_SECRET mặc định ở môi trường production',
      });
    }
  });

export function loadJwtConfig(environment = process.env) {
  const result = jwtEnvSchema.safeParse(environment);

  if (!result.success) {
    const invalidFields = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];

    throw new Error(`Cấu hình JWT không hợp lệ: ${invalidFields.join(', ')}`);
  }

  return {
    secretKey: new TextEncoder().encode(result.data.JWT_SECRET),
    issuer: result.data.JWT_ISSUER,
    audience: result.data.JWT_AUDIENCE,
    accessTokenTtlSeconds: result.data.ACCESS_TOKEN_TTL_SECONDS,
  };
}
