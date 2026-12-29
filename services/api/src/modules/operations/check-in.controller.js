export function createCheckInController(checkInService) {
  return {
    async checkIn(req, res, next) {
      try {
        const { ticketCode } = res.locals.validated.body;
        const data = await checkInService.checkIn({
          ticketCode,
          staffUserId: req.user.id,
          cinemaScope: req.cinemaScope,
        });
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json({ data });
      } catch (err) {
        return next(err);
      }
    },

    async listAttendees(req, res, next) {
      try {
        const { id } = res.locals.validated.params;
        const { page, pageSize, status } = res.locals.validated.query;
        const result = await checkInService.listAttendees({
          showtimeId: id,
          cinemaScope: req.cinemaScope,
          page,
          pageSize,
          status,
        });
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json(result);
      } catch (err) {
        return next(err);
      }
    },
  };
}
