import { describe, expect, it } from 'vitest';
import {
  cancelBookingParamsSchema,
  createBookingBodySchema,
  getBookingSchema,
  guestCancelSchema,
  guestLookupSchema,
  listAdminBookingsQuerySchema,
  listMyBookingsQuerySchema,
  myBookingsListResponseSchema,
} from '../../src/modules/booking/booking.schema.js';

const HOLD_ID = '11111111-1111-4111-8111-111111111111';
const COMBO_1 = '22222222-2222-4222-8222-222222222222';
const COMBO_2 = '33333333-3333-4333-8333-333333333333';

describe('booking.schema', () => {
  it('accepts valid body without combos and normalizes phone and email', () => {
    const result = createBookingBodySchema.safeParse({
      holdId: HOLD_ID,
      contact: {
        fullName: '  Nguyễn Văn An  ',
        email: '  AN@Example.COM ',
        phone: '0901234567',
      },
    });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      holdId: HOLD_ID,
      contact: {
        fullName: 'Nguyễn Văn An',
        email: 'an@example.com',
        phone: '+84901234567',
      },
      combos: [],
    });
  });

  it('accepts valid combos array', () => {
    const result = createBookingBodySchema.safeParse({
      holdId: HOLD_ID,
      contact: {
        fullName: 'Nguyễn Văn An',
        email: 'an@example.com',
        phone: '+84901234567',
      },
      combos: [
        { comboId: COMBO_1, quantity: 2 },
        { comboId: COMBO_2, quantity: 1 },
      ],
    });

    expect(result.success).toBe(true);
    expect(result.data.combos).toHaveLength(2);
  });

  it('rejects missing or blank phone', () => {
    const blank = createBookingBodySchema.safeParse({
      holdId: HOLD_ID,
      contact: { fullName: 'An', email: 'an@example.com', phone: '   ' },
    });
    expect(blank.success).toBe(false);
  });

  it('rejects invalid holdId UUID', () => {
    const result = createBookingBodySchema.safeParse({
      holdId: 'not-a-uuid',
      contact: { fullName: 'An', email: 'an@example.com', phone: '0901234567' },
    });
    expect(result.success).toBe(false);
  });

  it('rejects duplicate comboId entries', () => {
    const result = createBookingBodySchema.safeParse({
      holdId: HOLD_ID,
      contact: { fullName: 'An', email: 'an@example.com', phone: '0901234567' },
      combos: [
        { comboId: COMBO_1, quantity: 1 },
        { comboId: COMBO_1, quantity: 2 },
      ],
    });
    expect(result.success).toBe(false);
  });

  it('rejects non-positive combo quantity', () => {
    const result = createBookingBodySchema.safeParse({
      holdId: HOLD_ID,
      contact: { fullName: 'An', email: 'an@example.com', phone: '0901234567' },
      combos: [{ comboId: COMBO_1, quantity: 0 }],
    });
    expect(result.success).toBe(false);
  });

  it('validates booking id param schema', () => {
    expect(getBookingSchema.safeParse({ params: { id: HOLD_ID } }).success).toBe(true);
    expect(getBookingSchema.safeParse({ params: { id: 'bad' } }).success).toBe(false);
  });

  it('normalizes guest lookup and cancel payloads', () => {
    const lookup = guestLookupSchema.safeParse({
      body: { code: '  cb7k9q2m  ', email: '  An@Example.COM ' },
    });
    expect(lookup.success).toBe(true);
    expect(lookup.data.body).toEqual({
      code: 'CB7K9Q2M',
      email: 'an@example.com',
    });

    const cancel = guestCancelSchema.safeParse({
      body: { code: '', email: 'an@example.com' },
    });
    expect(cancel.success).toBe(false);
  });

  it('validates cancel params UUID', () => {
    expect(cancelBookingParamsSchema.safeParse({ params: { id: HOLD_ID } }).success).toBe(true);
    expect(cancelBookingParamsSchema.safeParse({ params: { id: 'invalid' } }).success).toBe(false);
  });

  it('validates listMyBookings query defaults and pageSize limit', () => {
    const defaults = listMyBookingsQuerySchema.safeParse({ query: {} });
    expect(defaults.success).toBe(true);
    expect(defaults.data.query).toEqual({
      page: 1,
      pageSize: 20,
      sort: 'createdAt:desc',
    });

    const tooLarge = listMyBookingsQuerySchema.safeParse({ query: { pageSize: '101' } });
    expect(tooLarge.success).toBe(false);

    const badSort = listMyBookingsQuerySchema.safeParse({ query: { sort: 'status:asc' } });
    expect(badSort.success).toBe(false);
  });

  it('validates listAdminBookings query filters and sorting', () => {
    const valid = listAdminBookingsQuerySchema.safeParse({
      query: {
        cinemaId: HOLD_ID,
        showtimeId: COMBO_1,
        status: 'confirmed',
        code: ' cb7k9q2m ',
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-31T23:59:59.000Z',
        page: '2',
        pageSize: '50',
        sort: 'totalAmount:asc',
      },
    });
    expect(valid.success).toBe(true);
    expect(valid.data.query.code).toBe('CB7K9Q2M');
    expect(valid.data.query.page).toBe(2);
    expect(valid.data.query.pageSize).toBe(50);

    const badStatus = listAdminBookingsQuerySchema.safeParse({
      query: { status: 'paid' },
    });
    expect(badStatus.success).toBe(false);
  });

  it('matches PR #47 booking history DTO shape', () => {
    const result = myBookingsListResponseSchema.safeParse({
      data: [
        {
          id: HOLD_ID,
          code: 'CB7K9Q2M',
          status: 'confirmed',
          totalAmount: 253000,
          createdAt: '2026-12-20T12:30:00.000Z',
        },
      ],
      meta: {
        page: 1,
        pageSize: 20,
        total: 1,
        totalPages: 1,
      },
    });
    expect(result.success).toBe(true);
  });
});
