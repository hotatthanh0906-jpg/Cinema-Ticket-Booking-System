import pino from 'pino';

const SENSITIVE_PATHS = [
  'password',
  'currentPassword',
  'newPassword',
  'passwordHash',
  'token',
  'tokenHash',
  'accessToken',
  'refreshToken',
  'guestToken',
  'apiKey',
  'body',
  'req.body',
  'req.headers',
  'res.headers',
  'err',
];

export function createLogger({ level = 'info', destination } = {}) {
  return pino(
    {
      level,
      redact: {
        paths: SENSITIVE_PATHS,
        censor: '[REDACTED]',
      },
      hooks: {
        logMethod(args, method) {
          const [data, message] = args;

          if (
            data !== null &&
            typeof data === 'object' &&
            typeof message !== 'string'
          ) {
            return method.apply(this, [data, 'Sự kiện ứng dụng']);
          }

          return method.apply(this, args);
        },
      },
    },
    destination,
  );
}