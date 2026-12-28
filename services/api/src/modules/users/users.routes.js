import { Router } from 'express';
import { authenticatedUserSchema } from '@cinema/shared/auth';
import { validate } from '../../middlewares/validate.js';
import { AppError } from '../../utils/app-error.js';
import { authorize } from '../../middlewares/authorize.js';
import {
  readMeSchema,
  updateMeSchema,
  listUsersSchema,
  createUserSchema,
  updateUserSchema,
} from './schema.js';
import { createUsersController } from './users.controller.js';

export function createUsersRouter({ service, authenticate }) {
  if (typeof authenticate !== 'function') throw new Error('Chưa cấu hình middleware authenticate');
  const router = Router();
  const controller = createUsersController({ service });
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.use(authenticate);
  router.use((req, _res, next) => {
    const result = authenticatedUserSchema.safeParse(req.user);
    if (!result.success) return next(new AppError('UNAUTHENTICATED', 401, 'Vui lòng đăng nhập'));
    req.user = result.data;
    return next();
  });
  router.get('/me', validate(readMeSchema), controller.getMe);
  router.patch('/me', validate(updateMeSchema), controller.updateMe);
  router.get('/', authorize('admin'), validate(listUsersSchema), controller.listUsers);
  router.post('/', authorize('admin'), validate(createUserSchema), controller.createUser);
  router.patch('/:id', authorize('admin'), validate(updateUserSchema), controller.updateUser);
  return router;
}
