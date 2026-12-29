import { z } from 'zod';

const dateOrIsoSchema = z
  .string()
  .trim()
  .refine(
    (val) => /^\d{4}-\d{2}-\d{2}$/.test(val) || !Number.isNaN(Date.parse(val)),
    'Ngày không đúng định dạng (YYYY-MM-DD hoặc ISO 8601)',
  );

const optionalUuidSchema = z.string().uuid('ID phải là UUID hợp lệ').optional();

const baseReportQueryShape = {
  from: dateOrIsoSchema.optional(),
  to: dateOrIsoSchema.optional(),
  cinemaId: optionalUuidSchema,
};

export const revenueReportQuerySchema = z.object({
  ...baseReportQueryShape,
  groupBy: z.enum(['day', 'week', 'month']).default('day'),
  movieId: optionalUuidSchema,
});

export const ticketsReportQuerySchema = z.object({
  ...baseReportQueryShape,
  groupBy: z.enum(['movie', 'cinema']).default('movie'),
});

export const occupancyReportQuerySchema = z.object({
  ...baseReportQueryShape,
  groupBy: z.enum(['showtime', 'movie']).default('showtime'),
  movieId: optionalUuidSchema,
});

export const revenueReportSchema = z.object({
  body: z.undefined().optional(),
  query: revenueReportQuerySchema,
  params: z.object({}),
});

export const ticketsReportSchema = z.object({
  body: z.undefined().optional(),
  query: ticketsReportQuerySchema,
  params: z.object({}),
});

export const occupancyReportSchema = z.object({
  body: z.undefined().optional(),
  query: occupancyReportQuerySchema,
  params: z.object({}),
});

function parseBoundDate(value, isEndOfDay) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T${isEndOfDay ? '23:59:59.999' : '00:00:00.000'}+07:00`);
  }
  return new Date(value);
}

/**
 * Chuyển `from` / `to` (mặc định 30 ngày gần nhất theo giờ Việt Nam) sang mốc Date UTC.
 */
export function resolveReportDateRange({ from, to, now = () => new Date() } = {}) {
  const current = now();
  const vnTodayStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(current);

  const toDate = to ? parseBoundDate(to, true) : parseBoundDate(vnTodayStr, true);
  const defaultFrom = new Date(toDate.getTime() - 29 * 24 * 60 * 60 * 1000);
  const defaultFromStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(defaultFrom);

  const fromDate = from ? parseBoundDate(from, false) : parseBoundDate(defaultFromStr, false);

  return { fromDate, toDate };
}
