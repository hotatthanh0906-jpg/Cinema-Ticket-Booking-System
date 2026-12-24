import { describe, expect, it } from 'vitest';
import {
  cinemaIdParamsSchema,
  cinemaListQuerySchema,
  createCinemaSchema,
  createRoomSchema,
  idParamsSchema,
  roomListQuerySchema,
  updateCinemaSchema,
  updateRoomSchema,
} from '../../src/modules/catalog/schema.js';

const ID = 'b6f3f2b0-31bb-4123-a48b-98712fa2120f';
const CINEMA = { name: 'Cinema Cầu Giấy', address: 'Đường Cầu Giấy', city: 'Hà Nội' };

describe('cinema and room parameters', () => {
  it('accepts id on direct routes and cinemaId on nested room routes', () => {
    expect(idParamsSchema.parse({ id: ID })).toEqual({ id: ID });
    expect(cinemaIdParamsSchema.parse({ cinemaId: ID })).toEqual({ cinemaId: ID });
  });

  it.each(['', '123', 'not-a-uuid', undefined])('rejects invalid UUID %s', (value) => {
    expect(idParamsSchema.safeParse({ id: value }).success).toBe(false);
    expect(cinemaIdParamsSchema.safeParse({ cinemaId: value }).success).toBe(false);
  });

  it('rejects swapped path parameter names', () => {
    expect(idParamsSchema.safeParse({ cinemaId: ID }).success).toBe(false);
    expect(cinemaIdParamsSchema.safeParse({ id: ID }).success).toBe(false);
  });
});

describe.each([
  ['cinema', cinemaListQuerySchema, 'city', 'status'],
  ['room', roomListQuerySchema, 'status', 'city'],
])('%s list queries', (_, schema, allowed, disallowed) => {
  it('uses page 1 and 20 items by default', () => {
    expect(schema.parse({})).toEqual({ page: 1, pageSize: 20 });
  });

  it('parses query strings as integers and allows 100 items', () => {
    expect(schema.parse({ page: '2', pageSize: '100', sort: 'name:asc' })).toEqual({
      page: 2,
      pageSize: 100,
      sort: 'name:asc',
    });
  });

  it('limits sorting to this resource and direction', () => {
    for (const sort of [`${allowed}:asc`, `${allowed}:desc`, 'name:desc']) {
      expect(schema.parse({ sort }).sort).toBe(sort);
    }
    for (const sort of [
      `${disallowed}:asc`,
      'name',
      'name:reverse',
      'id:desc',
      'name:asc,city:asc',
    ]) {
      expect(schema.safeParse({ sort }).success).toBe(false);
    }
  });

  it.each([
    { page: '0' },
    { page: '-1' },
    { page: '1.5' },
    { page: ['2'] },
    { pageSize: '101' },
    { pageSize: '' },
    { pageSize: '1e2' },
    { limit: '1' },
  ])('rejects invalid query %j', (query) => {
    expect(schema.safeParse(query).success).toBe(false);
  });
});

describe('cinema bodies', () => {
  it('trims text and accepts a cinema without a phone', () => {
    expect(createCinemaSchema.parse({ ...CINEMA, city: '  Hà Nội  ' })).toEqual(CINEMA);
  });

  it('keeps phone numbers as text', () => {
    expect(createCinemaSchema.parse({ ...CINEMA, phone: ' 0240000000 ' }).phone).toBe('0240000000');
  });

  it.each(['name', 'address', 'city'])('requires a nonblank %s', (field) => {
    for (const value of [undefined, '   ', null]) {
      const result = createCinemaSchema.safeParse({ ...CINEMA, [field]: value });
      expect(result.success).toBe(false);
      expect(result.error.issues[0].path).toEqual([field]);
    }
  });

  it('accepts a partial update without filling in other fields', () => {
    expect(updateCinemaSchema.parse({ name: ' Rạp mới ' })).toEqual({ name: 'Rạp mới' });
  });

  it.each([{}, { city: '  ' }, { phone: 123 }, { name: 'Rạp mới', id: ID }])(
    'rejects an invalid cinema patch %j',
    (body) => {
      expect(updateCinemaSchema.safeParse(body).success).toBe(false);
    },
  );
});

describe('room bodies', () => {
  it('leaves the default status to the database', () => {
    expect(createRoomSchema.parse({ name: ' Phòng 1 ' })).toEqual({ name: 'Phòng 1' });
  });

  it.each(['active', 'inactive'])('accepts the %s status', (status) => {
    expect(createRoomSchema.parse({ name: 'Phòng 1', status }).status).toBe(status);
    expect(updateRoomSchema.parse({ status })).toEqual({ status });
  });

  it('does not reactivate an inactive room on rename', () => {
    expect(updateRoomSchema.parse({ name: 'IMAX' })).toEqual({ name: 'IMAX' });
  });

  it.each([
    {},
    { name: ' ' },
    { name: 'P1', status: 'closed' },
    { name: 'P1', cinemaId: ID },
    { name: 'P1', seats: [] },
  ])('rejects an invalid room body %j', (body) => {
    expect(createRoomSchema.safeParse(body).success).toBe(false);
    expect(updateRoomSchema.safeParse(body).success).toBe(false);
  });
});
