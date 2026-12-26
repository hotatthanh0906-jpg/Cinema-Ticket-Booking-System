import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import {
  createPaymentSchema,
  getPaymentSchema,
  refundPaymentSchema,
  simulatePaymentSchema,
} from './schema.js';

const passthroughAuth = () => (_req, _res, next) => next();

export function createPaymentRoutes(controller, { requireServiceAuth = passthroughAuth } = {}) {
  const router = Router();

  router.post(
    '/',
    requireServiceAuth('payments:create'),
    validate(createPaymentSchema),
    controller.create,
  );
  router.get(
    '/:id',
    requireServiceAuth('payments:read'),
    validate(getPaymentSchema),
    controller.getById,
  );
  router.post(
    '/:id/simulate',
    requireServiceAuth('payments:simulate'),
    validate(simulatePaymentSchema),
    controller.simulate,
  );
  router.post(
    '/:id/refund',
    requireServiceAuth('payments:refund'),
    validate(refundPaymentSchema),
    controller.refund,
  );

  return router;
}
