import { z } from 'zod';
import { emailSchema, passwordSchema, registerBodySchema } from './auth.js';

export const userRoleSchema = z.enum(['customer', 'staff', 'manager', 'admin']);
export const userStatusSchema = z.enum(['pending_verification', 'active', 'locked']);
const cinemaIdSchema = z.uuid({ error: 'Vui lòng chọn cụm rạp hợp lệ' }).toLowerCase();
export const userSortSchema = z.enum([
  'createdAt:asc',
  'createdAt:desc',
  'fullName:asc',
  'fullName:desc',
  'email:asc',
  'email:desc',
]);
export const listUsersQuerySchema = z.strictObject({
  q: z.string().trim().max(200).optional(),
  role: userRoleSchema.optional(),
  status: userStatusSchema.optional(),
  page: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  sort: userSortSchema.default('createdAt:desc'),
});
export const createUserBodySchema = z.strictObject({
  email: emailSchema,
  fullName: registerBodySchema.shape.fullName,
  password: passwordSchema,
  role: z.enum(['staff', 'manager'], { error: 'Chỉ tạo nhân viên hoặc quản lý rạp' }),
  cinemaId: cinemaIdSchema,
});
export const updateUserBodySchema = z
  .strictObject({
    role: userRoleSchema.optional(),
    cinemaId: cinemaIdSchema.nullable().optional(),
    status: userStatusSchema.optional(),
  })
  .refine((input) => Object.keys(input).length > 0, {
    message: 'Vui lòng cung cấp thông tin cần đổi',
  });
export const adminUserSchema = z.strictObject({
  id: z.uuid(),
  email: emailSchema,
  fullName: z.string(),
  role: userRoleSchema,
  cinemaId: z.uuid().nullable(),
  status: userStatusSchema,
  emailVerifiedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export const adminUserResponseSchema = z.strictObject({ data: adminUserSchema });
export const usersListResponseSchema = z.strictObject({
  data: z.array(adminUserSchema),
  meta: z.strictObject({
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
    totalPages: z.number().int().min(0),
  }),
});
