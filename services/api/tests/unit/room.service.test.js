import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoomService } from '../../src/modules/catalog/room.service.js';
import { TestAppError } from '../helpers/test-app-error.js';

const CINEMA_ID = 'dded0353-405a-4b3a-a4a7-322b6b361496';
const ID = 'cf369e57-1f88-42e0-9370-cf4e9f847c63';
const ROOM = { id: ID, cinemaId: CINEMA_ID, name: 'Phòng 1', status: 'active' };
const QUERY = { page: 2, pageSize: 10, sort: 'status:desc' };
const MISSING = { code: 'NOT_FOUND', status: 404 };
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
  service = createRoomService(repository, TestAppError);
});

describe('room seat replacement', () => {
  const seat = { row: 'A', number: 1, type: 'standard', colSpan: 1 };
  const existing = { ...seat, id: 'first' };
  const newSeat = { ...seat, number: 2 };
  let tx;

  beforeEach(() => {
    tx = {
      hasSales: vi.fn().mockResolvedValue(false),
      lockSeats: vi.fn().mockResolvedValue([existing]),
      hasReferences: vi.fn().mockResolvedValue(false),
      apply: vi.fn().mockResolvedValue([{ ...newSeat, id: 'second' }]),
    };
    repository.withSeatTransaction = vi.fn((id, operation) => operation(ROOM, tx));
  });

  it('returns 404 when the locked room does not exist', async () => {
    repository.withSeatTransaction.mockResolvedValue(null);
    await expect(service.replaceSeats(ID, [seat])).rejects.toMatchObject(MISSING);
    expect(tx.apply).not.toHaveBeenCalled();
  });

  it('rejects an on-sale or ticketed room before modifying seats', async () => {
    tx.hasSales.mockResolvedValue(true);
    await expect(service.replaceSeats(ID, [newSeat])).rejects.toMatchObject(CONFLICT);
    expect(tx.lockSeats).not.toHaveBeenCalled();
    expect(tx.apply).not.toHaveBeenCalled();
  });

  it('writes only the differences inside the room transaction', async () => {
    const result = await service.replaceSeats(ID, [newSeat]);
    expect(repository.withSeatTransaction).toHaveBeenCalledWith(ID, expect.any(Function));
    expect(tx.hasReferences).toHaveBeenCalledWith(['first']);
    expect(tx.apply).toHaveBeenCalledWith({
      upserts: [newSeat],
      removedIds: ['first'],
      changedIds: [],
    });
    expect(result).toEqual({ ...ROOM, seats: [{ ...newSeat, id: 'second' }] });
  });

  it('does not touch timestamps or references for a repeated PUT', async () => {
    await expect(service.replaceSeats(ID, [seat])).resolves.toEqual({ ...ROOM, seats: [existing] });
    expect(tx.hasReferences).not.toHaveBeenCalled();
    expect(tx.apply).not.toHaveBeenCalled();
  });

  it.each([
    ['removing', newSeat],
    ['changing the type of', { ...seat, type: 'vip' }],
  ])('prevents %s a linked seat', async (_, replacement) => {
    tx.hasReferences.mockResolvedValue(true);
    await expect(service.replaceSeats(ID, [replacement])).rejects.toMatchObject(CONFLICT);
    expect(tx.hasReferences).toHaveBeenCalledWith(['first']);
    expect(tx.apply).not.toHaveBeenCalled();
  });

  it('can add a seat without rewriting a linked seat', async () => {
    await service.replaceSeats(ID, [seat, newSeat]);
    expect(tx.hasReferences).not.toHaveBeenCalled();
    expect(tx.apply).toHaveBeenCalledWith({ upserts: [newSeat], removedIds: [], changedIds: [] });
  });

  it('maps a foreign key violation on write to a business conflict', async () => {
    tx.apply.mockRejectedValue({ code: '23503' });
    await expect(service.replaceSeats(ID, [newSeat])).rejects.toMatchObject(CONFLICT);
  });

  it('propagates unexpected write errors for rollback and central error handling', async () => {
    const failure = new Error('write failed');
    tx.apply.mockRejectedValue(failure);
    await expect(service.replaceSeats(ID, [newSeat])).rejects.toBe(failure);
  });
});

describe('room service', () => {
  it('paginates within the manager scope', async () => {
    repository.list.mockResolvedValue({ rows: [ROOM], total: 11 });
    await expect(service.list(CINEMA_ID, QUERY, CINEMA_ID)).resolves.toEqual({
      data: [ROOM],
      meta: { page: 2, pageSize: 10, total: 11, totalPages: 2 },
    });
    expect(repository.list).toHaveBeenCalledWith(CINEMA_ID, QUERY, CINEMA_ID);
  });

  it('returns an empty page for an existing cinema with no rooms', async () => {
    repository.list.mockResolvedValue({ rows: [], total: 0 });
    await expect(service.list(CINEMA_ID, QUERY, null)).resolves.toMatchObject({
      data: [],
      meta: { total: 0, totalPages: 0 },
    });
  });

  it('hides a missing or inaccessible cinema', async () => {
    repository.list.mockResolvedValue(null);
    await expect(service.list(CINEMA_ID, QUERY, ID)).rejects.toMatchObject(MISSING);
  });

  it('does not query rooms if the scope was omitted', async () => {
    await expect(service.list(CINEMA_ID, QUERY)).rejects.toMatchObject(MISSING);
    await expect(service.get(ID)).rejects.toMatchObject(MISSING);
    expect(repository.list).not.toHaveBeenCalled();
    expect(repository.findById).not.toHaveBeenCalled();
  });

  it.each([null, CINEMA_ID])(
    'passes the scope %s through to the room and seat lookup',
    async (scope) => {
      const detail = { ...ROOM, seats: [] };
      repository.findById.mockResolvedValue(detail);
      await expect(service.get(ID, scope)).resolves.toEqual(detail);
      expect(repository.findById).toHaveBeenCalledWith(ID, scope);
    },
  );

  it('hides a missing or inaccessible room', async () => {
    repository.findById.mockResolvedValue(null);
    await expect(service.get(ID, CINEMA_ID)).rejects.toMatchObject(MISSING);
  });

  it('creates the room under the supplied cinema', async () => {
    repository.create.mockResolvedValue(ROOM);
    await expect(service.create(CINEMA_ID, { name: ROOM.name })).resolves.toEqual(ROOM);
    expect(repository.create).toHaveBeenCalledWith(CINEMA_ID, { name: ROOM.name });
  });

  it('reports a missing parent on create', async () => {
    repository.create.mockRejectedValue({ code: '23503', constraint: 'rooms_cinema_id_foreign' });
    await expect(service.create(CINEMA_ID, { name: ROOM.name })).rejects.toMatchObject(MISSING);
  });

  it.each(['create', 'update'])(
    'reports a duplicate name within a cinema on %s',
    async (method) => {
      repository[method].mockRejectedValue({
        code: '23505',
        constraint: 'rooms_cinema_id_name_unique',
      });
      await expect(
        service[method](method === 'create' ? CINEMA_ID : ID, { name: ROOM.name }),
      ).rejects.toMatchObject(CONFLICT);
    },
  );

  it('updates only the supplied fields', async () => {
    const changes = { status: 'inactive' };
    repository.update.mockResolvedValue({ ...ROOM, ...changes });
    await expect(service.update(ID, changes)).resolves.toEqual({ ...ROOM, ...changes });
    expect(repository.update).toHaveBeenCalledWith(ID, changes);
  });

  it('reports a missing room on update', async () => {
    repository.update.mockResolvedValue(undefined);
    await expect(service.update(ID, { name: 'IMAX' })).rejects.toMatchObject(MISSING);
  });

  it('returns no payload when deleting an unused room', async () => {
    repository.remove.mockResolvedValue(1);
    await expect(service.remove(ID)).resolves.toBeUndefined();
    expect(repository.remove).toHaveBeenCalledWith(ID);
  });

  it('reports a missing room on delete', async () => {
    repository.remove.mockResolvedValue(0);
    await expect(service.remove(ID)).rejects.toMatchObject(MISSING);
  });

  it('blocks deletion of referenced rooms', async () => {
    repository.remove.mockRejectedValue({ code: '23503', constraint: 'showtimes_room_id_foreign' });
    await expect(service.remove(ID)).rejects.toMatchObject(CONFLICT);
  });

  it('propagates unrelated errors to the shared error handler', async () => {
    const error = Object.assign(new Error('database failure'), {
      code: '23505',
      constraint: 'rooms_pkey',
    });
    repository.create.mockRejectedValue(error);
    repository.remove.mockRejectedValue(error);
    await expect(service.create(CINEMA_ID, { name: ROOM.name })).rejects.toBe(error);
    await expect(service.remove(ID)).rejects.toBe(error);
  });
});
