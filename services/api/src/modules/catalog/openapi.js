import { z } from 'zod';

export const paginationMeta = z.object({
  page: z.int().positive(),
  pageSize: z.int().min(1).max(100),
  total: z.int().nonnegative(),
  totalPages: z.int().nonnegative(),
});

export const json = (schema) => ({ 'application/json': { schema } });
const errorBody = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    details: z.array(z.object({ field: z.string(), message: z.string() })),
  }),
});
export const failure = (description) => ({ description, content: json(errorBody) });
export const invalid = failure('Dữ liệu không hợp lệ (VALIDATION_ERROR).');
export const authErrors = {
  401: failure('Chưa xác thực.'),
  403: failure('Chỉ quản trị viên được thao tác.'),
};
