import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createGenreService } from '../../src/modules/catalog/genre.service.js';
import { TestAppError } from '../helpers/test-app-error.js';

const GENRE = { id: '43cb7fb6-9ac9-4220-9589-9f3fd4505ee1', name: 'Hành động' };
const MISSING = { code: 'NOT_FOUND', status: 404, message: 'Không tìm thấy thể loại.' };
const CONFLICT = { code: 'INVALID_STATE', status: 409 };
let repository;
let service;

beforeEach(() => {
  repository = { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() };
  service = createGenreService(repository, TestAppError);
});

describe('genre service', () => {
  it.each([
    [1, 0, 0, []],
    [1, 1, 1, [GENRE]],
    [3, 21, 3, [GENRE]],
    [4, 30, 3, []],
  ])('returns page %i from %i genres', async (page, total, totalPages, rows) => {
    const query = { page, pageSize: 10 };
    repository.list.mockResolvedValue({ rows, total });
    await expect(service.list(query)).resolves.toEqual({
      data: rows,
      meta: { ...query, total, totalPages },
    });
    expect(repository.list).toHaveBeenCalledExactlyOnceWith(query);
  });

  it('returns the generated ID on create', async () => {
    repository.create.mockResolvedValue(GENRE);
    await expect(service.create({ name: GENRE.name })).resolves.toEqual(GENRE);
    expect(repository.create).toHaveBeenCalledExactlyOnceWith({ name: GENRE.name });
  });

  it('renames the requested genre without replacing it', async () => {
    const changes = { name: 'Kinh dị' };
    repository.update.mockResolvedValue({ ...GENRE, ...changes });
    await expect(service.update(GENRE.id, changes)).resolves.toEqual({ ...GENRE, ...changes });
    expect(repository.update).toHaveBeenCalledExactlyOnceWith(GENRE.id, changes);
  });

  it.each(['create', 'update'])('reports a unique name conflict on %s', async (method) => {
    repository[method].mockRejectedValue({ code: '23505', constraint: 'genres_name_unique' });
    const input = { name: GENRE.name };
    const result = method === 'create' ? service.create(input) : service.update(GENRE.id, input);
    await expect(result).rejects.toMatchObject({
      ...CONFLICT,
      message: 'Tên thể loại đã tồn tại.',
    });
  });

  it('returns 404 if the genre disappeared before the update', async () => {
    repository.update.mockResolvedValue(undefined);
    await expect(service.update(GENRE.id, { name: 'Hài' })).rejects.toMatchObject(MISSING);
  });

  it('returns no data after deleting an unused genre', async () => {
    repository.remove.mockResolvedValue(1);
    await expect(service.remove(GENRE.id)).resolves.toBeUndefined();
    expect(repository.remove).toHaveBeenCalledExactlyOnceWith(GENRE.id);
  });

  it('returns 404 when no row was deleted', async () => {
    repository.remove.mockResolvedValue(0);
    await expect(service.remove(GENRE.id)).rejects.toMatchObject(MISSING);
  });

  it('returns 409 for a genre still linked to movies', async () => {
    repository.remove.mockRejectedValue({
      code: '23503',
      constraint: 'movie_genres_genre_id_foreign',
    });
    await expect(service.remove(GENRE.id)).rejects.toMatchObject({
      ...CONFLICT,
      message: 'Không thể xóa thể loại đang được phim sử dụng.',
    });
  });

  it('passes unrelated constraint errors through to the shared error handler', async () => {
    const unique = { code: '23505', constraint: 'genres_pkey' };
    const foreign = { code: '23503', constraint: 'other_foreign' };
    repository.create.mockRejectedValue(unique);
    repository.remove.mockRejectedValue(foreign);
    await expect(service.create({ name: GENRE.name })).rejects.toBe(unique);
    await expect(service.remove(GENRE.id)).rejects.toBe(foreign);
  });
});
