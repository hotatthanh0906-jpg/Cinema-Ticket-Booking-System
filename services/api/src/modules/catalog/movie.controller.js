export function createMovieController(service) {
  return {
    async list(req, res) {
      res.json(await service.list(res.locals.validated.query));
    },

    async get(req, res) {
      res.json({ data: await service.get(res.locals.validated.params.id) });
    },

    async suggest(req, res) {
      res.json({ data: await service.suggest(res.locals.validated.query) });
    },

    async create(req, res) {
      const data = await service.create(res.locals.validated.body);
      res.location(`${req.baseUrl}/movies/${data.id}`).status(201).json({ data });
    },

    async update(req, res) {
      const { params, body } = res.locals.validated;
      res.json({ data: await service.update(params.id, body) });
    },

    async remove(req, res) {
      await service.remove(res.locals.validated.params.id);
      res.status(204).end();
    },
  };
}
