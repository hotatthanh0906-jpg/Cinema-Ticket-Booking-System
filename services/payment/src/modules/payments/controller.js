export function createPaymentController(paymentService) {
  return {
    async create(req, res, next) {
      try {
        const payment = await paymentService.createPayment(res.locals.validated.body);
        res.setHeader('Location', `/v1/payments/${payment.paymentId}`);
        return res.status(201).json({ data: payment });
      } catch (err) {
        return next(err);
      }
    },

    async getById(req, res, next) {
      try {
        const payment = await paymentService.getPaymentById(res.locals.validated.params.id);
        return res.status(200).json({ data: payment });
      } catch (err) {
        return next(err);
      }
    },

    async simulate(req, res, next) {
      try {
        const payment = await paymentService.simulatePayment(
          res.locals.validated.params.id,
          res.locals.validated.body,
        );
        return res.status(202).json({ data: payment });
      } catch (err) {
        return next(err);
      }
    },

    async refund(req, res, next) {
      try {
        const payment = await paymentService.refundPayment(
          res.locals.validated.params.id,
          res.locals.validated.body,
        );
        return res.status(202).json({ data: payment });
      } catch (err) {
        return next(err);
      }
    },
  };
}
