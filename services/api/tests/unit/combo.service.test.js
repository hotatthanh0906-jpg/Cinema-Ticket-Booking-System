import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createComboService } from '../../src/modules/catalog/combo.service.js';
import { TestAppError } from '../helpers/test-app-error.js';

const ID = 'cf369e57-1f88-42e0-9370-cf4e9f847c63';
const COMBO = {
  id: ID,
  name: 'Bắp nước',
  description: null,
  price: 59000,
  imageUrl: null,
  isActive: true,
};
let repository;
let service;

beforeEach(() => {
  repository = { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() };
  service = createComboService(repository, TestAppError);
});

describe('combo service', () => {
  it('lists with pagination meta', async () => {
    const query = { page: 1, pageSize: 20, sort: 'price:asc' };
    repository.list.mockResolvedValue({ rows: [COMBO], total: 41 });
    await expect(service.list(query)).resolves.toEqual({
      data: [COMBO],
      meta: { page: 1, pageSize: 20, total: 41, totalPages: 3 },
    });
    expect(repository.list).toHaveBeenCalledWith(query);
  });

  it('returns zero pages for an empty list', async () => {
    repository.list.mockResolvedValue({ rows: [], total: 0 });
    const result = await service.list({ page: 1, pageSize: 20 });
    expect(result.meta.totalPages).toBe(0);
  });

  it('creates active by default and respects an explicit false', async () => {
    repository.create.mockResolvedValue(COMBO);
    await service.create({ name: 'A', price: 0 });
    expect(repository.create).toHaveBeenLastCalledWith({ name: 'A', price: 0, isActive: true });
    await service.create({ name: 'B', price: 0, isActive: false });
    expect(repository.create).toHaveBeenLastCalledWith({ name: 'B', price: 0, isActive: false });
  });

  it('updates and returns the DTO, 404 when missing', async () => {
    repository.update.mockResolvedValueOnce({ ...COMBO, isActive: false });
    await expect(service.update(ID, { isActive: false })).resolves.toMatchObject({
      isActive: false,
    });
    repository.update.mockResolvedValueOnce(undefined);
    await expect(service.update(ID, { price: 1 })).rejects.toMatchObject({ status: 404 });
  });

  it('removes a combo', async () => {
    repository.remove.mockResolvedValue(1);
    await expect(service.remove(ID)).resolves.toBeUndefined();
  });

  it('returns 404 when removing an unknown combo', async () => {
    repository.remove.mockResolvedValue(0);
    await expect(service.remove(ID)).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });

  it('maps a referenced combo to 409', async () => {
    repository.remove.mockRejectedValue({ code: '23503' });
    await expect(service.remove(ID)).rejects.toMatchObject({ code: 'INVALID_STATE', status: 409 });
  });

  it('rethrows unrelated errors', async () => {
    const failure = new Error('db down');
    repository.remove.mockRejectedValue(failure);
    await expect(service.remove(ID)).rejects.toBe(failure);
  });
});
