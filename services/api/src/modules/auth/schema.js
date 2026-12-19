import { z } from 'zod';
import {
  loginBodySchema,
  registerBodySchema,
  verifyEmailBodySchema,
  resendVerificationBodySchema,
} from '@cinema/shared/auth';

function createRequestSchema(bodySchema) {
  return z.object({
    body: bodySchema,
    query: z.object({}),
    params: z.object({}),
  });
}

export const registerSchema = createRequestSchema(registerBodySchema);

export const loginSchema = createRequestSchema(loginBodySchema);

export const verifyEmailSchema = createRequestSchema(verifyEmailBodySchema);

export const resendVerificationSchema = createRequestSchema(
  resendVerificationBodySchema,
);
