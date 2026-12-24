import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPriceRuleService } from '../../src/modules/catalog/price-rule.service.js';
import { TestAppError } from '../helpers/test-app-error.js';

const CINEMA_ID = 'dded0353-405a-4b3a-a4a7-322b6b361496';
const ID = 'cf369e57-1f88-42e0-9370-cf4e9f847c63';
const RULE = {
  id: ID,
  cinemaId: CINEMA_ID,
  format: '2D',
  seatType: 'vip',
  dayType: 'weekday',
  price: 90000,
};
const QUERY = { page: 2, pageSize: 10, sort: 'price:desc' };
let repository;
let tx;
let service;

beforeEach(() => {
  tx = {
    update: vi.fn().mockResolvedValue({ ...RULE, price: 95000 }),
    remove: vi.fn().mockResolvedValue(1),
    hasUncovered: vi.fn().mockResolvedValue(false),
  };
  repository = {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    withGuard: vi.fn((id, operation) => operation(RULE, tx)),
  };
  service = createPriceRuleService(repository, TestAppError);
});

describe('price rule list', () => {
  it('returns pagination meta for an admin and a manager', async () => {
    repository.list.mockResolvedValue({ rows: [RULE], total: 25 });
    const expected = { data: [RULE], meta: { page: 2, pageSize: 10, total: 25, totalPages: 3 } };
    await expect(service.list(QUERY, null)).resolves.toEqual(expected);
    await expect(service.list(QUERY, CINEMA_ID)).resolves.toEqual(expected);
    expect(repository.list).toHaveBeenNthCalledWith(1, QUERY, null);
    expect(repository.list).toHaveBeenNthCalledWith(2, QUERY, CINEMA_ID);
  });

  it.each([undefined, '', 'not-a-uuid', 5])('fails closed for scope %j', async (scope) => {
    await expect(service.list(QUERY, scope)).rejects.toMatchObject({
      code: 'FORBIDDEN',
      status: 403,
    });
    expect(repository.list).not.toHaveBeenCalled();
  });
});

describe('price rule create', () => {
  it('defaults cinemaId to null', async () => {
    repository.create.mockResolvedValue(RULE);
    await service.create({ seatType: 'vip', price: 1 });
    expect(repository.create).toHaveBeenCalledWith({ seatType: 'vip', price: 1, cinemaId: null });
  });

  it('maps a duplicate key to 409', async () => {
    repository.create.mockRejectedValue({
      code: '23505',
      constraint: 'price_rules_unique_scope',
    });
    await expect(service.create({})).rejects.toMatchObject({ code: 'INVALID_STATE', status: 409 });
  });

  it('maps an unknown cinema to 422', async () => {
    repository.create.mockRejectedValue({
      code: '23503',
      constraint: 'price_rules_cinema_id_foreign',
    });
    await expect(service.create({ cinemaId: ID })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      status: 422,
    });
  });

  it('rethrows unrelated errors', async () => {
    const failure = new Error('db down');
    repository.create.mockRejectedValue(failure);
    await expect(service.create({})).rejects.toBe(failure);
  });
});

describe('price rule update', () => {
  it('updates a price-only change without the guard', async () => {
    repository.update.mockResolvedValue({ ...RULE, price: 1 });
    await expect(service.update(ID, { price: 1 })).resolves.toMatchObject({ price: 1 });
    expect(repository.withGuard).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown id on both paths', async () => {
    repository.update.mockResolvedValue(undefined);
    await expect(service.update(ID, { price: 1 })).rejects.toMatchObject({ status: 404 });
    repository.withGuard.mockResolvedValue(null);
    await expect(service.update(ID, { format: '3D' })).rejects.toMatchObject({ status: 404 });
  });

  it('checks coverage of the old key when the key moves', async () => {
    tx.update.mockResolvedValue({ ...RULE, format: '3D' });
    await expect(service.update(ID, { format: '3D' })).resolves.toMatchObject({ format: '3D' });
    expect(tx.hasUncovered).toHaveBeenCalledWith(RULE);
  });

  it('skips the check when the key is rewritten to itself', async () => {
    tx.update.mockResolvedValue(RULE);
    await service.update(ID, { format: '2D' });
    expect(tx.hasUncovered).not.toHaveBeenCalled();
  });

  it('rejects with 409 when a move loses coverage', async () => {
    tx.update.mockResolvedValue({ ...RULE, cinemaId: null });
    tx.hasUncovered.mockResolvedValue(true);
    await expect(service.update(ID, { cinemaId: null })).rejects.toMatchObject({
      code: 'INVALID_STATE',
      status: 409,
    });
  });

  it('maps a duplicate target key inside the guard to 409', async () => {
    tx.update.mockRejectedValue({ code: '23505', constraint: 'price_rules_unique_scope' });
    await expect(service.update(ID, { seatType: 'standard' })).rejects.toMatchObject({
      status: 409,
    });
    expect(tx.hasUncovered).not.toHaveBeenCalled();
  });
});

describe('price rule remove', () => {
  it('deletes when coverage remains', async () => {
    await expect(service.remove(ID)).resolves.toBeUndefined();
    expect(tx.remove).toHaveBeenCalledWith(ID);
  });

  it('throws 409 from inside the guard so the transaction rolls back', async () => {
    tx.hasUncovered.mockResolvedValue(true);
    await expect(service.remove(ID)).rejects.toMatchObject({ code: 'INVALID_STATE', status: 409 });
    expect(tx.remove).toHaveBeenCalledTimes(1);
  });

  it('returns 404 for an unknown id', async () => {
    repository.withGuard.mockResolvedValue(null);
    await expect(service.remove(ID)).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });
});

describe('price rule lock contention', () => {
  it.each(['55P03', '40P01'])('maps %s to 409 on DELETE', async (code) => {
    tx.hasUncovered.mockRejectedValue({ code });
    await expect(service.remove(ID)).rejects.toMatchObject({ code: 'INVALID_STATE', status: 409 });
  });

  it.each(['55P03', '40P01'])('maps %s to 409 on a key-moving PATCH', async (code) => {
    tx.update.mockResolvedValue({ ...RULE, format: '3D' });
    tx.hasUncovered.mockRejectedValue({ code });
    await expect(service.update(ID, { format: '3D' })).rejects.toMatchObject({
      code: 'INVALID_STATE',
      status: 409,
    });
  });

  it('does not touch show locks for a same-key rewrite', async () => {
    tx.update.mockResolvedValue(RULE);
    await service.update(ID, { seatType: 'vip' });
    expect(tx.hasUncovered).not.toHaveBeenCalled();
  });

  it('keeps unrelated database errors unchanged', async () => {
    const failure = Object.assign(new Error('boom'), { code: '57014' });
    tx.hasUncovered.mockRejectedValue(failure);
    await expect(service.remove(ID)).rejects.toBe(failure);
  });
});
