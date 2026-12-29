import { Router } from 'express';
import {
  occupancyReportSchema,
  revenueReportSchema,
  ticketsReportSchema,
} from '@cinema/shared/reports';
import { authorize } from '../../middlewares/authorize.js';
import { scopeToCinema } from '../../middlewares/scope-to-cinema.js';
import { validate } from '../../middlewares/validate.js';

export function createReportsRouter({ authenticate, reportsController }) {
  const router = Router();
  const guard = [authenticate, authorize('manager', 'admin'), scopeToCinema];

  router.get(
    '/reports/revenue',
    ...guard,
    validate(revenueReportSchema),
    reportsController.getRevenue,
  );
  router.get(
    '/reports/tickets',
    ...guard,
    validate(ticketsReportSchema),
    reportsController.getTickets,
  );
  router.get(
    '/reports/occupancy',
    ...guard,
    validate(occupancyReportSchema),
    reportsController.getOccupancy,
  );

  return router;
}
