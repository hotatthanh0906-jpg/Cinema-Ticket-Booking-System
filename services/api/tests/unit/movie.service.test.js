import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMovieService } from '../../src/modules/catalog/movie.service.js';
import { TestAppError } from '../helpers/test-app-error.js';

const ID = '5411f2a3-5335-4b08-8b61-e6c634d2345f';
const GENRE = { id: '59df75df-38f5-4841-984d-5ba3303bfc7d', name: 'Hài' };
const FIELDS = {
  title: 'Đại Náo Phố Ăn Vặt',
  durationMinutes: 105,
  status: 'now_showing',
  ageRating: 'T13',
};
const INPUT = { ...FIELDS, genreIds: [GENRE.id] };
const MOVIE = { id: ID, ...FIELDS, genres: [GENRE] };
const MISSING = { code: 'NOT_FOUND', status: 404 };
const CONFLICT = { code: 'INVALID_STATE', status: 409 };
let repository;
let tx;
let service;

beforeEach(() => {
  tx = {
    lockGenreIds: vi.fn().mockResolvedValue([GENRE.id]),
    lockMovie: vi.fn().mockResolvedValue({ id: ID, durationMinutes: FIELDS.durationMinutes }),
    hasShowtimes: vi.fn().mockResolvedValue(false),
    create: vi.fn().mockResolvedValue(ID),
    update: vi.fn(),
    setGenres: vi.fn(),
    findById: vi.fn().mockResolvedValue(MOVIE),
  };
  repository = {
    transaction: vi.fn((operation) => operation(tx)),
    list: vi.fn(),
    findById: vi.fn(),
    remove: vi.fn(),
  };
  service = createMovieService(repository, TestAppError);
});

describe('movie reads', () => {
  it('normalizes the search term while keeping other filters and paging intact', async () => {
    const query = {
      q: '  ĐẠI   NÁO ',
      genreId: GENRE.id,
      status: 'now_showing',
      page: 2,
      pageSize: 10,
    };
    repository.list.mockResolvedValue({ rows: [MOVIE], total: 11 });
    await expect(service.list(query)).resolves.toEqual({
      data: [MOVIE],
      meta: { page: 2, pageSize: 10, total: 11, totalPages: 2 },
    });
    expect(repository.list).toHaveBeenCalledWith({ ...query, q: 'dai nao' });
    expect(query.q).toBe('  ĐẠI   NÁO ');
  });

  it('does not add a status or title filter to an unfiltered request', async () => {
    repository.list.mockResolvedValue({ rows: [], total: 0 });
    const query = { page: 1, pageSize: 20 };
    await expect(service.list(query)).resolves.toMatchObject({ data: [], meta: { totalPages: 0 } });
    expect(repository.list).toHaveBeenCalledWith(query);
  });

  it('returns the requested movie with its genres', async () => {
    repository.findById.mockResolvedValue(MOVIE);
    await expect(service.get(ID)).resolves.toEqual(MOVIE);
    expect(repository.findById).toHaveBeenCalledWith(ID);
  });

  it('reports 404 when the movie does not exist', async () => {
    repository.findById.mockResolvedValue(undefined);
    await expect(service.get(ID)).rejects.toMatchObject(MISSING);
  });
});

describe('movie and genre transactions', () => {
  it('creates a searchable movie and links the genres in one transaction', async () => {
    await expect(service.create(INPUT)).resolves.toEqual(MOVIE);
    expect(repository.transaction).toHaveBeenCalledTimes(1);
    expect(tx.lockGenreIds).toHaveBeenCalledWith(INPUT.genreIds);
    expect(tx.create).toHaveBeenCalledWith({ ...FIELDS, titleSearch: 'dai nao pho an vat' });
    expect(tx.setGenres).toHaveBeenCalledWith(ID, INPUT.genreIds);
    expect(tx.findById).toHaveBeenCalledWith(ID);
  });

  it.each(['create', 'update'])(
    'reports all invalid genre positions before %s writes',
    async (method) => {
      const input = { ...INPUT, genreIds: [ID, GENRE.id, '4a6eb34c-89cd-448b-96db-c643eee7b1b0'] };
      const result = method === 'create' ? service.create(input) : service.update(ID, input);
      await expect(result).rejects.toMatchObject({
        status: 422,
        code: 'VALIDATION_ERROR',
        details: [{ field: 'genreIds.0' }, { field: 'genreIds.2' }],
      });
      expect(tx[method]).not.toHaveBeenCalled();
      expect(tx.setGenres).not.toHaveBeenCalled();
    },
  );

  it('returns 404 before touching the genre list of a missing film', async () => {
    tx.lockMovie.mockResolvedValue(undefined);
    await expect(service.update(ID, INPUT)).rejects.toMatchObject(MISSING);
    expect(tx.lockGenreIds).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('updates the search title on rename without rewriting omitted genres', async () => {
    await service.update(ID, { title: 'Đêm Trước Bình Minh' });
    expect(tx.update).toHaveBeenCalledWith(ID, {
      title: 'Đêm Trước Bình Minh',
      titleSearch: 'dem truoc binh minh',
    });
    expect(tx.lockGenreIds).not.toHaveBeenCalled();
    expect(tx.setGenres).not.toHaveBeenCalled();
  });

  it('clears optional fields without modifying the title or other attributes', async () => {
    const changes = { releaseDate: null, trailerUrl: null };
    await service.update(ID, changes);
    expect(tx.update).toHaveBeenCalledWith(ID, changes);
    expect(tx.hasShowtimes).not.toHaveBeenCalled();
  });

  it('locks the movie before replacing just its genres', async () => {
    await service.update(ID, { genreIds: INPUT.genreIds });
    expect(tx.lockMovie).toHaveBeenCalledWith(ID);
    expect(tx.lockMovie).toHaveBeenCalledBefore(tx.setGenres);
    expect(tx.setGenres).toHaveBeenCalledWith(ID, INPUT.genreIds);
  });

  it('permits a duration change before scheduling', async () => {
    await service.update(ID, { durationMinutes: 90 });
    expect(tx.hasShowtimes).toHaveBeenCalledWith(ID);
    expect(tx.update).toHaveBeenCalledWith(ID, { durationMinutes: 90 });
  });

  it('permits the same duration in an update to a scheduled film', async () => {
    tx.hasShowtimes.mockResolvedValue(true);
    const changes = { title: 'Phim mới', durationMinutes: FIELDS.durationMinutes };
    await service.update(ID, changes);
    expect(tx.update).toHaveBeenCalledWith(ID, { ...changes, titleSearch: 'phim moi' });
  });

  it('rejects the entire request when the duration of a scheduled movie changes', async () => {
    tx.hasShowtimes.mockResolvedValue(true);
    await expect(service.update(ID, { ...INPUT, durationMinutes: 90 })).rejects.toMatchObject(
      CONFLICT,
    );
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.setGenres).not.toHaveBeenCalled();
  });

  it.each(['create', 'update'])('propagates link errors so %s rolls back', async (method) => {
    const failure = new Error('link failed');
    tx.setGenres.mockRejectedValue(failure);
    const result = method === 'create' ? service.create(INPUT) : service.update(ID, INPUT);
    await expect(result).rejects.toBe(failure);
    expect(tx.findById).not.toHaveBeenCalled();
  });
});

describe('movie deletion', () => {
  it('returns no body after deletion', async () => {
    repository.remove.mockResolvedValue(1);
    await expect(service.remove(ID)).resolves.toBeUndefined();
    expect(repository.remove).toHaveBeenCalledWith(ID);
  });

  it('returns 404 when the movie was already deleted', async () => {
    repository.remove.mockResolvedValue(0);
    await expect(service.remove(ID)).rejects.toMatchObject(MISSING);
  });

  it('maps a showtime reference to INVALID_STATE', async () => {
    repository.remove.mockRejectedValue({
      code: '23503',
      constraint: 'showtimes_movie_id_foreign',
    });
    await expect(service.remove(ID)).rejects.toMatchObject(CONFLICT);
  });

  it('propagates unrelated errors', async () => {
    const other = { code: '23503', constraint: 'other_foreign' };
    repository.remove.mockRejectedValue(other);
    await expect(service.remove(ID)).rejects.toBe(other);
  });
});
