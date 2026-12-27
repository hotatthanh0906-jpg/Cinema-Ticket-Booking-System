import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAccessToken, setAccessToken } from '@/lib/auth';
import {
  buildCreateComboPayload,
  buildCreatePriceRulePayload,
  buildUpdateComboPayload,
  buildUpdatePriceRulePayload,
  comboFormSchema,
  listAllAdminCinemas,
  parseVndPreview,
  priceRuleFormSchema,
} from '@/features/admin/pricing/pricing-admin-api.js';

const CINEMA_A = '11111111-1111-4111-8111-111111111111';
const CINEMA_B = '22222222-2222-4222-8222-222222222222';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  setAccessToken('test-only-admin-token');
});

afterEach(() => {
  clearAccessToken();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('pricing-admin-api schemas và payload builders', () => {
  it('xác thực priceRuleFormSchema với số nguyên dương VND và phạm vi mặc định/cụm rạp', () => {
    expect(
      priceRuleFormSchema.parse({
        cinemaId: '',
        format: '2D',
        seatType: 'standard',
        dayType: 'weekday',
        price: '95000',
      }),
    ).toEqual({
      cinemaId: null,
      format: '2D',
      seatType: 'standard',
      dayType: 'weekday',
      price: 95000,
    });

    expect(
      priceRuleFormSchema.parse({
        cinemaId: CINEMA_A.toUpperCase(),
        format: 'IMAX',
        seatType: 'vip',
        dayType: 'weekend',
        price: ' 185000 ',
      }),
    ).toEqual({
      cinemaId: CINEMA_A,
      format: 'IMAX',
      seatType: 'vip',
      dayType: 'weekend',
      price: 185000,
    });

    const invalidCases = [
      { price: '', expected: 'Giá vé không được để trống.' },
      { price: '95000.5', expected: 'Giá vé phải là số nguyên VND.' },
      { price: 'abc', expected: 'Giá vé phải là số nguyên VND.' },
      { price: '0', expected: 'Giá vé phải lớn hơn 0.' },
      { price: '-5000', expected: 'Giá vé phải lớn hơn 0.' },
    ];

    for (const testCase of invalidCases) {
      const result = priceRuleFormSchema.safeParse({
        cinemaId: '',
        format: '2D',
        seatType: 'standard',
        dayType: 'weekday',
        price: testCase.price,
      });
      expect(result.success).toBe(false);
      expect(result.error.issues[0].message).toBe(testCase.expected);
    }
  });

  it('tạo payload cập nhật quy tắc giá đúng diff và hỗ trợ chuyển cinemaId về null', () => {
    const initialRule = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      cinemaId: CINEMA_A,
      format: '2D',
      seatType: 'standard',
      dayType: 'weekday',
      price: 95000,
    };

    expect(
      buildUpdatePriceRulePayload(
        {
          cinemaId: CINEMA_A,
          format: '2D',
          seatType: 'standard',
          dayType: 'weekday',
          price: 95000,
        },
        initialRule,
      ),
    ).toBeNull();

    expect(
      buildUpdatePriceRulePayload(
        {
          cinemaId: null,
          format: '2D',
          seatType: 'standard',
          dayType: 'weekday',
          price: 99000,
        },
        initialRule,
      ),
    ).toEqual({ cinemaId: null, price: 99000 });

    expect(
      buildCreatePriceRulePayload({
        cinemaId: null,
        format: '3D',
        seatType: 'couple',
        dayType: 'weekend',
        price: 220000,
      }),
    ).toEqual({
      cinemaId: null,
      format: '3D',
      seatType: 'couple',
      dayType: 'weekend',
      price: 220000,
    });
  });

  it('xác thực comboFormSchema và tạo/cập nhật payload xóa được description, imageUrl bằng null', () => {
    const parsedCreate = comboFormSchema.parse({
      name: '  Combo Gia Đình  ',
      price: '0',
      description: '   ',
      imageUrl: '',
    });

    expect(buildCreateComboPayload(parsedCreate)).toEqual({
      name: 'Combo Gia Đình',
      price: 0,
      isActive: true,
    });

    const badUrl = comboFormSchema.safeParse({
      name: 'Combo Test',
      price: '79000',
      description: '',
      imageUrl: 'javascript:alert(1)',
    });
    expect(badUrl.success).toBe(false);

    const negativePrice = comboFormSchema.safeParse({
      name: 'Combo Test',
      price: '-1000',
      description: '',
      imageUrl: '',
    });
    expect(negativePrice.success).toBe(false);
    expect(negativePrice.error.issues[0].message).toBe('Giá combo không được âm.');

    const initialCombo = {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      name: 'Combo 1 người',
      price: 79000,
      description: '1 bắp + 1 nước',
      imageUrl: '/catalog/combo.webp',
      isActive: true,
    };

    expect(
      buildUpdateComboPayload(
        {
          name: 'Combo 1 người',
          price: 79000,
          description: '1 bắp + 1 nước',
          imageUrl: '/catalog/combo.webp',
        },
        initialCombo,
      ),
    ).toBeNull();

    const clearedDiff = buildUpdateComboPayload(
      {
        name: 'Combo 1 người',
        price: 85000,
        description: null,
        imageUrl: null,
      },
      initialCombo,
    );

    expect(clearedDiff).toEqual({
      price: 85000,
      description: null,
      imageUrl: null,
    });
    expect(Object.hasOwn(clearedDiff, 'isActive')).toBe(false);
  });

  it('parseVndPreview chỉ chấp nhận số nguyên không âm trong phạm vi int32', () => {
    expect(parseVndPreview('0')).toBe(0);
    expect(parseVndPreview('95000')).toBe(95000);
    expect(parseVndPreview('')).toBeNull();
    expect(parseVndPreview('-10')).toBeNull();
    expect(parseVndPreview('12.5')).toBeNull();
    expect(parseVndPreview('999999999999')).toBeNull();
  });

  it('listAllAdminCinemas tải đủ mọi trang cụm rạp và loại trùng id', async () => {
    const requestedUrls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = typeof input === 'string' ? input : input.url;
        requestedUrls.push(url);
        const parsed = new URL(url, 'http://localhost');
        const page = Number(parsed.searchParams.get('page'));
        if (page === 1) {
          return jsonResponse({
            data: [{ id: CINEMA_A, name: 'Lumia Quận 1', city: 'TP. Hồ Chí Minh' }],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 2 },
          });
        }
        return jsonResponse({
          data: [
            { id: CINEMA_A, name: 'Lumia Quận 1', city: 'TP. Hồ Chí Minh' },
            { id: CINEMA_B, name: 'Lumia Hoàn Kiếm', city: 'Hà Nội' },
          ],
          meta: { page: 2, pageSize: 100, total: 2, totalPages: 2 },
        });
      }),
    );

    const cinemas = await listAllAdminCinemas();
    expect(cinemas).toHaveLength(2);
    expect(cinemas.map((item) => item.id)).toEqual([CINEMA_A, CINEMA_B]);
    expect(requestedUrls).toEqual([
      '/api/v1/cinemas?page=1&pageSize=100&sort=name%3Aasc',
      '/api/v1/cinemas?page=2&pageSize=100&sort=name%3Aasc',
    ]);
  });
});
