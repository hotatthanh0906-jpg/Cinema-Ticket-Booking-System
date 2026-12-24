import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import {
  createPaymentSchema,
  getPaymentSchema,
  refundPaymentSchema,
  simulatePaymentSchema,
} from './schema.js';

export function createPaymentRoutes(controller) {
  const router = Router();

  router.post('/', validate(createPaymentSchema), controller.create);
  router.get('/:id', validate(getPaymentSchema), controller.getById);
  router.post('/:id/simulate', validate(simulatePaymentSchema), controller.simulate);
  router.post('/:id/refund', validate(refundPaymentSchema), controller.refund);

  return router;
}
