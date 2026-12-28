import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../../.env'), quiet: true });
dotenv.config({ quiet: true });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3003),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TZ: z.string().min(1).default('Asia/Ho_Chi_Minh'),
  SMTP_HOST: z.string().min(1).default('localhost'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  SMTP_FROM: z.string().min(1).default('Cinema <no-reply@cinema.test>'),
  NOTIFICATION_API_KEY: z.string().default(''),
  SERVICE_TOKEN_PUBLIC_KEY: z.string().default(''),
  SERVICE_TOKEN_AUDIENCE: z.string().min(1).default('notification'),
});

export function parseEnv(rawEnv = process.env) {
  const normalized = {
    ...rawEnv,
    PORT: rawEnv.PORT || rawEnv.NOTIFICATION_PORT || '3003',
    SMTP_USER: rawEnv.SMTP_USER ?? '',
    SMTP_PASS: rawEnv.SMTP_PASS ?? '',
    NOTIFICATION_API_KEY: rawEnv.NOTIFICATION_API_KEY ?? '',
    SERVICE_TOKEN_PUBLIC_KEY: rawEnv.SERVICE_TOKEN_PUBLIC_KEY ?? '',
    SERVICE_TOKEN_AUDIENCE: rawEnv.SERVICE_TOKEN_AUDIENCE || 'notification',
  };

  const result = envSchema.safeParse(normalized);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration for notification: ${details}`);
  }
  return result.data;
}

export const env = parseEnv();
