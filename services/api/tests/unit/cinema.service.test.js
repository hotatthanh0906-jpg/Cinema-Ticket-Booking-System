import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCinemaService } from '../../src/modules/catalog/cinema.service.js';
import { TestAppError } from '../helpers/test-app-error.js';

const ID = 'cff511e8-f884-47e7-8304-337f8d511b19';
const INPUT = { name: 'Rạp A', address: '12 Nguyễn Huệ', city: 'TP.HCM' };
const CINEMA = { id: ID, ...INPUT, phone: null };
const NOT_FOUND = { code: 'NOT_FOUND', status: 404 };
const CONFLICT = { code: 'INVALID_STATE', status: 409 };
let repository;
let service;

beforeEach(() => {
  repository = {
    list: vi.fn(),
    findById: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  };
  service = createCinemaService(repository, TestAppError);
});

describe('cinema service', () => {
  it.each([
    [0, 0],
    [20, 1],
    [21, 2],
  ])('computes pagination for %i cinemas', async (total, totalPages) => {
    const query = { page: 1, pageSize: 20, sort: 'city:desc' };
    const rows = total ? [CINEMA] : [];
    repository.list.mockResolvedValue({ rows, total });
    await expect(service.list(query)).resolves.toEqual({
      data: rows,
      meta: { page: 1, pageSize: 20, total, totalPages },
    });
    expect(repository.list).toHaveBeenCalledWith(query);
  });

  it('returns the requested cinema', async () => {
    repository.findById.mockResolvedValue(CINEMA);
    await expect(service.get(ID)).resolves.toEqual(CINEMA);
    expect(repository.findById).toHaveBeenCalledWith(ID);
  });

  it('returns the stored cinema after creation', async () => {
    repository.create.mockResolvedValue(CINEMA);
    await expect(service.create(INPUT)).resolves.toEqual(CINEMA);
    expect(repository.create).toHaveBeenCalledWith(INPUT);
  });

  it('only sends the requested changes to the repository', async () => {
    const changes = { phone: '02800000000' };
    repository.update.mockResolvedValue({ ...CINEMA, ...changes });
    await expect(service.update(ID, changes)).resolves.toEqual({ ...CINEMA, ...changes });
    expect(repository.update).toHaveBeenCalledWith(ID, changes);
  });

  it('returns no payload after deleting an unreferenced cinema', async () => {
    repository.remove.mockResolvedValue(1);
    await expect(service.remove(ID)).resolves.toBeUndefined();
    expect(repository.remove).toHaveBeenCalledWith(ID);
  });

  it('reports missing cinemas on read', async () => {
    repository.findById.mockResolvedValue(undefined);
    await expect(service.get(ID)).rejects.toMatchObject(NOT_FOUND);
  });

  it('reports missing cinemas on update', async () => {
    repository.update.mockResolvedValue(undefined);
    await expect(service.update(ID, INPUT)).rejects.toMatchObject(NOT_FOUND);
  });

  it('reports missing cinemas on delete', async () => {
    repository.remove.mockResolvedValue(0);
    await expect(service.remove(ID)).rejects.toMatchObject(NOT_FOUND);
  });

  it.each(['create', 'update'])('maps duplicate names to 409 on %s', async (method) => {
    repository[method].mockRejectedValue({ code: '23505', constraint: 'cinemas_name_unique' });
    const result = method === 'create' ? service.create(INPUT) : service.update(ID, INPUT);
    await expect(result).rejects.toMatchObject({ ...CONFLICT, message: 'Tên cụm rạp đã tồn tại.' });
  });

  it('maps a foreign key conflict to 409 without leaking SQL details', async () => {
    repository.remove.mockRejectedValue({ code: '23503', detail: 'private database details' });
    await expect(service.remove(ID)).rejects.toMatchObject({
      ...CONFLICT,
      message: 'Không thể xóa cụm rạp đang có dữ liệu liên kết.',
    });
  });

  it('does not misreport unrelated constraints as a duplicate name', async () => {
    const error = { code: '23505', constraint: 'cinemas_pkey' };
    repository.create.mockRejectedValue(error);
    await expect(service.create(INPUT)).rejects.toBe(error);
  });

  it('propagates unexpected database errors to the error middleware', async () => {
    const error = new Error('connection unavailable');
    repository.remove.mockRejectedValue(error);
    await expect(service.remove(ID)).rejects.toBe(error);
  });
});
