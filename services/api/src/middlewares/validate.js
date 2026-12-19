import { AppError } from '../utils/app-error.js';

export function validate(schema) {
  return async function validateRequest(req, res, next) {
    const result = await schema.safeParseAsync({
      body: req.body,
      query: req.query,
      params: req.params,
    });

    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.slice(1).join('.'),
        message: issue.message,
      }));

      return next(
        new AppError(
          'VALIDATION_ERROR',
          422,
          'Dữ liệu không hợp lệ',
          details,
        ),
      );
    }

    res.locals.validated = result.data;

    return next();
  };
}