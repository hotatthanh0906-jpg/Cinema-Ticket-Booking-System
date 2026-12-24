// Only an admin can have an unrestricted (null) scope.
function roomScope(req) {
  return req.user.role === 'admin' ? null : req.cinemaScope || undefined;
}

export function createRoomController(service) {
  return {
    async list(req, res) {
      const { params, query } = res.locals.validated;
      res.json(await service.list(params.cinemaId, query, roomScope(req)));
    },

    async get(req, res) {
      res.json({ data: await service.get(res.locals.validated.params.id, roomScope(req)) });
    },

    async create(req, res) {
      const { params, body } = res.locals.validated;
      const data = await service.create(params.cinemaId, body);
      res.location(`${req.baseUrl}/rooms/${data.id}`).status(201).json({ data });
    },

    async update(req, res) {
      const { params, body } = res.locals.validated;
      res.json({ data: await service.update(params.id, body) });
    },

    async replaceSeats(req, res) {
      const { params, body } = res.locals.validated;
      const data = await service.replaceSeats(params.id, body.seats);
      res.json({ data });
    },

    async remove(req, res) {
      await service.remove(res.locals.validated.params.id);
      res.status(204).end();
    },
  };
}
