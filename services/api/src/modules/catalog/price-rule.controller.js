function resolvePriceRuleScope(req, AppError) {
  if (req.user?.role === 'admin') {
    return null;
  }

  const scope = typeof req.cinemaScope === 'string' ? req.cinemaScope.trim() : '';
  const userCinemaId = typeof req.user?.cinemaId === 'string' ? req.user.cinemaId.trim() : '';

  if (!scope || !userCinemaId || scope.toLowerCase() !== userCinemaId.toLowerCase()) {
    throw new AppError('FORBIDDEN', 403, 'Tài khoản quản lý chưa được gắn phạm vi cụm rạp hợp lệ.');
  }

  return scope.toLowerCase();
}

export function createPriceRuleController(service, AppError) {
  return {
    async list(req, res) {
      const scope = resolvePriceRuleScope(req, AppError);
      res.json(await service.list(res.locals.validated.query, scope));
    },

    async create(req, res) {
      const data = await service.create(res.locals.validated.body);
      res.location(`${req.baseUrl}/price-rules/${data.id}`).status(201).json({ data });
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
