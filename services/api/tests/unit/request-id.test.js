import { describe, expect, it, vi } from 'vitest';
import { requestId } from '../../src/middlewares/request-id.js';

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function runRequestId(incomingId) {
  const req = {
    get: (name) =>
      name.toLowerCase() === 'x-request-id' ? incomingId : undefined,
  };
  const res = { setHeader: vi.fn() };
  const next = vi.fn();

  requestId(req, res, next);

  return { req, res, next };
}

describe('requestId', () => {
  it('dùng lại ID từ request và trả trong response header', () => {
    const { req, res, next } = runRequestId('request-from-proxy');

    expect(req.id).toBe('request-from-proxy');
    expect(res.setHeader).toHaveBeenCalledWith(
      'X-Request-Id',
      'request-from-proxy',
    );
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
  });

  it.each([
    ['thiếu header', undefined],
    ['header rỗng', ''],
  ])('sinh UUID khi %s', (_name, incomingId) => {
    const { req, res, next } = runRequestId(incomingId);

    expect(req.id).toMatch(UUID_V4_PATTERN);
    expect(res.setHeader).toHaveBeenCalledWith('X-Request-Id', req.id);
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
  });

  it('sinh ID khác nhau cho hai request thiếu header', () => {
    const first = runRequestId(undefined);
    const second = runRequestId(undefined);

    expect(first.req.id).not.toBe(second.req.id);
  });
});