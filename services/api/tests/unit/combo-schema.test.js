import { describe, expect, it } from 'vitest';
import {
  createComboSchema,
  updateComboSchema,
  comboSchema,
  comboListQuerySchema,
  idParamsSchema,
} from '../../src/modules/catalog/schema.js';

const ID = '7f3a2b10-9c44-4c62-a74d-2e81b6f3d019';
const COMBO = {
  name: 'Combo 1 người',
  price: 79000,
};
const OPTIONAL = {
  description: '1 bắp lớn và 1 nước ngọt cỡ vừa.',
  imageUrl: '/images/combos/combo-1.jpg',
};

describe('combo creation', () => {
  it('trims name and defaults isActive to true when omitted', () => {
    expect(createComboSchema.parse({ ...COMBO, name: `  ${COMBO.name}  ` })).toEqual({
      ...COMBO,
      isActive: true,
    });
  });

  it('accepts zero and max int32 prices as nonnegative boundaries', () => {
    expect(createComboSchema.parse({ ...COMBO, price: 0 })).toEqual({
      ...COMBO,
      price: 0,
      isActive: true,
    });
    expect(createComboSchema.parse({ ...COMBO, price: 2_147_483_647 }).price).toBe(2_147_483_647);
  });

  it('accepts optional description, root-relative or HTTP(S) imageUrl, and explicit isActive', () => {
    const input = { ...COMBO, ...OPTIONAL, isActive: false };
    expect(createComboSchema.parse(input)).toEqual(input);

    const externalImage = 'https://cdn.example.test/combos/popcorn.png?size=lg';
    expect(createComboSchema.parse({ ...COMBO, imageUrl: externalImage }).imageUrl).toBe(
      externalImage,
    );
  });

  it('accepts explicit null for nullable optional fields on create', () => {
    expect(createComboSchema.parse({ ...COMBO, description: null, imageUrl: null })).toEqual({
      ...COMBO,
      description: null,
      imageUrl: null,
      isActive: true,
    });
  });

  it.each(Object.keys(COMBO))('requires %s on create', (field) => {
    const result = createComboSchema.safeParse({ ...COMBO, [field]: undefined });
    expect(result.success).toBe(false);
    expect(result.error.issues[0].path).toEqual([field]);
  });
});

describe('combo write validation', () => {
  it.each([
    { name: '' },
    { name: '   ' },
    { description: '' },
    { description: '   ' },
    { price: -1 },
    { price: 10000.5 },
    { price: '79000' },
    { price: 2_147_483_648 },
    { imageUrl: '' },
    { imageUrl: '   ' },
    { imageUrl: '//example.test/a.png' },
    { imageUrl: '/\\example.test/a.png' },
    { imageUrl: 'data:image/png;base64,AA' },
    { imageUrl: 'javascript:alert(1)' },
    { imageUrl: 'https:///example.test' },
    { imageUrl: 'https://example.test/a b.png' },
    { isActive: 'true' },
    { isActive: 1 },
    { isActive: null },
    { id: ID },
    { createdAt: '2026-12-20T00:00:00Z' },
    { is_active: true },
  ])('rejects %j on both create and update', (fields) => {
    expect(createComboSchema.safeParse({ ...COMBO, ...fields }).success).toBe(false);
    expect(updateComboSchema.safeParse(fields).success).toBe(false);
  });

  it.each([
    ['name', '\u0000', 'Tên combo không được chứa ký tự null (U+0000).'],
    ['name', 'Combo\u00001', 'Tên combo không được chứa ký tự null (U+0000).'],
    ['description', '1 bắp\u0000lớn', 'Mô tả combo không được chứa ký tự null (U+0000).'],
    [
      'imageUrl',
      '/images/combo\u0000.jpg',
      'Đường dẫn hình ảnh không được chứa ký tự null (U+0000).',
    ],
    [
      'imageUrl',
      'https://example.test/combo\u0000.jpg',
      'Đường dẫn hình ảnh không được chứa ký tự null (U+0000).',
    ],
  ])(
    'rejects U+0000 in %s on create and update with a clear Vietnamese message',
    (field, value, message) => {
      const createResult = createComboSchema.safeParse({ ...COMBO, [field]: value });
      expect(createResult.success).toBe(false);
      expect(createResult.error.issues[0]).toMatchObject({ path: [field], message });

      const updateResult = updateComboSchema.safeParse({ [field]: value });
      expect(updateResult.success).toBe(false);
      expect(updateResult.error.issues[0]).toMatchObject({ path: [field], message });
    },
  );
});

describe('combo updates', () => {
  it('preserves omitted fields and does not reset isActive to true', () => {
    const result = updateComboSchema.parse({ name: '  Combo cặp đôi  ' });
    expect(result).toEqual({ name: 'Combo cặp đôi' });
    expect('isActive' in result).toBe(false);
  });

  it('allows toggling isActive and updating price to 0', () => {
    expect(updateComboSchema.parse({ isActive: false })).toEqual({ isActive: false });
    expect(updateComboSchema.parse({ price: 0 })).toEqual({ price: 0 });
  });

  it.each([{}, { name: undefined }, { description: undefined }])(
    'rejects an empty patch %j',
    (body) => {
      expect(updateComboSchema.safeParse(body).success).toBe(false);
    },
  );

  it.each(Object.keys(OPTIONAL))('clears %s only with explicit null', (field) => {
    expect(updateComboSchema.parse({ [field]: null })).toEqual({ [field]: null });
    expect(updateComboSchema.safeParse({ [field]: '' }).success).toBe(false);
    expect(updateComboSchema.safeParse({ [field]: '   ' }).success).toBe(false);
  });

  it.each(['name', 'price', 'isActive'])('does not clear required field %s with null', (field) => {
    expect(updateComboSchema.safeParse({ [field]: null }).success).toBe(false);
  });
});

describe('combo reads and DTO', () => {
  it('validates route ID parameters', () => {
    expect(idParamsSchema.parse({ id: ID })).toEqual({ id: ID });
    expect(idParamsSchema.safeParse({ id: 'abc' }).success).toBe(false);
  });

  it('validates the DTO with lowercased ID and excludes database timestamps', () => {
    const row = {
      id: ID,
      ...COMBO,
      description: null,
      imageUrl: '/images/combos/combo-1.jpg',
      isActive: true,
    };
    expect(comboSchema.parse({ ...row, id: ID.toUpperCase() })).toEqual(row);
    expect(comboSchema.safeParse({ ...row, id: undefined }).success).toBe(false);
    expect(comboSchema.safeParse({ ...row, isActive: undefined }).success).toBe(false);
    expect(comboSchema.safeParse({ ...row, createdAt: '2026-12-20T00:00:00Z' }).success).toBe(
      false,
    );
    expect(comboSchema.safeParse({ ...row, updated_at: '2026-12-20T00:00:00Z' }).success).toBe(
      false,
    );
  });

  it('defaults list query pagination to page 1 and pageSize 20', () => {
    expect(comboListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
  });

  it.each(['name:asc', 'name:desc', 'price:asc', 'price:desc'])(
    'accepts whitelisted sort %s with pagination',
    (sort) => {
      expect(comboListQuerySchema.parse({ page: '3', pageSize: '50', sort })).toEqual({
        page: 3,
        pageSize: 50,
        sort,
      });
    },
  );

  it.each([
    { page: '0' },
    { pageSize: '101' },
    { page: '1e2' },
    { sort: 'name' },
    { sort: 'id:asc' },
    { sort: 'isActive:desc' },
    { isActive: 'true' },
    { q: 'bắp' },
  ])('rejects invalid or extra list query %j', (query) => {
    expect(comboListQuerySchema.safeParse(query).success).toBe(false);
  });
});
