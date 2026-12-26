import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../../.env'), quiet: true });
dotenv.config({ quiet: true });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3002),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TZ: z.string().min(1).default('Asia/Ho_Chi_Minh'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL là bắt buộc'),
  DB_SCHEMA: z.string().min(1).default('public'),
  DB_SSL: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(5),
  STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(100).max(60000).default(5000),
  WEBHOOK_HMAC_SECRET: z.string().default(''),
  CORE_WEBHOOK_URL: z
    .string()
    .url('CORE_WEBHOOK_URL phải là URL hợp lệ')
    .default('http://localhost:3001/internal/webhooks/payment'),
  WEBHOOK_TIMEOUT_MS: z.coerce.number().int().min(100).max(30000).default(5000),
  WEBHOOK_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  PAYMENT_API_KEY: z.string().default(''),
  SERVICE_TOKEN_PUBLIC_KEY: z.string().default(''),
  SERVICE_TOKEN_AUDIENCE: z.string().min(1).default('payment'),
});

export function parseEnv(rawEnv = process.env) {
  const normalized = {
    ...rawEnv,
    PORT: rawEnv.PORT || rawEnv.PAYMENT_PORT || '3002',
    DB_SSL: rawEnv.DB_SSL || 'false',
    DATABASE_URL: rawEnv.DATABASE_URL || rawEnv.PAYMENT_DATABASE_URL,
    WEBHOOK_HMAC_SECRET: rawEnv.WEBHOOK_HMAC_SECRET ?? '',
    CORE_WEBHOOK_URL: rawEnv.CORE_WEBHOOK_URL || 'http://localhost:3001/internal/webhooks/payment',
    PAYMENT_API_KEY: rawEnv.PAYMENT_API_KEY ?? '',
    SERVICE_TOKEN_PUBLIC_KEY: rawEnv.SERVICE_TOKEN_PUBLIC_KEY ?? '',
    SERVICE_TOKEN_AUDIENCE: rawEnv.SERVICE_TOKEN_AUDIENCE || 'payment',
  };

  const result = envSchema.safeParse(normalized);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration for payment: ${details}`);
  }
  return result.data;
}

export const env = parseEnv();
