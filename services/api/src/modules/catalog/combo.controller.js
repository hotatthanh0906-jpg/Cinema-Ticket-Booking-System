export function createComboController(service) {
  return {
    async list(req, res) {
      res.json(await service.list(res.locals.validated.query));
    },

    async create(req, res) {
      const data = await service.create(res.locals.validated.body);
      res.location(`${req.baseUrl}/combos/${data.id}`).status(201).json({ data });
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
