export function createUsersController({ service }) {
  return {
    async getMe(req, res) {
      res.json({ data: await service.getMe(req.user.id) });
    },
    async updateMe(req, res) {
      res.json({ data: await service.updateMe(req.user.id, res.locals.validated.body) });
    },
  };
}
