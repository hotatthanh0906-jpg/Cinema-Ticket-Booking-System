import express, { Router } from 'express';

export function createWebhookRoutes(controller) {
  const router = Router();

  router.post(
    '/payment',
    express.raw({ type: 'application/json', limit: '100kb' }),
    controller.handle,
  );

  return router;
}
