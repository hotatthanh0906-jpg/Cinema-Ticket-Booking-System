import { Router } from 'express';
import { z } from 'zod';
import { createCinemaController } from './cinema.controller.js';
import { createCinemaRepository } from './cinema.repository.js';
import { createCinemaService } from './cinema.service.js';
import { createRoomController } from './room.controller.js';
import { createRoomRepository } from './room.repository.js';
import { createRoomService } from './room.service.js';
import {
  cinemaIdParamsSchema,
  cinemaListQuerySchema,
  createCinemaSchema,
  createRoomSchema,
  idParamsSchema,
  replaceSeatsSchema,
  roomListQuerySchema,
  updateCinemaSchema,
  updateRoomSchema,
} from './schema.js';

// Mount under /api/v1 with the core service's database and shared middleware.
export function createCatalogRouter({
  db,
  AppError,
  authenticate,
  authorize,
  scopeToCinema,
  validate,
}) {
  const router = Router();
  const cinema = createCinemaController(createCinemaService(createCinemaRepository(db), AppError));
  const room = createRoomController(createRoomService(createRoomRepository(db), AppError));
  const admin = [authenticate, authorize('admin')];
  const readRooms = [authenticate, authorize('manager', 'admin'), scopeToCinema];
  const byId = validate(z.object({ params: idParamsSchema }));

  router.get('/cinemas', validate(z.object({ query: cinemaListQuerySchema })), cinema.list);
  router.get('/cinemas/:id', byId, cinema.get);
  router.post('/cinemas', admin, validate(z.object({ body: createCinemaSchema })), cinema.create);
  router.patch(
    '/cinemas/:id',
    admin,
    validate(z.object({ params: idParamsSchema, body: updateCinemaSchema })),
    cinema.update,
  );
  router.delete('/cinemas/:id', admin, byId, cinema.remove);

  router.get(
    '/cinemas/:cinemaId/rooms',
    readRooms,
    validate(z.object({ params: cinemaIdParamsSchema, query: roomListQuerySchema })),
    room.list,
  );
  router.post(
    '/cinemas/:cinemaId/rooms',
    admin,
    validate(z.object({ params: cinemaIdParamsSchema, body: createRoomSchema })),
    room.create,
  );
  router.get('/rooms/:id', readRooms, byId, room.get);
  router.patch(
    '/rooms/:id',
    admin,
    validate(z.object({ params: idParamsSchema, body: updateRoomSchema })),
    room.update,
  );
  router.delete('/rooms/:id', admin, byId, room.remove);
  router.put(
    '/rooms/:id/seats',
    admin,
    validate(z.object({ params: idParamsSchema, body: replaceSeatsSchema })),
    room.replaceSeats,
  );

  return router;
}
