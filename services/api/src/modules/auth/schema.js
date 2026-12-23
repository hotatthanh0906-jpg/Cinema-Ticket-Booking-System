import { z } from 'zod';
import {
  loginBodySchema,
  registerBodySchema,
  verifyEmailBodySchema,
  resendVerificationBodySchema,
  forgotPasswordBodySchema,
  resetPasswordBodySchema,
  changePasswordBodySchema,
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

export const resendVerificationSchema = createRequestSchema(resendVerificationBodySchema);

// Refresh is authenticated by cookie and does not require a JSON body/parser.
export const refreshSchema = createRequestSchema(z.unknown().optional());

// Cookie errors use authentication codes (401), rather than body validation (422).
export const refreshTokenValueSchema = z.string().min(1);

export const forgotPasswordSchema = createRequestSchema(forgotPasswordBodySchema);
export const resetPasswordSchema = createRequestSchema(resetPasswordBodySchema);
export const changePasswordSchema = createRequestSchema(changePasswordBodySchema);
export const logoutSchema = createRequestSchema(z.unknown().optional());
