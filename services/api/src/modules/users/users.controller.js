export function createUsersController({ service }) {
  return {
    async getMe(req, res) {
      res.json({ data: await service.getMe(req.user.id) });
    },
    async updateMe(req, res) {
      res.json({ data: await service.updateMe(req.user.id, res.locals.validated.body) });
    },
    async listUsers(_req, res) {
      res.json(await service.listUsers(res.locals.validated.query));
    },
    async createUser(req, res) {
      const user = await service.createUser(req.user.id, res.locals.validated.body);
      res.location(`/api/v1/users/${user.id}`).status(201).json({ data: user });
    },
    async updateUser(req, res) {
      res.json({
        data: await service.updateUser(
          req.user.id,
          res.locals.validated.params.id,
          res.locals.validated.body,
        ),
      });
    },
    async deleteUser(req, res) {
      await service.deleteUser(req.user.id, res.locals.validated.params.id);
      res.status(204).end();
    },
  };
}
