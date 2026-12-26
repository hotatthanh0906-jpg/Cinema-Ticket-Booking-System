import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../../.env'), quiet: true });
dotenv.config({ quiet: true });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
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
  SEED_ON_START: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  WEBHOOK_HMAC_SECRET: z.string().default(''),
  SERVICE_TOKEN_PRIVATE_KEY: z.string().default(''),
  PAYMENT_API_KEY: z.string().default(''),
  NOTIFICATION_API_KEY: z.string().default(''),
});

export function parseEnv(rawEnv = process.env) {
  const normalized = {
    ...rawEnv,
    PORT: rawEnv.PORT || rawEnv.API_PORT || '3001',
    DB_SSL: rawEnv.DB_SSL || 'false',
    SEED_ON_START: rawEnv.SEED_ON_START || 'false',
    TRUST_PROXY: rawEnv.TRUST_PROXY ?? (rawEnv.NODE_ENV === 'production' ? '2' : '0'),
    WEBHOOK_HMAC_SECRET: rawEnv.WEBHOOK_HMAC_SECRET ?? '',
    SERVICE_TOKEN_PRIVATE_KEY: rawEnv.SERVICE_TOKEN_PRIVATE_KEY ?? '',
    PAYMENT_API_KEY: rawEnv.PAYMENT_API_KEY ?? '',
    NOTIFICATION_API_KEY: rawEnv.NOTIFICATION_API_KEY ?? '',
    DATABASE_URL:
      rawEnv.NODE_ENV === 'test'
        ? rawEnv.TEST_DATABASE_URL || rawEnv.DATABASE_URL
        : rawEnv.DATABASE_URL || rawEnv.API_DATABASE_URL,
  };

  const result = envSchema.safeParse(normalized);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration for api: ${details}`);
  }
  return result.data;
}

export const env = parseEnv();
