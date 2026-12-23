import pinoHttp from 'pino-http';
import { createLogger } from '../utils/logger.js';

export function createHttpLogger(logger = createLogger()) {
  return pinoHttp({
    logger,
    genReqId: (req) => req.id,
    quietReqLogger: true,
    customAttributeKeys: {
      reqId: 'requestId',
    },
    wrapSerializers: false,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: (req.originalUrl ?? req.url ?? '').split('?')[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
    customLogLevel(_req, res, err) {
      if (err || res.statusCode >= 500) {
        return 'error';
      }

      if (res.statusCode >= 400) {
        return 'warn';
      }

      return 'info';
    },
    customSuccessMessage: () => 'Đã xử lý request',
    customErrorMessage: () => 'Xử lý request thất bại',
  });
}
