import { describe, expect, it, vi } from 'vitest';
import { authorize, allowGuestOrCustomer } from '../../src/middlewares/authorize.js';
import { scopeToCinema } from '../../src/middlewares/scope-to-cinema.js';

const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CINEMA = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ROLES = ['customer', 'staff', 'manager', 'admin'];
function user(role) {
  return { id: ID, role, cinemaId: ['staff', 'manager'].includes(role) ? CINEMA : null };
}
function run(middleware, identity, header) {
  const req = {
    user: identity,
    cinemaScope: 'stale-scope',
    body: { cinemaId: ID },
    query: { cinemaId: ID },
    params: { cinemaId: ID },
    get: () => header,
  };
  const next = vi.fn();
  middleware(req, {}, next);
  return { req, next };
}
describe('authorize', () => {
  it.each(ROLES.flatMap((allowed) => ROLES.map((actual) => [allowed, actual])))(
    'cho %s, user %s',
    (allowed, actual) => {
      const { next } = run(authorize(allowed), user(actual));
      if (allowed === actual) expect(next).toHaveBeenCalledWith();
      else
        expect(next).toHaveBeenCalledWith(
          expect.objectContaining({ code: 'FORBIDDEN', status: 403 }),
        );
    },
  );
  it('chấp nhận nhiều role và role trùng', () => {
    expect(
      run(authorize('admin', 'manager', 'admin'), user('manager')).next,
    ).toHaveBeenCalledWith();
  });
  it.each([[], ['guest'], [undefined], ['admin', 'unknown'], [['admin']]].map((roles) => [roles]))(
    'role cấu hình %j lỗi ngay lúc tạo route',
    (roles) => {
      expect(() => authorize(...roles)).toThrow('Danh sách vai trò authorize không hợp lệ');
    },
  );
  it.each([undefined, null, {}, { id: 'bad', role: 'admin' }, { id: ID, role: 'guest' }])(
    'danh tính %j chưa xác thực',
    (identity) => {
      expect(run(authorize('admin'), identity).next).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'UNAUTHENTICATED', status: 401 }),
      );
    },
  );
});
describe('allowGuestOrCustomer', () => {
  it.each([undefined, user('customer'), ...ROLES.slice(1).map(user)])(
    'guest/customer và role %j',
    (identity) => {
      const { next } = run(allowGuestOrCustomer, identity);
      if (!identity || identity.role === 'customer') expect(next).toHaveBeenCalledWith();
      else
        expect(next).toHaveBeenCalledWith(
          expect.objectContaining({ code: 'FORBIDDEN', status: 403 }),
        );
    },
  );
  it.each(['', 'Bearer invalid'])('không coi Bearer chưa được xác thực là guest', (header) => {
    expect(run(allowGuestOrCustomer, undefined, header).next).toHaveBeenCalledWith(
      expect.objectContaining({ status: 401 }),
    );
  });
});
describe('scopeToCinema', () => {
  it.each(['staff', 'manager'])(
    '%s chỉ lấy scope từ danh tính, bỏ qua body/query/params',
    (role) => {
      const { req, next } = run(scopeToCinema, user(role));
      expect(next).toHaveBeenCalledWith();
      expect(req.cinemaScope).toBe(CINEMA);
    },
  );
  it('admin có scope null tường minh', () => {
    const { req, next } = run(scopeToCinema, user('admin'));
    expect(req.cinemaScope).toBeNull();
    expect(next).toHaveBeenCalledWith();
  });
  it('customer không được dùng scope vận hành', () => {
    const { req, next } = run(scopeToCinema, user('customer'));
    expect(req.cinemaScope).toBeUndefined();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: 'FORBIDDEN', status: 403 }));
  });
  it.each([
    undefined,
    null,
    {},
    { id: ID, role: 'manager' },
    { id: ID, role: 'staff', cinemaId: 'bad' },
  ])('scope danh tính %j fail-closed', (identity) => {
    const { req, next } = run(scopeToCinema, identity);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 401 }));
    expect(req.cinemaScope).toBeUndefined();
  });
});
