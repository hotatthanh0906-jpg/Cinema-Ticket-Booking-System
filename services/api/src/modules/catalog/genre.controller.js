export function createGenreController(service) {
  return {
    async list(req, res) {
      res.json(await service.list(res.locals.validated.query));
    },

    async create(req, res) {
      const data = await service.create(res.locals.validated.body);
      res.location(`${req.baseUrl}/genres/${data.id}`).status(201).json({ data });
    },

    async update(req, res) {
      const { params, body } = res.locals.validated;
      const data = await service.update(params.id, body);
      res.json({ data });
    },

    async remove(req, res) {
      await service.remove(res.locals.validated.params.id);
      res.status(204).end();
    },
  };
}
