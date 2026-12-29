export function createReportsController(reportsService) {
  return {
    async getRevenue(req, res, next) {
      try {
        const data = await reportsService.getRevenue({
          cinemaScope: req.cinemaScope,
          ...res.locals.validated.query,
        });
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json({ data });
      } catch (err) {
        return next(err);
      }
    },

    async getTickets(req, res, next) {
      try {
        const data = await reportsService.getTickets({
          cinemaScope: req.cinemaScope,
          ...res.locals.validated.query,
        });
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json({ data });
      } catch (err) {
        return next(err);
      }
    },

    async getOccupancy(req, res, next) {
      try {
        const data = await reportsService.getOccupancy({
          cinemaScope: req.cinemaScope,
          ...res.locals.validated.query,
        });
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json({ data });
      } catch (err) {
        return next(err);
      }
    },
  };
}
