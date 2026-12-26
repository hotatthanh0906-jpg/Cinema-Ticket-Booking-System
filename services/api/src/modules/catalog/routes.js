import { Router } from 'express';
import { z } from 'zod';
import { createCinemaController } from './cinema.controller.js';
import { createCinemaRepository } from './cinema.repository.js';
import { createCinemaService } from './cinema.service.js';
import { createRoomController } from './room.controller.js';
import { createRoomRepository } from './room.repository.js';
import { createRoomService } from './room.service.js';
import { createGenreController } from './genre.controller.js';
import { createGenreRepository } from './genre.repository.js';
import { createGenreService } from './genre.service.js';
import { createMovieController } from './movie.controller.js';
import { createMovieRepository } from './movie.repository.js';
import { createMovieService } from './movie.service.js';
import { createPriceRuleController } from './price-rule.controller.js';
import { createPriceRuleRepository } from './price-rule.repository.js';
import { createPriceRuleService } from './price-rule.service.js';
import { createComboController } from './combo.controller.js';
import { createComboRepository } from './combo.repository.js';
import { createComboService } from './combo.service.js';
import { createShowtimeController } from './showtime.controller.js';
import { createShowtimeRepository } from './showtime.repository.js';
import { createShowtimeService } from './showtime.service.js';
import {
  createGenreSchema,
  createMovieSchema,
  createShowtimeSchema,
  genreListQuerySchema,
  movieListQuerySchema,
  showtimeListQuerySchema,
  showtimeStatusPatchSchema,
  suggestionQuerySchema,
  updateGenreSchema,
  updateMovieSchema,
  updateShowtimeSchema,
  cinemaIdParamsSchema,
  cinemaListQuerySchema,
  createCinemaSchema,
  createRoomSchema,
  idParamsSchema,
  replaceSeatsSchema,
  roomListQuerySchema,
  updateCinemaSchema,
  updateRoomSchema,
  createPriceRuleSchema,
  updatePriceRuleSchema,
  priceRuleListQuerySchema,
  createComboSchema,
  updateComboSchema,
  comboListQuerySchema,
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
  const genre = createGenreController(createGenreService(createGenreRepository(db), AppError));
  const movie = createMovieController(createMovieService(createMovieRepository(db), AppError));
  const priceRule = createPriceRuleController(
    createPriceRuleService(createPriceRuleRepository(db), AppError),
    AppError,
  );
  const combo = createComboController(createComboService(createComboRepository(db), AppError));
  const showtime = createShowtimeController(
    createShowtimeService(createShowtimeRepository(db), AppError),
    AppError,
  );
  const admin = [authenticate, authorize('admin')];
  const managerAdmin = [authenticate, authorize('manager', 'admin'), scopeToCinema];
  const optionalShowtimeAuth = [
    (req, res, next) => {
      if (req.headers.authorization !== undefined) {
        return authenticate(req, res, next);
      }
      req.user = undefined;
      req.cinemaScope = undefined;
      return next();
    },
    (req, res, next) =>
      ['staff', 'manager', 'admin'].includes(req.user?.role)
        ? scopeToCinema(req, res, next)
        : next(),
  ];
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
    managerAdmin,
    validate(z.object({ params: cinemaIdParamsSchema, query: roomListQuerySchema })),
    room.list,
  );
  router.post(
    '/cinemas/:cinemaId/rooms',
    admin,
    validate(z.object({ params: cinemaIdParamsSchema, body: createRoomSchema })),
    room.create,
  );
  router.get('/rooms/:id', managerAdmin, byId, room.get);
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

  router.get('/genres', validate(z.object({ query: genreListQuerySchema })), genre.list);
  router.post('/genres', admin, validate(z.object({ body: createGenreSchema })), genre.create);
  router.patch(
    '/genres/:id',
    admin,
    validate(z.object({ params: idParamsSchema, body: updateGenreSchema })),
    genre.update,
  );
  router.delete('/genres/:id', admin, byId, genre.remove);

  router.get('/movies', validate(z.object({ query: movieListQuerySchema })), movie.list);
  router.get('/movies/:id', byId, movie.get);
  router.post('/movies', admin, validate(z.object({ body: createMovieSchema })), movie.create);
  router.patch(
    '/movies/:id',
    admin,
    validate(z.object({ params: idParamsSchema, body: updateMovieSchema })),
    movie.update,
  );
  router.delete('/movies/:id', admin, byId, movie.remove);
  router.get(
    '/search/suggestions',
    validate(z.object({ query: suggestionQuerySchema })),
    movie.suggest,
  );

  const readPriceRules = [authenticate, authorize('manager', 'admin'), scopeToCinema];

  router.get(
    '/price-rules',
    readPriceRules,
    validate(z.object({ query: priceRuleListQuerySchema })),
    priceRule.list,
  );
  router.post(
    '/price-rules',
    admin,
    validate(z.object({ body: createPriceRuleSchema })),
    priceRule.create,
  );
  router.patch(
    '/price-rules/:id',
    admin,
    validate(z.object({ params: idParamsSchema, body: updatePriceRuleSchema })),
    priceRule.update,
  );
  router.delete('/price-rules/:id', admin, byId, priceRule.remove);

  router.get('/combos', validate(z.object({ query: comboListQuerySchema })), combo.list);
  router.post('/combos', admin, validate(z.object({ body: createComboSchema })), combo.create);
  router.patch(
    '/combos/:id',
    admin,
    validate(z.object({ params: idParamsSchema, body: updateComboSchema })),
    combo.update,
  );
  router.delete('/combos/:id', admin, byId, combo.remove);

  router.get(
    '/showtimes',
    optionalShowtimeAuth,
    validate(z.object({ query: showtimeListQuerySchema })),
    showtime.list,
  );
  router.get('/showtimes/:id', optionalShowtimeAuth, byId, showtime.get);
  router.post(
    '/showtimes',
    managerAdmin,
    validate(z.object({ body: createShowtimeSchema })),
    showtime.create,
  );
  router.patch(
    '/showtimes/:id',
    managerAdmin,
    validate(z.object({ params: idParamsSchema, body: updateShowtimeSchema })),
    showtime.update,
  );
  router.patch(
    '/showtimes/:id/status',
    managerAdmin,
    validate(z.object({ params: idParamsSchema, body: showtimeStatusPatchSchema })),
    showtime.changeStatus,
  );
  router.delete('/showtimes/:id', managerAdmin, byId, showtime.remove);

  return router;
}
