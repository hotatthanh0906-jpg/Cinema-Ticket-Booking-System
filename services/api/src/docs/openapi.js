export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Cinema Ticket Booking System — Core API',
    version: '0.1.0',
    description: 'Đặc tả OpenAPI khung cho dịch vụ lõi (Task 0.4).',
  },
  servers: [
    {
      url: '/',
      description: 'Origin hiện tại',
    },
  ],
  paths: {
    '/health': {
      get: {
        summary: 'Kiểm tra trạng thái dịch vụ và kết nối PostgreSQL',
        tags: ['System'],
        responses: {
          200: {
            description: 'Dịch vụ hoạt động bình thường',
          },
          503: {
            description: 'Không thể kết nối cơ sở dữ liệu',
          },
        },
      },
    },
  },
};
