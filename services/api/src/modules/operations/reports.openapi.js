import { z } from 'zod';
import {
  occupancyReportQuerySchema,
  revenueReportQuerySchema,
  ticketsReportQuerySchema,
} from '@cinema/shared/reports';

export function registerReportsOpenApi(registry) {
  registry.registerPath({
    method: 'get',
    path: '/api/v1/reports/revenue',
    operationId: 'getRevenueReport',
    tags: ['Operations'],
    summary: 'Báo cáo doanh thu và số vé theo ngày/tuần/tháng (giờ Việt Nam)',
    security: [{ bearerAuth: [] }],
    request: { query: revenueReportQuerySchema },
    responses: {
      200: {
        description: 'Danh sách doanh thu theo kỳ',
        content: {
          'application/json': {
            schema: z.object({
              data: z.array(
                z.object({
                  period: z.string(),
                  revenue: z.number().int(),
                  tickets: z.number().int(),
                }),
              ),
            }),
          },
        },
      },
      401: { description: 'UNAUTHENTICATED' },
      403: { description: 'FORBIDDEN' },
      404: { description: 'NOT_FOUND (ngoài cụm rạp)' },
      422: { description: 'VALIDATION_ERROR' },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/reports/tickets',
    operationId: 'getTicketsReport',
    tags: ['Operations'],
    summary: 'Báo cáo số vé bán theo phim hoặc theo cụm rạp',
    security: [{ bearerAuth: [] }],
    request: { query: ticketsReportQuerySchema },
    responses: {
      200: {
        description: 'Số vé bán theo nhóm',
        content: {
          'application/json': {
            schema: z.object({ data: z.array(z.unknown()) }),
          },
        },
      },
      401: { description: 'UNAUTHENTICATED' },
      403: { description: 'FORBIDDEN' },
      404: { description: 'NOT_FOUND (ngoài cụm rạp)' },
      422: { description: 'VALIDATION_ERROR' },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/reports/occupancy',
    operationId: 'getOccupancyReport',
    tags: ['Operations'],
    summary: 'Báo cáo tỉ lệ lấp đầy (tổng vé bán / tổng ghế) theo suất hoặc phim',
    security: [{ bearerAuth: [] }],
    request: { query: occupancyReportQuerySchema },
    responses: {
      200: {
        description: 'Danh sách tỉ lệ lấp đầy',
        content: {
          'application/json': {
            schema: z.object({ data: z.array(z.unknown()) }),
          },
        },
      },
      401: { description: 'UNAUTHENTICATED' },
      403: { description: 'FORBIDDEN' },
      404: { description: 'NOT_FOUND (ngoài cụm rạp)' },
      422: { description: 'VALIDATION_ERROR' },
    },
  });
}
