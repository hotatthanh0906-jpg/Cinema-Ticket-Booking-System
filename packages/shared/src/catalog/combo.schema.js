import { z } from 'zod';

const comboIdSchema = z.uuid({ error: 'Mã combo phải là UUID hợp lệ.' }).toLowerCase();

function text(label) {
  const message = `${label} không được để trống.`;
  return z
    .string({ error: message })
    .trim()
    .min(1, message)
    .refine((value) => !value.includes('\u0000'), `${label} không được chứa ký tự null (U+0000).`);
}

function isWebUrl(value) {
  return /^https?:\/\/(?!\/)[^\\\s]+$/i.test(value) && URL.canParse(value);
}

// Combo images can be external HTTP(S) URLs or root-relative paths served by the web app.
const imageUrlSchema = text('Đường dẫn hình ảnh').refine(
  (value) => isWebUrl(value) || /^\/(?!\/)[^\\\s]+$/u.test(value),
  'Hình ảnh phải là URL HTTP(S) hoặc đường dẫn bắt đầu bằng một dấu /.',
);

const comboFields = {
  name: text('Tên combo'),
  description: text('Mô tả combo').nullish(),
  price: z
    .int32({ error: 'Giá combo phải là số nguyên.' })
    .nonnegative('Giá combo không được âm.')
    .meta({ type: 'integer', minimum: 0, maximum: 2_147_483_647 }),
  imageUrl: imageUrlSchema.nullish(),
  isActive: z.boolean({ error: 'Trạng thái hoạt động phải là kiểu đúng/sai.' }),
};

export const createComboSchema = z.strictObject(
  {
    ...comboFields,
    isActive: comboFields.isActive.default(true),
  },
  { error: 'Dữ liệu combo không hợp lệ.' },
);

// Explicit null clears optional text/image fields. Omitted fields, including isActive, stay unchanged.
export const updateComboSchema = z
  .strictObject(comboFields, { error: 'Dữ liệu combo không hợp lệ.' })
  .partial()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'Cần cung cấp ít nhất một trường để cập nhật combo.',
  })
  .meta({ minProperties: 1 });

export const comboSchema = z.strictObject(
  {
    id: comboIdSchema,
    ...comboFields,
  },
  { error: 'Dữ liệu combo không hợp lệ.' },
);
