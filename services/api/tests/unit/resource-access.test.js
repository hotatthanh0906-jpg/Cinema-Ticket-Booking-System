import { describe, expect, it, vi } from 'vitest';
import {
  assertCinemaScope,
  applyCinemaScope,
  assertResourceOwner,
  assertBookingReadAccess,
} from '../../src/utils/resource-access.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';

const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CINEMA = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TOKEN = 'test-only-guest-token';
const customer = { id: ID, role: 'customer', cinemaId: null };
function req(user, guestToken, cinemaScope, authorization) {
  return {
    user,
    cinemaScope,
    get: vi.fn((name) => ({ 'X-Guest-Token': guestToken, Authorization: authorization })[name]),
  };
}
function expectHidden(callback) {
  expect(callback).toThrow(
    expect.objectContaining({
      code: 'NOT_FOUND',
      status: 404,
      message: 'Không tìm thấy tài nguyên',
      details: [],
    }),
  );
}
describe('cinema scope helpers', () => {
  it('cùng rạp hoặc admin hợp lệ, UUID hoa thường cùng giá trị', () => {
    expect(() => assertCinemaScope(CINEMA, CINEMA.toUpperCase())).not.toThrow();
    expect(() => assertCinemaScope(null, OTHER)).not.toThrow();
  });
  it.each([OTHER, undefined, null, '', 'invalid'])(
    'rạp đích %j ngoài scope/sai luôn 404',
    (target) => {
      expectHidden(() => assertCinemaScope(CINEMA, target));
    },
  );
  it.each([undefined, '', 'invalid'])(
    'thiếu/sai scope %j không được mở toàn bộ dữ liệu',
    (scope) => {
      expect(() => assertCinemaScope(scope, CINEMA)).toThrow('Chưa cấu hình phạm vi rạp hợp lệ');
      expect(() => applyCinemaScope({ where: vi.fn() }, scope, 'r.cinemaId')).toThrow(
        'Chưa cấu hình phạm vi rạp hợp lệ',
      );
    },
  );
  it('query scope truyền giá trị ràng buộc, admin không thêm lọc', () => {
    const query = { where: vi.fn().mockReturnThis() };
    expect(applyCinemaScope(query, CINEMA, 'r.cinemaId')).toBe(query);
    expect(query.where).toHaveBeenCalledWith('r.cinemaId', CINEMA);
    query.where.mockClear();
    expect(applyCinemaScope(query, null, 'r.cinemaId')).toBe(query);
    expect(query.where).not.toHaveBeenCalled();
  });
  it.each([undefined, '', 'r.cinema_id OR 1=1', 'r.id; DELETE', 'a.b.c'])(
    'cột scope không hợp lệ %s bị chặn',
    (column) => {
      expect(() => applyCinemaScope({ where: vi.fn() }, CINEMA, column)).toThrow(
        'Cột phạm vi rạp không hợp lệ',
      );
    },
  );
});
describe('resource owner', () => {
  it('customer đúng chủ, không đọc guest header và không so sánh null', () => {
    const actor = req(customer, TOKEN);
    const resource = { userId: ID.toUpperCase(), guestTokenHash: null };
    expect(assertResourceOwner(actor, resource)).toBe(resource);
    expect(actor.get).not.toHaveBeenCalled();
  });
  it.each([
    [customer, { userId: OTHER }],
    [customer, { userId: null }],
    [customer, {}],
    [{ role: 'customer' }, {}],
    [null, { userId: null }],
    [{ ...customer, role: 'admin' }, { userId: ID }],
    [{ ...customer, role: 'manager', cinemaId: CINEMA }, { userId: ID }],
  ])('danh tính %j không phải chủ thì 404', (user, resource) => {
    expectHidden(() => assertResourceOwner(req(user, TOKEN), resource));
  });
  it.each([null, undefined, [], 'invalid'])('tài nguyên %j không tồn tại/sai kiểu', (resource) => {
    expectHidden(() => assertResourceOwner(req(customer), resource));
  });
  it('guest đúng token, hash hex hoa thường đều được', () => {
    const resource = { userId: null, guestTokenHash: hashOpaqueToken(TOKEN).toUpperCase() };
    expect(assertResourceOwner(req(undefined, TOKEN), resource)).toBe(resource);
  });
  it.each([undefined, null, '', '   ', 123, {}, 'wrong-test-token'])(
    'guest token %j không khớp luôn 404',
    (token) => {
      expectHidden(() =>
        assertResourceOwner(req(undefined, token), {
          userId: null,
          guestTokenHash: hashOpaqueToken(TOKEN),
        }),
      );
    },
  );
  it.each([undefined, null, '', 'abcd', 'x'.repeat(64), '0'.repeat(64), {}])(
    'guest hash %j thiếu/sai luôn 404',
    (hash) => {
      expectHidden(() => assertResourceOwner(req(undefined, TOKEN), { guestTokenHash: hash }));
    },
  );
  it('hash giữ nguyên token, không trim nội dung để biến token sai thành đúng', () => {
    const token = ` ${TOKEN} `;
    const resource = { guestTokenHash: hashOpaqueToken(token) };
    expect(assertResourceOwner(req(undefined, token), resource)).toBe(resource);
    expectHidden(() => assertResourceOwner(req(undefined, TOKEN), resource));
  });
  it('có user thì không fallback guest; tài nguyên gắn user không mở bằng guest', () => {
    const resource = { userId: null, guestTokenHash: hashOpaqueToken(TOKEN) };
    expectHidden(() => assertResourceOwner(req(customer, TOKEN), resource));
    expectHidden(() => assertResourceOwner(req(undefined, TOKEN), { ...resource, userId: ID }));
    expectHidden(() =>
      assertResourceOwner(req(undefined, TOKEN, undefined, 'Bearer unverified'), resource),
    );
  });
});
describe('booking detail access', () => {
  const booking = { userId: OTHER, cinemaId: CINEMA };
  it('admin đọc booking qua scope null, manager chỉ rạp mình', () => {
    expect(
      assertBookingReadAccess(req({ ...customer, role: 'admin' }, undefined, null), booking),
    ).toBe(booking);
    expect(
      assertBookingReadAccess(
        req({ ...customer, role: 'manager', cinemaId: CINEMA }, undefined, CINEMA),
        booking,
      ),
    ).toBe(booking);
  });
  it('manager ngoài rạp nhận 404, không được dùng scope của rạp khác', () => {
    const manager = { ...customer, role: 'manager', cinemaId: CINEMA };
    expectHidden(() =>
      assertBookingReadAccess(req(manager, undefined, CINEMA), { ...booking, cinemaId: OTHER }),
    );
    expect(() => assertBookingReadAccess(req(manager, undefined, OTHER), booking)).toThrow(
      'Phạm vi rạp không khớp danh tính đã xác thực',
    );
  });
  it.each([undefined, CINEMA])('admin scope %j chưa được thiết lập đúng thì đóng', (scope) => {
    expect(() =>
      assertBookingReadAccess(req({ ...customer, role: 'admin' }, undefined, scope), booking),
    ).toThrow();
  });
  it.each([booking, undefined])(
    'staff không xem chi tiết booking, bất kể tài nguyên tồn tại',
    (resource) => {
      expect(() =>
        assertBookingReadAccess(
          req({ ...customer, role: 'staff', cinemaId: CINEMA }, undefined, CINEMA),
          resource,
        ),
      ).toThrow(expect.objectContaining({ code: 'FORBIDDEN', status: 403 }));
    },
  );
  it('customer/guest đọc chi tiết vẫn theo quyền sở hữu', () => {
    const owned = { ...booking, userId: ID };
    expect(assertBookingReadAccess(req(customer), owned)).toBe(owned);
    expectHidden(() => assertBookingReadAccess(req(customer), booking));
    const guest = { ...booking, userId: null, guestTokenHash: hashOpaqueToken(TOKEN) };
    expect(assertBookingReadAccess(req(undefined, TOKEN), guest)).toBe(guest);
  });
  it('admin/manager không được dùng ngoại lệ đọc để thanh toán/giữ ghế', () => {
    for (const role of ['admin', 'manager']) {
      const identity = { ...customer, role, cinemaId: role === 'manager' ? CINEMA : null };
      expectHidden(() => assertResourceOwner(req(identity, TOKEN), { ...booking, userId: ID }));
    }
  });
  it('quản trị đọc booking không tồn tại vẫn 404', () => {
    expectHidden(() =>
      assertBookingReadAccess(req({ ...customer, role: 'admin' }, undefined, null), null),
    );
  });
});
