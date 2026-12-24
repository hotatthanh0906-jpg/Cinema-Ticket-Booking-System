import { describe, expect, it } from 'vitest';
import {
  createPriceRuleSchema,
  updatePriceRuleSchema,
  priceRuleSchema,
  priceRuleListQuerySchema,
  idParamsSchema,
} from '../../src/modules/catalog/schema.js';

const ID = '4a89d6c2-5f12-4c9a-9a43-1d3e6f7a8b90';
const CINEMA_ID = '8b61d915-5d29-40eb-9a22-19b7a317da32';
const RULE = {
  format: '2D',
  seatType: 'standard',
  dayType: 'weekday',
  price: 95000,
};

describe('price rule creation', () => {
  it('defaults omitted cinemaId to null for shared default rules', () => {
    expect(createPriceRuleSchema.parse(RULE)).toEqual({ ...RULE, cinemaId: null });
  });

  it('accepts explicit null cinemaId and boundary positive int32 prices', () => {
    expect(createPriceRuleSchema.parse({ ...RULE, cinemaId: null, price: 1 })).toEqual({
      ...RULE,
      cinemaId: null,
      price: 1,
    });
    expect(createPriceRuleSchema.parse({ ...RULE, price: 2_147_483_647 }).price).toBe(
      2_147_483_647,
    );
  });

  it('accepts a cinemaId UUID and normalizes it to lowercase', () => {
    const result = createPriceRuleSchema.parse({ ...RULE, cinemaId: CINEMA_ID.toUpperCase() });
    expect(result).toEqual({ ...RULE, cinemaId: CINEMA_ID });
  });

  it.each(['2D', '3D', 'IMAX'])('accepts format %s', (format) => {
    expect(createPriceRuleSchema.parse({ ...RULE, format }).format).toBe(format);
  });

  it.each(['standard', 'vip', 'couple'])('accepts seatType %s', (seatType) => {
    expect(createPriceRuleSchema.parse({ ...RULE, seatType }).seatType).toBe(seatType);
  });

  it.each(['weekday', 'weekend'])('accepts dayType %s', (dayType) => {
    expect(createPriceRuleSchema.parse({ ...RULE, dayType }).dayType).toBe(dayType);
  });

  it.each(Object.keys(RULE))('requires %s on create', (field) => {
    const result = createPriceRuleSchema.safeParse({ ...RULE, [field]: undefined });
    expect(result.success).toBe(false);
    expect(result.error.issues[0].path).toEqual([field]);
  });
});

describe('price rule write validation', () => {
  it.each([
    { cinemaId: '' },
    { cinemaId: 'not-a-uuid' },
    { format: '2d' },
    { format: '4DX' },
    { seatType: 'deluxe' },
    { dayType: 'holiday' },
    { price: 0 },
    { price: -50000 },
    { price: 95000.5 },
    { price: '95000' },
    { price: 2_147_483_648 },
    { id: ID },
    { createdAt: '2026-12-20T00:00:00Z' },
    { cinema_id: CINEMA_ID },
  ])('rejects %j on both create and update', (fields) => {
    expect(createPriceRuleSchema.safeParse({ ...RULE, ...fields }).success).toBe(false);
    expect(updatePriceRuleSchema.safeParse(fields).success).toBe(false);
  });
});

describe('price rule updates', () => {
  it('preserves omitted fields and does not reset cinemaId to null', () => {
    const result = updatePriceRuleSchema.parse({ price: 110000 });
    expect(result).toEqual({ price: 110000 });
    expect('cinemaId' in result).toBe(false);
  });

  it('allows switching cinemaId to explicit null or a lowercased UUID', () => {
    expect(updatePriceRuleSchema.parse({ cinemaId: null })).toEqual({ cinemaId: null });
    expect(updatePriceRuleSchema.parse({ cinemaId: CINEMA_ID.toUpperCase() })).toEqual({
      cinemaId: CINEMA_ID,
    });
  });

  it.each([{}, { price: undefined }, { cinemaId: undefined }])(
    'rejects an empty patch %j',
    (body) => {
      expect(updatePriceRuleSchema.safeParse(body).success).toBe(false);
    },
  );

  it.each(Object.keys(RULE))('does not allow clearing required field %s with null', (field) => {
    expect(updatePriceRuleSchema.safeParse({ [field]: null }).success).toBe(false);
  });
});

describe('price rule reads and DTO', () => {
  it('validates route ID parameters', () => {
    expect(idParamsSchema.parse({ id: ID })).toEqual({ id: ID });
    expect(idParamsSchema.safeParse({ id: 'invalid' }).success).toBe(false);
  });

  it('validates the DTO with lowercased IDs and excludes database timestamps', () => {
    const row = { id: ID, cinemaId: CINEMA_ID, ...RULE };
    expect(
      priceRuleSchema.parse({ ...row, id: ID.toUpperCase(), cinemaId: CINEMA_ID.toUpperCase() }),
    ).toEqual(row);
    expect(priceRuleSchema.parse({ ...row, cinemaId: null })).toEqual({ ...row, cinemaId: null });
    expect(priceRuleSchema.safeParse({ ...row, id: undefined }).success).toBe(false);
    expect(priceRuleSchema.safeParse({ ...row, cinemaId: undefined }).success).toBe(false);
    expect(priceRuleSchema.safeParse({ ...row, createdAt: '2026-12-20T00:00:00Z' }).success).toBe(
      false,
    );
    expect(priceRuleSchema.safeParse({ ...row, created_at: '2026-12-20T00:00:00Z' }).success).toBe(
      false,
    );
  });

  it('defaults list query pagination to page 1 and pageSize 20', () => {
    expect(priceRuleListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
  });

  it.each([
    'price:asc',
    'price:desc',
    'format:asc',
    'format:desc',
    'seatType:asc',
    'seatType:desc',
    'dayType:asc',
    'dayType:desc',
  ])('accepts whitelisted sort %s with pagination', (sort) => {
    expect(priceRuleListQuerySchema.parse({ page: '2', pageSize: '100', sort })).toEqual({
      page: 2,
      pageSize: 100,
      sort,
    });
  });

  it.each([
    { page: '0' },
    { page: '1.5' },
    { pageSize: '101' },
    { sort: 'price' },
    { sort: 'id:asc' },
    { sort: 'cinemaId:asc' },
    { sort: 'seat_type:asc' },
    { cinemaId: CINEMA_ID },
    { format: '2D' },
    { seatType: 'vip' },
    { dayType: 'weekend' },
  ])('rejects invalid or extra list query %j', (query) => {
    expect(priceRuleListQuerySchema.safeParse(query).success).toBe(false);
  });
});
