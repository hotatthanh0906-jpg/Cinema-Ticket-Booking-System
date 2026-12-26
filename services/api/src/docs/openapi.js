import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { registerAuthPaths } from '../modules/auth/auth.openapi.js';
import { registerSeatHoldOpenApi } from '../modules/booking/seat-hold.openapi.js';
import { registerSeatStatusOpenApi } from '../modules/booking/seat-status.openapi.js';
import { registerReportsOpenApi } from '../modules/operations/reports.openapi.js';

function registerSystemPaths(registry) {
  registry.registerPath({
    method: 'get',
    path: '/health',
    operationId: 'getHealth',
    tags: ['System'],
    summary: 'Kiểm tra trạng thái dịch vụ và kết nối PostgreSQL',
    security: [],
    responses: {
      200: {
        description: 'Dịch vụ hoạt động bình thường',
      },
      503: {
        description: 'Không thể kết nối cơ sở dữ liệu',
      },
    },
  });
}

/**
 * Tạo một OpenAPI registry chung cho Core API và đăng ký các module đã sẵn sàng trên `main`.
 * Các module bổ sung (Catalog, Booking đầy đủ, Operations...) truyền hàm đăng ký qua `registrars`.
 */
export function createOpenApiRegistry(registrars = []) {
  const registry = new OpenAPIRegistry();

  registerSystemPaths(registry);
  registerAuthPaths(registry);
  registerSeatStatusOpenApi(registry);
  registerSeatHoldOpenApi(registry);
  registerReportsOpenApi(registry);

  for (const register of registrars) {
    if (typeof register === 'function') {
      register(registry);
    }
  }

  return registry;
}

/**
 * Sinh tài liệu OpenAPI 3.1.0 từ registry chung.
 */
export function buildOpenApiDocument(registry = createOpenApiRegistry()) {
  const generator = new OpenApiGeneratorV31(registry.definitions);
  return generator.generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'Cinema Ticket Booking System — Core API',
      version: '0.1.0',
      description: 'Đặc tả OpenAPI 3.1 sinh từ Zod cho dịch vụ lõi.',
    },
    servers: [
      {
        url: '/',
        description: 'Origin hiện tại',
      },
    ],
  });
}

export const openApiDocument = buildOpenApiDocument();
