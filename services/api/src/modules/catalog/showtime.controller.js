function resolveActor(req, AppError) {
  if (!req.user) {
    return null;
  }

  const { id, role, cinemaId = null } = req.user;
  if (role === 'staff' || role === 'manager') {
    if (typeof req.cinemaScope !== 'string' || !req.cinemaScope.trim()) {
      throw new AppError('FORBIDDEN', 403, 'Không xác định được phạm vi cụm rạp của tài khoản.');
    }
    return { id, role, cinemaId, cinemaScope: req.cinemaScope };
  }

  return { id, role, cinemaId, cinemaScope: null };
}

export function createShowtimeController(service, AppError) {
  return {
    async list(req, res) {
      const actor = resolveActor(req, AppError);
      const { query } = res.locals.validated;
      if (query.status !== undefined && (!actor || !['manager', 'admin'].includes(actor.role))) {
        throw new AppError(
          'FORBIDDEN',
          403,
          'Chỉ quản lý hoặc quản trị viên được lọc theo trạng thái suất chiếu.',
        );
      }
      res.json(await service.list(query, actor));
    },

    async get(req, res) {
      const actor = resolveActor(req, AppError);
      res.json({ data: await service.get(res.locals.validated.params.id, actor) });
    },

    async create(req, res) {
      const actor = resolveActor(req, AppError);
      const data = await service.create(res.locals.validated.body, actor);
      res.location(`${req.baseUrl}/showtimes/${data.id}`).status(201).json({ data });
    },

    async update(req, res) {
      const actor = resolveActor(req, AppError);
      const { params, body } = res.locals.validated;
      res.json({ data: await service.update(params.id, body, actor) });
    },

    async changeStatus(req, res) {
      const actor = resolveActor(req, AppError);
      const { params, body } = res.locals.validated;
      res.json({ data: await service.changeStatus(params.id, body.status, actor) });
    },

    async remove(req, res) {
      const actor = resolveActor(req, AppError);
      await service.remove(res.locals.validated.params.id, actor);
      res.status(204).end();
    },
  };
}
