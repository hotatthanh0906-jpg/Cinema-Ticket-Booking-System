import { randomUUID } from 'node:crypto';
import express from 'express';
import { createCatalogRouter } from '../../src/modules/catalog/routes.js';
import { TestAppError } from './test-app-error.js';

// Test-only substitutes for the core app and slice 1 middleware in docs/ai/interfaces.md.
function validate(schema) {
  return async (req, res, next) => {
    const result = await schema.safeParseAsync({
      body: req.body,
      query: req.query,
      params: req.params,
    });
    if (!result.success) {
      const details = result.error.issues.map(({ path, message }) => ({
        field: path.slice(1).join('.'),
        message,
      }));
      throw new TestAppError('VALIDATION_ERROR', 422, 'Dữ liệu không hợp lệ.', details);
    }
    res.locals.validated = result.data;
    next();
  };
}

export function catalogApp(db, role, cinemaId, userId) {
  const app = express();
  app.use(express.json());
  app.use(
    '/api/v1',
    createCatalogRouter({
      db,
      AppError: TestAppError,
      validate,
      authenticate(req, res, next) {
        if (!role) throw new TestAppError('UNAUTHENTICATED', 401, 'Chưa đăng nhập.');
        req.user = { id: userId ?? randomUUID(), role, cinemaId };
        next();
      },
      scopeToCinema(req, res, next) {
        req.cinemaScope = req.user.role === 'admin' ? null : req.user.cinemaId;
        next();
      },
      authorize:
        (...roles) =>
        (req, res, next) => {
          if (!roles.includes(req.user.role))
            throw new TestAppError('FORBIDDEN', 403, 'Không đủ quyền.');
          next();
        },
    }),
  );
  app.use((error, req, res, next) => {
    if (!(error instanceof TestAppError)) return next(error);
    const { code, message, details } = error;
    const requestId = req.get('X-Request-Id') ?? randomUUID();
    res
      .set('X-Request-Id', requestId)
      .status(error.status)
      .json({ error: { code, message, details, requestId } });
  });
  return app;
}
